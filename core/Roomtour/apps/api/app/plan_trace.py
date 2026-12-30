"""Traces what a plan draws: the real walls with their thickness, and the furniture.

The reader in `plan_rules.py` knows the rooms from their printed sizes. This file adds what the
drawing shows, so that the 3D view has a wall only where the plan has one, and a bed where the plan
has the bed. No AI, only measuring. All values are in pixels of the picture that comes in.
"""

from bisect import insort
from dataclasses import dataclass

import cv2
import numpy as np
from PIL import Image

# Metres.
MIN_THICK = 0.06
MIN_WALL = 0.35
# A wall belongs to a room when its middle is this near to a side of the room.
ON_SIDE = 0.25
# The furniture is measured in a picture with this many pixels for one metre.
FINE = 50

Area = tuple[float, float, float, float]


@dataclass
class Block:
    x1: float
    y1: float
    x2: float
    y2: float


def _open(mask: np.ndarray, wide: int, high: int) -> np.ndarray:
    return cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_OPEN, np.ones((max(high, 1), max(wide, 1)), np.uint8))


def _runs(mask: np.ndarray) -> np.ndarray:
    """For each pixel: how long the wall is there, from left to right."""
    height, width = mask.shape
    padded = np.zeros((height, width + 2), np.int8)
    padded[:, 1:-1] = mask > 0
    change = np.diff(padded, axis=1)
    rows, starts = np.nonzero(change == 1)
    _, ends = np.nonzero(change == -1)
    runs = np.zeros((height, width + 1), np.int32)
    runs[rows, starts] += ends - starts
    runs[rows, ends] -= ends - starts
    return np.cumsum(runs, axis=1)[:, :width]


def _middle(values: list[int]) -> float:
    """The median of values that are in order."""
    half = len(values) // 2
    return float(values[half]) if len(values) % 2 else (values[half - 1] + values[half]) / 2


def _level_blocks(mask: np.ndarray, scale: float) -> list[Block]:
    """The blocks of walls that go from left to right. A wall that changes its thickness gives several blocks."""
    count, areas, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=4)
    step = max(0.05 * scale, 1.5)
    blocks = []
    for number in range(1, count):
        left, top, width, height, _ = stats[number]
        part = areas[top : top + height, left : left + width] == number
        first = part.argmax(axis=0)
        last = height - part[::-1].argmax(axis=0)
        start, ups, downs = 0, [int(first[0])], [int(last[0])]
        for x in range(1, width + 1):
            if x < width:
                up, down = int(first[x]), int(last[x])
                if abs(up - _middle(ups)) <= step and abs(down - _middle(downs)) <= step:
                    insort(ups, up)
                    insort(downs, down)
                    continue
            blocks.append(Block(left + start, top + _middle(ups), left + x, top + _middle(downs)))
            if x < width:
                start, ups, downs = x, [up], [down]
    return blocks


def trace_walls(mask: np.ndarray, scale: float) -> list[Block]:
    """The filled walls as rectangles. `scale` is the pixels of one metre."""
    thick = max(int(round(MIN_THICK * scale)), 2)
    clean = _open(mask.astype(np.uint8), thick, thick)
    long = max(int(MIN_WALL * scale), 4)
    # Each pixel belongs to the direction in which the wall is longer there.
    across, down = _runs(clean), _runs(clean.T).T
    level = _open((clean > 0) & (across >= down) & (across >= long), 1, 1)
    upright = _open((clean > 0) & (down > across) & (down >= long), 1, 1)
    blocks = _level_blocks(level, scale)
    blocks += [Block(b.y1, b.x1, b.y2, b.x2) for b in _level_blocks(upright.T.copy(), scale)]
    # What is left: short pieces beside a door, and columns.
    left = _open(clean & ~level & ~upright, thick, thick)
    count, _, stats, _ = cv2.connectedComponentsWithStats(left, connectivity=4)
    for x, y, w, h, area in stats[1:count]:
        if area >= 0.6 * w * h and max(w, h) >= 0.1 * scale:
            blocks.append(Block(x, y, x + w, y + h))
    big = sorted(blocks, key=lambda b: -(b.x2 - b.x1) * (b.y2 - b.y1))
    kept: list[Block] = []
    sides = np.empty((len(big), 4))
    slack = 0.03 * scale
    for block in big:
        if min(block.x2 - block.x1, block.y2 - block.y1) < thick:
            continue
        k = sides[: len(kept)]
        inside = (
            (block.x1 >= k[:, 0] - slack) & (block.y1 >= k[:, 1] - slack)
            & (block.x2 <= k[:, 2] + slack) & (block.y2 <= k[:, 3] + slack)
        )  # fmt: skip
        if not inside.any():
            sides[len(kept)] = block.x1, block.y1, block.x2, block.y2
            kept.append(block)
    return kept


# --- Furniture ---


@dataclass
class Piece:
    """`turn` tells where the back is: 0 up, 90 right, 180 down, 270 left. `width` goes along the back."""

    kind: str
    x: float
    y: float
    width: float
    depth: float
    turn: int
    score: float


def thin_lines(light: np.ndarray, scale: float) -> np.ndarray:
    """The thin dark lines, on every floor colour. A floor pattern is too weak to count."""
    size = max(int(0.1 * scale), 3) | 1
    grey = light.astype(np.uint8)
    return cv2.morphologyEx(grey, cv2.MORPH_BLACKHAT, np.ones((size, size), np.uint8)) > 32


class _View:
    """One room, turned so that the wall behind the furniture is at the top. Lines are a little wider, because no fit is exact."""

    def __init__(self, lines: np.ndarray, walls: np.ndarray, area: tuple[int, int, int, int], turn: int, scale: float):
        x1, y1, x2, y2 = area
        # Where a wall is behind the top of this view, from 0.35 m outside the room to 0.35 m inside.
        reach = int(0.35 * scale)
        padded = np.pad(walls, reach)[y1 : y2 + 2 * reach, x1 : x2 + 2 * reach]
        self.wall = np.rot90(padded, turn // 90)[: 2 * reach, reach:-reach].any(axis=0)
        self.area, self.turn, self.scale = area, turn, scale
        self.sharp = np.rot90(lines[y1:y2, x1:x2], turn // 90)
        self.height, self.width = self.sharp.shape
        reach = max(int(0.03 * scale), 1)
        plain = np.minimum(self.sharp, 1).astype(np.float32)
        self.near_y = cv2.dilate(plain, np.ones((2 * reach + 1, 1), np.uint8))
        self.near_x = cv2.dilate(plain, np.ones((1, 2 * reach + 1), np.uint8))
        self.level = np.cumsum(np.pad(self.near_y, ((0, 0), (1, 0))), axis=1)
        self.upright = np.cumsum(np.pad(self.near_x, ((1, 0), (0, 0))), axis=0)

    def fits(self, wide: float, deep: float, tops: tuple[float, float]):
        """All places of a rectangle: the first y, and how much line is on its (back, front, left, right) side."""
        w, d = int(round(wide * self.scale)), int(round(deep * self.scale))
        last = min(int(tops[1] * self.scale), self.height - d - 1)
        first, many = max(int(tops[0] * self.scale), 0), self.width - w - 1
        if many <= 0 or last < first or w < 4 or d < 4:
            return None
        # Slices, because this runs thousands of times for one home.
        up, low = slice(first, last + 1), slice(first + d, last + 1 + d)
        near, far = slice(0, many), slice(w, w + many)
        back = (self.level[up, far] - self.level[up, near]) / w
        front = (self.level[low, far] - self.level[low, near]) / w
        left = (self.upright[low, near] - self.upright[up, near]) / d
        right = (self.upright[low, far] - self.upright[up, far]) / d
        return first, back, front, left, right

    def on_wall(self, x: float, w: float) -> bool:
        part = self.wall[max(int(x), 0) : int(x + w)]
        return part.size > 0 and part.mean() > 0.6

    def empty(self, x: float, y: float, w: float, d: float) -> bool:
        """No lines in the middle of it, only at its edge."""
        part = self.sharp[int(y + 0.2 * d) : int(y + 0.8 * d), int(x + 0.2 * w) : int(x + 0.8 * w)]
        return part.size > 0 and (part > 0).mean() < 0.02

    def piece(self, kind: str, x: float, y: float, w: float, d: float, score: float) -> Piece:
        """From this turned view to the picture. x, y, w and d are pixels."""
        cx, cy = x + w / 2, y + d / 2
        x1, y1, x2, y2 = self.area
        wide, high = x2 - x1, y2 - y1
        px, py = {0: (cx, cy), 90: (wide - cy, cx), 180: (wide - cx, high - cy), 270: (cy, high - cx)}[self.turn]
        return Piece(kind, x1 + px, y1 + py, w, d, self.turn, score)


def _steps(low: float, high: float, step: float = 0.05) -> list[float]:
    return [low + step * n for n in range(int(round((high - low) / step)) + 1)]


def _best_box(views: list[_View], kind: str, wides, deeps, tops, back: bool, least: float, inside=None) -> Piece | None:
    """The rectangle with the most line on its sides. `back`: its back side is drawn, and not only the wall."""
    best = None
    for view in views:
        for wide in wides:
            for deep in deeps:
                found = view.fits(wide, deep, tops)
                if found is None:
                    continue
                first, behind, front, left, right = found
                sides = [front, left, right] + ([behind] if back else [])
                least_side = np.minimum(np.minimum(front, left), right)
                if back:
                    least_side = np.minimum(least_side, behind)
                total = sum(sides) / len(sides) * 0.5 + least_side * 0.5
                # The largest shape: a bed also has the lines of its blanket.
                total = total + 0.02 * (wide + deep)
                if float(total.max()) - 0.02 * (wide + deep) < least or (best and float(total.max()) <= best.score):
                    continue
                for spot in np.argsort(-total, axis=None)[:40] if inside else [int(total.argmax())]:
                    at = np.unravel_index(spot, total.shape)
                    value = float(total[at])
                    if value - 0.02 * (wide + deep) < least or (best and value <= best.score):
                        break
                    x, y = float(at[1]), float(first + at[0])
                    if inside and not inside(view, x, y, wide * view.scale, deep * view.scale):
                        continue
                    best = view.piece(kind, x, y, wide * view.scale, deep * view.scale, value)
                    break
    return best


def _hatched(view: _View) -> Piece | None:
    """A wardrobe: many short lines across, along the wall."""
    scale = view.scale
    best = None
    for offset in (0.2, 0.3, 0.4):
        row = view.sharp[int(offset * scale) : int((offset + 0.08) * scale)]
        if not row.size:
            continue
        line = np.median(row, axis=0) > 0
        starts = np.flatnonzero(line[1:] & ~line[:-1])
        if len(starts) < 7:
            continue
        breaks = np.flatnonzero(np.diff(starts) > 0.24 * scale)
        for run in np.split(starts, breaks + 1):
            long = run[-1] - run[0]
            if len(run) >= 7 and long >= 0.8 * scale and len(run) / long * scale >= 6 and (best is None or long > best[1] - best[0]):
                best = float(run[0]), float(run[-1])
    if best is None or not view.on_wall(best[0], best[1] - best[0]):
        return None
    start, end = best[0] - 0.08 * scale, best[1] + 0.08 * scale
    # Its front is the last long line in front of the wall.
    a, b = max(int(start), 0), min(int(end), view.width - 1)
    rows = [(view.level[y, b] - view.level[y, a]) / (b - a) for y in range(int(0.45 * scale), min(int(0.85 * scale), view.height))]
    deep = 0.6 * scale
    if rows and max(rows) > 0.7:
        deep = 0.45 * scale + int(np.flatnonzero(np.array(rows) > 0.9 * max(rows))[0])
    return view.piece("wardrobe", start, 0, end - start, deep, 1)


def _counters(view: _View) -> list[Piece]:
    """A kitchen counter: a long line in front of the wall."""
    scale, found = view.scale, []
    rows = range(int(0.48 * scale), min(int(0.85 * scale), view.height))
    best = None
    for y in rows:
        on = view.near_y[y] > 0.4
        edges = np.flatnonzero(np.diff(np.concatenate([[0], cv2.morphologyEx(on.astype(np.uint8)[None], cv2.MORPH_CLOSE, np.ones((1, int(0.12 * scale) | 1), np.uint8))[0], [0]])))
        for a, b in zip(edges[::2], edges[1::2], strict=True):
            if b - a >= 1.2 * scale and view.on_wall(a, b - a) and (best is None or b - a > best[1] - best[0] + 0.1 * scale):
                best = int(a), int(b), y
    if best:
        a, b, y = best
        found.append(view.piece("kitchenCounter", a, 0, b - a, y, 1))
    return found


def _ring(wide: float, deep: float, count: int = 48) -> np.ndarray:
    angles = np.linspace(0, 2 * np.pi, count, endpoint=False)
    return np.stack([wide / 2 * np.cos(angles), deep / 2 * np.sin(angles)], axis=1)


def _best_shape(view: _View, points: np.ndarray, tops: tuple[float, float]) -> tuple[float, float, float]:
    """(score, x, y) of the place where the outline lies on lines. Points in metres around the origin."""
    scale = view.scale
    near = np.maximum(view.near_x, view.near_y)
    dots = np.round(points * scale).astype(int)
    left, right, up, down = -dots[:, 0].min(), dots[:, 0].max(), -dots[:, 1].min(), dots[:, 1].max()
    ys = np.arange(max(int(tops[0] * scale), up), min(int(tops[1] * scale), view.height - down))
    xs = np.arange(left, view.width - right)
    if not len(xs) or not len(ys):
        return 0, 0, 0
    total = np.zeros((len(ys), len(xs)), np.float32)
    for dx, dy in dots:
        total += near[ys[0] + dy : ys[-1] + dy + 1, xs[0] + dx : xs[-1] + dx + 1]
    at = np.unravel_index(total.argmax(), total.shape)
    return float(total[at]) / len(dots), float(xs[at[1]]), float(ys[at[0]])


def _toilets(views: list[_View]) -> list[Piece]:
    """A round bowl in front of a tank. Both must be there: a basin has no tank."""
    found = []
    for view in views:
        for wide, deep in ((0.36, 0.5), (0.42, 0.6), (0.5, 0.6), (0.54, 0.7)):
            bowl = _ring(wide, deep)
            # Only the round front. The back of the bowl is under the tank.
            bowl = bowl[bowl[:, 1] > 0]
            for half, tank in ((wide / 2, 0.15), (wide / 2 + 0.05, 0.12), (wide / 2 + 0.05, 0.2)):
                top = -deep / 2 + 0.04
                sides = [(sx * half, top - t * tank) for sx in (-1, 1) for t in np.linspace(0, 1, 7)]
                front = [(x, top) for x in np.linspace(-half, half, 9)]
                score, x, y = _best_shape(view, np.concatenate([bowl, np.array(sides + front)]), (0.3, 0.8))
                back = max(y + (top - tank) * view.scale, 0)
                if score >= 0.7 and view.on_wall(x - 0.2 * view.scale, 0.4 * view.scale):
                    found.append(view.piece("toilet", x - 0.2 * view.scale, back, 0.4 * view.scale, y + deep / 2 * view.scale - back, score))
    return found


def _basins(views: list[_View]) -> list[Piece]:
    found = []
    for view in views:
        for wide, deep in ((0.42, 0.3), (0.5, 0.34), (0.64, 0.46), (0.36, 0.5), (0.4, 0.4)):
            score, x, y = _best_shape(view, _ring(wide, deep), (0.12, 0.42))
            if score >= 0.8 and view.on_wall(x - 0.2 * view.scale, 0.4 * view.scale):
                found.append(view.piece("basin", x - 0.3 * view.scale, 0, 0.6 * view.scale, y + (deep / 2 + 0.08) * view.scale, score))
    return found


def _bath(views: list[_View]) -> list[Piece]:
    """A basin also looks a little like a toilet, so look for the best two together."""
    toilets, basins = _toilets(views), _basins(views)
    pairs = [[t, b] for t in toilets for b in basins if not _covers(t, b, 0.1)]
    alone = [[t] for t in toilets] or [[b] for b in basins]
    return max(pairs or alone, key=lambda pair: sum(piece.score for piece in pair), default=[])


def _box(piece: Piece) -> tuple[float, float, float, float]:
    w, d = (piece.depth, piece.width) if piece.turn % 180 else (piece.width, piece.depth)
    return piece.x - w / 2, piece.y - d / 2, piece.x + w / 2, piece.y + d / 2


def _covers(one: Piece, two: Piece, share: float = 0.2) -> bool:
    a, b = _box(one), _box(two)
    wide, deep = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    if wide <= 0 or deep <= 0:
        return False
    return wide * deep > share * min(one.width * one.depth, two.width * two.depth)


def trace_furniture(
    lines: np.ndarray, walls: np.ndarray, area: tuple[float, float, float, float], room: str, scale: float
) -> list[Piece]:
    """The furniture of one room. `area` is the room between its walls."""
    height, width = lines.shape
    x1, y1, x2, y2 = area
    inner = max(int(x1), 0), max(int(y1), 0), min(int(x2), width), min(int(y2), height)
    if inner[2] - inner[0] < 0.8 * scale or inner[3] - inner[1] < 0.8 * scale:
        return []
    views = [_View(lines, walls, inner, turn, scale) for turn in (0, 90, 180, 270)]
    pieces: list[Piece] = []

    def add(piece: Piece | None) -> Piece | None:
        if piece and not any(_covers(piece, other) for other in pieces):
            pieces.append(piece)
            return piece
        return None

    def free(view: _View, x: float, y: float, w: float, d: float) -> bool:
        return not any(_covers(view.piece("", x, y, w, d, 0), other) for other in pieces)

    if room == "toilet":
        for piece in _bath(views):
            add(piece)
    if room in ("bedroom", "mainBedroom"):
        add(_best_box(views, "doubleBed", _steps(1.35, 2.15), _steps(1.85, 2.35), (0, 0.3), False, 0.82, lambda view, x, y, w, d: view.on_wall(x, w)))
    if room in ("bedroom", "mainBedroom", "store", "other"):
        for view in views:
            add(_hatched(view))
    if room in ("living", "dining", "kitchen"):

        def chairs(view: _View, x: float, y: float, w: float, d: float) -> bool:
            # A sofa has a long line for its back. A table has only a row of plates, with gaps.
            rows = range(int(y + 0.15 * scale), int(y + d - 0.15 * scale))
            if any(view.level[row, int(x + 0.9 * w)] - view.level[row, int(x + 0.1 * w)] > 0.7 * w for row in rows):
                return False
            # Two chairs on each long side are four lines across.
            for side, away in ((y, -scale), (y + d, scale)):
                rows = [int(side + away * part) for part in (0.15, 0.2, 0.25, 0.3)]
                lines_across = [
                    (np.diff((view.near_x[row, int(x) : int(x + w)] > 0).astype(int)) == 1).sum()
                    for row in rows
                    if 0 <= row < view.height - 2
                ]
                if max(lines_across, default=0) < 3:
                    return False
            return True

        table = _best_box(views[:2], "diningTable", _steps(1.1, 2.6, 0.1), _steps(0.7, 1.25), (0.3, 99), True, 0.85, chairs)
        if table:
            table.depth += 0.8 * scale
        add(table)
    if room in ("living", "bedroom", "mainBedroom"):

        def sofa_back(view: _View, x: float, y: float, w: float, d: float) -> bool:
            rows = range(int(y + 0.1 * scale), int(y + 0.36 * scale))
            a, b = int(x + 0.1 * w), int(x + 0.9 * w)
            if not free(view, x, y, w, d) or max((view.level[r, b] - view.level[r, a]) / (b - a) for r in rows) < 0.72:
                return False
            # The lines between the seats.
            c, e = int(y + 0.42 * d), int(y + 0.88 * d)
            return max((view.upright[e, k] - view.upright[c, k]) / (e - c) for k in range(int(x + 0.22 * w), int(x + 0.78 * w))) > 0.8

        def at_wall(view: _View, x: float, y: float, w: float, d: float) -> bool:
            return view.on_wall(x, w) and sofa_back(view, x, y, w, d)

        # A sofa stands at a wall more often than in the middle, so look there first.
        longest, deeps = 3.6 if room == "living" else 2.6, _steps(0.7, 1.05)
        first = add(_best_box(views, "sofa", _steps(1.4, longest, 0.1), deeps, (0, 0.35), True, 0.66, at_wall))
        if room == "living":
            for _ in range(2):
                add(_best_box(views, "sofa", _steps(1.1 if first else 1.4, 3.6, 0.1), deeps, (0, 99), True, 0.7, sofa_back))
    if room == "kitchen":
        for view in views:
            for piece in _counters(view):
                add(piece)
    if room == "living":

        def table_top(view: _View, x: float, y: float, w: float, d: float) -> bool:
            return free(view, x, y, w, d) and view.empty(x, y, w, d)

        best = (0.0, 0.0, 0.0, 0.0)
        for size in _steps(0.6, 1.2):
            score, x, y = _best_shape(views[0], _ring(size, size, 72), (0.5, 99))
            best = max(best, (score, x, y, size))
        size = best[3] * scale
        if best[0] > 0.88 and table_top(views[0], best[1] - size / 2, best[2] - size / 2, size, size):
            add(views[0].piece("coffeeTable", best[1] - size / 2, best[2] - size / 2, size, size, best[0]))
        else:
            add(_best_box(views[:2], "coffeeTable", _steps(0.7, 1.6, 0.1), _steps(0.45, 0.95), (0.5, 99), True, 0.9, table_top))
    if room in ("living", "bedroom", "mainBedroom"):

        def tv_wall(view: _View, x: float, y: float, w: float, d: float) -> bool:
            return free(view, x, y, w, d) and view.on_wall(x, w) and view.wall[int(x) : int(x + w)].mean() > 0.9

        add(_best_box(views, "tvUnit", _steps(1.2, 2.6, 0.1), _steps(0.25, 0.5), (0, 0.08), False, 0.85, tv_wall))
    return pieces


def _near_a_side(block: Block, areas: list[Area], near: float) -> bool:
    """The line of a bed or a stair can look like a thin wall. A real wall is on a side of a room."""
    level = block.x2 - block.x1 >= block.y2 - block.y1
    middle = (block.y1 + block.y2) / 2 if level else (block.x1 + block.x2) / 2
    start, end = (block.x1, block.x2) if level else (block.y1, block.y2)
    for x1, y1, x2, y2 in areas:
        low, high, sides = (x1, x2, (y1, y2)) if level else (y1, y2, (x1, x2))
        if min(end, high) - max(start, low) > 0 and min(abs(middle - side) for side in sides) <= near:
            return True
    return False


def _touch(a: Block, b: Block, slack: float) -> bool:
    return a.x1 <= b.x2 + slack and a.x2 >= b.x1 - slack and a.y1 <= b.y2 + slack and a.y2 >= b.y1 - slack


def _usual_thickness(walls: list[tuple[float, float]]) -> float:
    """The thickness of the middle metre of all walls. walls: (thickness, length)."""
    half, total = sum(long for _, long in walls) / 2, 0.0
    for thick, long in sorted(walls):
        total += long
        if total >= half:
            return thick
    return 0


def trace_home(
    image: Image.Image, walls: np.ndarray, factor: float, scale: float,
    rooms: list[tuple[Area, str | None]], printed: list[Area],
) -> tuple[list[Block], list[Piece]]:  # fmt: skip
    """The walls and the furniture, in pixels of `image`.

    `walls` is the mask of the filled walls. It is `factor` times the size of the picture, and it
    has `scale` pixels for one metre. `rooms` and `printed` (the texts) are in pixels of the picture.
    A room without a kind gets no furniture.
    """
    areas = [tuple(value * factor for value in area) for area, _ in rooms]
    traced = [(block, *sorted((block.x2 - block.x1, block.y2 - block.y1))) for block in trace_walls(walls, scale)]
    on_side = [_near_a_side(block, areas, ON_SIDE * scale) for block, _, _ in traced]
    usual = _usual_thickness([(thick, long) for (_, thick, long), near in zip(traced, on_side, strict=True) if near])
    # Sure walls first. Then all that touches them: a bed, a drain or a TV stands free.
    real, rest = [], []
    for (block, thick, long), near in zip(traced, on_side, strict=True):
        like_a_wall = thick >= 0.6 * usual and long >= 0.5 * scale
        (real if near and like_a_wall else rest).append(block)
    touching = True
    while touching:
        touching = [block for block in rest if any(_touch(block, other, 0.04 * scale) for other in real)]
        rest = [block for block in rest if block not in touching]
        real += touching
    blocks = [Block(b.x1 / factor, b.y1 / factor, b.x2 / factor, b.y2 / factor) for b in real]

    zoom = FINE * factor / scale
    size = round(image.width * zoom), round(image.height * zoom)
    if not (0 < size[0] <= 6000 and 0 < size[1] <= 6000) or not any(kind for _, kind in rooms):
        return blocks, []
    fine_walls = np.asarray(Image.fromarray(walls > 0).resize(size))
    lines = thin_lines(np.asarray(image.convert("L").resize(size)), FINE).astype(np.float32)
    for x1, y1, x2, y2 in printed:
        lines[max(int(y1 * zoom) - 2, 0) : max(int(y2 * zoom) + 2, 0), max(int(x1 * zoom) - 2, 0) : max(int(x2 * zoom) + 2, 0)] = 0
    lines[fine_walls] = 0
    pieces = []
    for area, kind in rooms:
        for p in () if kind is None else trace_furniture(lines, fine_walls, tuple(value * zoom for value in area), kind, FINE):
            pieces.append(Piece(p.kind, p.x / zoom, p.y / zoom, p.width / zoom, p.depth / zoom, p.turn, p.score))
    return blocks, pieces
