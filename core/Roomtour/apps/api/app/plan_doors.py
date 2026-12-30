"""Finds the doors that a plan draws with a leaf and an arc.

A gap in a wall can be a door, a window or only an open side. The arc of the leaf tells: a quarter
of a circle from the end of the leaf to the other side of the gap. A curve of a sofa is not one,
because it has no straight leaf, no free opening and no wall at both sides.
"""

from collections import deque
from dataclasses import dataclass, replace

import cv2
import numpy as np

from app.plan_reading import ReadOpening, ReadRoom
from app.plan_sides import Sides, entered, is_closed

FINE = 40  # pixels of one metre during the search
COARSE = 28  # with fewer, an arc is only some pixels
MOST = 2_500_000  # pixels of the picture. A larger floor gets fewer pixels for each metre
NARROW, WIDE = 0.55, 1.25  # metres of a leaf
SURE = 0.8  # a door, also where the walls show none
WEAK = 0.55  # confirms an opening that the walls show
RING = 4  # pixels beside the arc must be empty
POINTS, ALONG = 30, 12  # places that we look at on an arc, and on a straight line
DRAWS = 4  # a plan with this many arcs draws all its doors with an arc


@dataclass
class Swing:
    score: float
    x: float  # the hinge
    y: float
    size: float  # of the leaf
    right: int  # 1: the arc is at the right of the hinge, -1: at the left
    down: int
    level: float  # how well the opening fits on the level side of the arc
    upright: float  # and on the upright side

    def larger(self, factor: float) -> "Swing":
        return replace(self, x=self.x * factor, y=self.y * factor, size=self.size * factor)

    def side(self, vertical: bool) -> tuple[float, float, float]:
        """Where the line of this side is, its start and its end."""
        at, start, way = (self.x, self.y, self.down) if vertical else (self.y, self.x, self.right)
        return at, *sorted((start, start + way * self.size))


def find_swings(light: np.ndarray, walls: np.ndarray, scale: float) -> list[Swing]:
    """`light` and `walls` have the same size, and `scale` pixels are one metre."""
    fine = min(FINE, scale * (MOST / light.size) ** 0.5)
    if fine < COARSE:
        return []
    zoom = fine / scale
    grey = cv2.resize(light, None, fx=zoom, fy=zoom, interpolation=cv2.INTER_AREA if zoom < 1 else cv2.INTER_CUBIC)
    solid = (cv2.resize((walls > 0).astype(np.float32), grey.shape[::-1], interpolation=cv2.INTER_LINEAR) > 0.5).astype(np.uint8)
    # A thin line is darker than the floor at both sides of it, also a light line on a dark floor.
    thin = (cv2.morphologyEx(grey, cv2.MORPH_BLACKHAT, np.ones((5, 5), np.uint8)) > 7) & (solid == 0)
    lines = cv2.dilate(thin.astype(np.uint8), np.ones((3, 3), np.uint8))
    height, width = grey.shape
    edge = int(WIDE * fine) + RING + 8
    reach, thick = 2 * int(0.12 * fine) + 1, int(0.2 * fine)

    def wide(picture: np.ndarray) -> np.ndarray:
        return cv2.copyMakeBorder(picture, edge, edge, edge, edge, cv2.BORDER_CONSTANT)

    # A door that opens against a side wall has its leaf on that wall.
    drawn, leaves, near = wide(lines), wide(lines | solid), wide(cv2.dilate(solid, np.ones((reach, reach), np.uint8)))
    # A bit thicker, so a thin wall is not lost between two of the lines that look for it.
    wall = wide(cv2.dilate(solid, np.ones((5, 5), np.uint8)))

    def moved(picture: np.ndarray, x: float, y: float) -> np.ndarray:
        a, b = edge + int(round(y)), edge + int(round(x))
        return picture[a : a + height, b : b + width]

    def count(picture: np.ndarray, places) -> np.ndarray:
        """For each pixel as the hinge: how many of these places around it are set. Small numbers, because we keep many."""
        total = np.zeros((height, width), np.uint8)
        for x, y in places:
            total += moved(picture, x, y)
        return total

    def share(total: np.ndarray, places: int) -> np.ndarray:
        return total.astype(np.float32) / places

    turns = np.linspace(np.radians(6), np.radians(84), POINTS)
    hinge = moved(near, 0, 0) > 0
    found: list[Swing] = []
    first, last = int(NARROW * fine), int(WIDE * fine)
    rings: dict[tuple[int, int], deque] = {(a, b): deque(maxlen=2 * RING + 1) for a in (1, -1) for b in (1, -1)}
    for outer in range(first - RING, last + RING + 1):
        for (right, down), ring in rings.items():
            ring.append(count(drawn, [(right * outer * np.cos(t), down * outer * np.sin(t)) for t in turns]))
        size = outer - RING
        if size < first:
            continue
        sides, walled = {}, {}
        for vertical in (False, True):
            for way in (1, -1):
                along = np.linspace(0.15, 0.85, ALONG) * size * way
                line = [(0, a) if vertical else (a, 0) for a in along]
                leaf = np.maximum.reduce([count(leaves, [(x + off, y) if vertical else (x, y + off) for x, y in line]) for off in (-3, 0, 3)])
                end = way * (size + 1)
                sides[vertical, way] = leaf, moved(near, *((0, end) if vertical else (end, 0))) > 0
                # The wall can lie some centimetres beside the hinge.
                for out in (1, -1):
                    beside = [out * off for off in (-thick // 2, 0, thick // 2, thick)]
                    walled[vertical, way, out] = np.maximum.reduce([count(wall, [(x + b, y) if vertical else (x, y + b) for x, y in line]) for b in beside])
        for (right, down), ring in rings.items():
            arc = share(ring[RING], POINTS) - (share(ring[0], POINTS) + share(ring[-1], POINTS)) / 2
            base = arc > 0.5
            if not base.any():
                continue
            fits = []
            for vertical in (False, True):
                _, stop = sides[vertical, down if vertical else right]
                free = 1 - share(walled[vertical, down if vertical else right, -(right if vertical else down)], ALONG)
                leaf, leaf_stop = sides[not vertical, right if vertical else down]
                leaf = share(leaf, ALONG)
                value = arc + 0.3 * leaf + 0.2 * free - 0.1 * leaf_stop - 0.4
                # The other side of a door can be glass. Then it only confirms an opening.
                fits.append(np.where(base & (free > 0.7) & (leaf > 0.6), np.where(hinge & stop, value, 0.7 * value), 0))
            score = np.maximum(*fits)
            for y, x in zip(*np.nonzero((score >= WEAK) & (score == cv2.dilate(score, np.ones((5, 5))))), strict=True):
                found.append(Swing(float(score[y, x]), x / zoom, y / zoom, size / zoom, right, down, float(fits[0][y, x]), float(fits[1][y, x])))
    kept: list[Swing] = []
    for one in sorted(found, key=lambda swing: -swing.score):
        x, y = _middle(one)
        if all(np.hypot(x - a, y - b) > 0.45 * scale for a, b in map(_middle, kept)):
            kept.append(one)
    return kept


def _middle(swing: Swing) -> tuple[float, float]:
    return swing.x + 0.6 * swing.right * swing.size, swing.y + 0.6 * swing.down * swing.size


def _line(opening: ReadOpening) -> tuple[bool, float, float, float]:
    """(vertical, where, from, to)"""
    vertical = abs(opening.y2 - opening.y1) > abs(opening.x2 - opening.x1)
    a, b, c, d = (opening.x1, opening.x2, opening.y1, opening.y2) if vertical else (opening.y1, opening.y2, opening.x1, opening.x2)
    return vertical, (a + b) / 2, min(c, d), max(c, d)


def _placed(opening: ReadOpening, vertical: bool, at: float, start: float, end: float, **changes) -> ReadOpening:
    ends = dict(x1=at, y1=start, x2=at, y2=end) if vertical else dict(x1=start, y1=at, x2=end, y2=at)
    return opening.model_copy(update={**ends, **changes})


def with_swings(openings: list[ReadOpening], rooms: list[ReadRoom], swings: list[Swing], scale: float) -> list[ReadOpening]:
    """The openings, corrected with the drawn doors: each of them is a door, and exactly as wide as its leaf."""
    result = list(openings)
    walls = []
    for room in rooms:
        for one, two in zip(room.corners, [*room.corners[1:], room.corners[0]], strict=True):
            walls.append((abs(one.x - two.x) < abs(one.y - two.y), one, two))

    def meets(line: tuple[bool, float, float, float], vertical: bool, at: float, start: float, end: float) -> bool:
        return line[0] == vertical and abs(line[1] - at) < 0.35 * scale and min(line[3], end) - max(line[2], start) > 0.6 * (end - start)

    def fits(line: tuple[bool, float, float, float], start: float, end: float) -> bool:
        return abs(line[2] - start) < 0.15 * scale and abs(line[3] - end) < 0.15 * scale

    def nearest_wall(vertical: bool, at: float, start: float, end: float) -> float | None:
        places = [
            ((a.x + b.x) / 2 if vertical else (a.y + b.y) / 2, *sorted((a.y, b.y) if vertical else (a.x, b.x)))
            for upright, a, b in walls if upright == vertical
        ]  # fmt: skip
        beside = [place for place, low, high in places if abs(place - at) < 0.35 * scale and min(high, end) - max(low, start) > 0.6 * (end - start)]
        return min(beside, key=lambda place: abs(place - at), default=None)

    for swing in swings:
        choices = []
        for vertical, fit in ((False, swing.level), (True, swing.upright)):
            if fit:
                at, start, end = swing.side(vertical)
                here = [n for n, one in enumerate(result) if meets(_line(one), vertical, at, start, end)]
                wall = nearest_wall(vertical, at, start, end)
                # The opening is on a side of a room. The leaf stands inside the room.
                choices.append((fit + 0.3 * bool(here) + 0.2 * (wall is not None), vertical, at, start, end, here, wall))
        _, vertical, at, start, end, here, wall = max(choices, key=lambda one: one[0])
        if swing.score < SURE and not any(result[n].kind == "door" or fits(_line(result[n]), start, end) for n in here):
            continue
        old = [result[n] for n in here]
        at = _line(old[0])[1] if old else at if wall is None else wall
        new = ReadOpening(kind="door", x1=0, y1=0, x2=0, y2=0, main_entrance=any(one.main_entrance for one in old), unsure=False)
        result = [one for n, one in enumerate(result) if n not in here] + [_placed(new, vertical, at, start, end)]
        for one in old:
            _, place, low, high = _line(one)
            for a, b in ((low, start), (end, high)):
                if b - a >= 0.5 * scale:
                    # Beside a door, the rest of the same gap is its window.
                    result.append(_placed(one, vertical, place, a, b, kind="window" if one.kind == "door" else one.kind))
    return _without_false_doors(result, rooms, swings, scale) if sum(swing.score >= SURE for swing in swings) >= DRAWS else result


def _without_false_doors(openings: list[ReadOpening], rooms: list[ReadRoom], swings: list[Swing], scale: float) -> list[ReadOpening]:
    """This plan draws its doors. So an opening with no arc is an open side, a lift or a window."""
    sides = Sides(rooms, scale)

    def drawn(one: ReadOpening) -> bool:
        vertical, at, start, end = _line(one)
        for swing in swings:
            place, low, high = swing.side(vertical)
            if (swing.upright if vertical else swing.level) and np.hypot(place - at, (low + high - start - end) / 2) < 0.45 * scale:
                return True
        return False

    sure = [one.kind != "door" or one.main_entrance or drawn(one) for one in openings]
    known = entered([one for one, right in zip(openings, sure, strict=True) if right], sides)
    result = []
    for one, right in zip(openings, sure, strict=True):
        if not right:
            places = sides.of(one)
            types = [None if n is None else rooms[n].type for n in places]
            if None in types:
                one = one.model_copy(update={"kind": "window" if {"toilet", "kitchen"} & set(types) else "passage"})
            elif types.count("balcony") == 1 and abs(one.x2 - one.x1) + abs(one.y2 - one.y1) >= 1.3 * scale:
                pass  # sliding doors of glass
            elif "balcony" not in types and any(n not in known and is_closed(rooms[n]) for n in places):
                pass  # The arc is lost on the lines of the floor.
            else:
                one = one.model_copy(update={"kind": "passage"})
        result.append(one)
    return result
