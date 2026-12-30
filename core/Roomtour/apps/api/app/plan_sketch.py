"""Redraws a plan that somebody drew with a pen, so that the rules for printed plans can read it.

A printed plan has thick, straight walls on plain paper. A sketch has thin walls that lean, on paper
with a texture and a shadow, next to a pen or a ruled page. So this file finds the pen, follows each
stroke that goes across or down, and draws the walls again: straight, thick and black on white. The
doors stay gaps, and a window becomes thin lines in the wall. All places stay where they are in the photo.
"""

import re
from dataclasses import dataclass

import cv2
import numpy as np
from PIL import Image

from app.plan_rules import Word

SIDE = 1400  # pixels of the longer side during the work
PEN = 45  # how much darker than the paper around it a stroke is
# All parts of the longer side of the plan, because the scale is not known yet.
SHORT = 0.035  # a shorter stroke is a letter or an arrow
TOUCH = 0.03  # two strokes this close touch each other
LEAN = 0.045  # pieces of one wall can be this far apart, because no hand draws straight
DOOR = 0.17  # the widest door
LEAF = 0.19  # a longer stroke with a free end is a wall, and not a door leaf
WALL = 0.014  # how thick we draw a wall


_SIZE = r"\d{1,2}(?:[.,]\d{1,2})?\s*m\s*[x×*]\s*\d{1,2}(?:[.,]\d{1,2})?\s*m"
_TWO_SIZES = re.compile(rf"^\s*({_SIZE})\s*({_SIZE})\s*$", re.I)
_NO_POINT = re.compile(r"(?<![\d.,])([2-9])(\d)(?=\s*m\b)", re.I)


def written(words: list[Word]) -> list[Word]:
    """The texts of a sketch. Two sizes beside each other can come as one text, and a point of a pen gets lost."""
    found = []
    for word in words:
        if match := _TWO_SIZES.match(word.text):
            middle = word.x1 + (word.x2 - word.x1) * len(match[1]) / len(match[1] + match[2])
            parts = [
                word.model_copy(update={"text": match[1], "x2": middle}),
                word.model_copy(update={"text": match[2], "x1": middle + 0.5 * word.height}),
            ]
        else:
            parts = [word]
        for part in parts:
            # "3.9m x 35m" is 3.5 m. Only beside a number that has its point.
            if re.search(r"\d[.,]\d", part.text) and re.search(r"[x×*]", part.text):
                part = part.model_copy(update={"text": _NO_POINT.sub(r"\1.\2", part.text)})
            found.append(part)
    return found


@dataclass(eq=False)
class Stroke:
    """`at` is its place across, and it goes from `start` to `end`."""

    vertical: bool
    at: float
    start: float
    end: float
    window: bool = False

    @property
    def length(self) -> float:
        return self.end - self.start

    def away(self, other: "Stroke") -> float:
        """The space between two strokes of the same direction, along them. Less than 0: they are beside each other."""
        return max(self.start, other.start) - min(self.end, other.end)


def _pen(image: Image.Image, texts: list[Word]) -> np.ndarray:
    """The strokes of the pen, without its letters. A shadow and the colour of the paper change slowly, so they go away."""
    light = cv2.GaussianBlur(np.asarray(image.convert("L")), (3, 3), 0)
    size = max(image.size) // 60 | 1
    ink = cv2.morphologyEx(light, cv2.MORPH_BLACKHAT, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (size, size))) > PEN
    count, parts, stats, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8), connectivity=8)
    large = np.flatnonzero(np.maximum(stats[:, cv2.CC_STAT_WIDTH], stats[:, cv2.CC_STAT_HEIGHT]) > 0.012 * max(image.size))
    kept = set(large[large > 0].tolist())
    # A text can lie over a wall. So a letter goes away as a piece of ink, and not as a part of the picture.
    for text in texts:
        more = 0.3 * min(text.x2 - text.x1, text.height)
        for n in list(kept):
            x, y, w, h = stats[n][:4].tolist()
            if text.x1 - more < x and x + w < text.x2 + more and text.y1 - more < y and y + h < text.y2 + more:
                kept.discard(n)
    return np.isin(parts, list(kept)).astype(np.uint8)


def _windows(ink: np.ndarray, side: float) -> list[Stroke]:
    """A box over the wall, mostly with a line in its middle. Inside it is one long narrow hole, or two."""
    closed = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    count, _, stats, _ = cv2.connectedComponentsWithStats(1 - closed, connectivity=4)
    holes: list[list[int]] = []
    for x, y, w, h, area in stats[1:count].tolist():
        long, narrow = max(w, h), min(w, h)
        if 0.03 * side < long < 0.3 * side and 0.004 * side < narrow < 0.05 * side and long > 2 * narrow and area > 0.6 * w * h:
            holes.append([x, y, x + w, y + h])
    boxes: list[list[int]] = []
    near = 0.02 * side
    for hole in holes:
        vertical = hole[3] - hole[1] > hole[2] - hole[0]
        for box in boxes:
            a, b = (1, 0) if vertical else (0, 1)
            shared = min(box[a + 2], hole[a + 2]) - max(box[a], hole[a])
            apart = max(box[b], hole[b]) - min(box[b + 2], hole[b + 2])
            if shared > 0.6 * (hole[a + 2] - hole[a]) and apart < near:
                box[:] = min(box[0], hole[0]), min(box[1], hole[1]), max(box[2], hole[2]), max(box[3], hole[3])
                break
        else:
            boxes.append(list(hole))
    found = []
    for x1, y1, x2, y2 in boxes:
        if y2 - y1 > x2 - x1:
            found.append(Stroke(True, (x1 + x2) / 2, y1, y2, True))
        else:
            found.append(Stroke(False, (y1 + y2) / 2, x1, x2, True))
        edge = int(0.008 * side)
        ink[max(y1 - edge, 0) : y2 + edge, max(x1 - edge, 0) : x2 + edge] = 0
    return found


def _strokes(ink: np.ndarray, vertical: bool, side: float) -> list[Stroke]:
    """The strokes of one direction. They can lean and bend."""
    part = ink.T if vertical else ink
    part = np.ascontiguousarray(part)
    pen = max(int(0.012 * side), 5)
    # Where a line crosses this direction, the ink is high. What stays goes along it.
    high = cv2.morphologyEx(part, cv2.MORPH_OPEN, np.ones((pen, 1), np.uint8))
    along = cv2.morphologyEx(part & (1 - high), cv2.MORPH_CLOSE, np.ones((3, pen * 2 + 1), np.uint8))
    count, parts, stats, _ = cv2.connectedComponentsWithStats(along, connectivity=8)
    found = []
    for n in range(1, count):
        x, y, w, h, _ = stats[n].tolist()
        if w < SHORT * side or h > 0.25 * w + pen:
            continue
        rows = np.nonzero(parts[y : y + h, x : x + w] == n)[0]
        found.append(Stroke(vertical, y + float(np.median(rows)), x, x + w))
    return found


def _aligned(strokes: list[Stroke], lean: float) -> None:
    """The pieces of one wall get one place. The walls beside a window or a door also belong to it."""
    groups: list[list[Stroke]] = []
    for stroke in sorted(strokes, key=lambda one: -one.length):
        fits = [
            (abs(_place(group) - stroke.at), n) for n, group in enumerate(groups)
            if group[0].vertical == stroke.vertical and abs(_place(group) - stroke.at) < lean
        ]  # fmt: skip
        if fits:
            groups[min(fits)[1]].append(stroke)
        else:
            groups.append([stroke])
    for group in groups:
        at = _place(group)
        for stroke in group:
            stroke.at = at


def _place(group: list[Stroke]) -> float:
    return sum(one.at * one.length for one in group) / sum(one.length for one in group)


def _touching(stroke: Stroke, end: float, others: list[Stroke], reach: float) -> list[Stroke]:
    """The strokes of the other direction at this end."""
    return [
        one for one in others
        if one.vertical != stroke.vertical and abs(one.at - end) < reach and one.start - reach < stroke.at < one.end + reach
    ]  # fmt: skip


def _without_leaves(strokes: list[Stroke], reach: float, side: float) -> list[Stroke]:
    """A door leaf, and the flat top of its arc, end in the room. A wall ends at a wall, or goes on after a gap."""
    kept = list(strokes)
    while True:
        loose = []
        for one in kept:
            if one.window or one.length > LEAF * side:
                continue
            for end, way in ((one.start, -1), (one.end, 1)):
                goes_on = any(
                    other is not one and other.vertical == one.vertical and other.at == one.at
                    and -reach < ((other.start - one.end) if way == 1 else (one.start - other.end)) < DOOR * side
                    for other in kept
                )  # fmt: skip
                if not goes_on and not _touching(one, end, kept, reach):
                    loose.append(one)
                    break
        if not loose:
            return kept
        # One at a time, the shortest first: without the leaf, the arc is loose too.
        kept.remove(min(loose, key=lambda one: one.length))


def _groups(strokes: list[Stroke], reach: float, side: float) -> list[list[Stroke]]:
    """Strokes that touch, or go on after a door, are one plan. A dimension line and the ruled page beside it are not."""
    groups: list[list[Stroke]] = []

    def joined(one: Stroke, other: Stroke) -> bool:
        if one.vertical == other.vertical:
            return abs(one.at - other.at) < LEAN * side and one.away(other) < reach
        return (one.start - reach < other.at < one.end + reach) and (other.start - reach < one.at < other.end + reach)

    for stroke in strokes:
        mine = [group for group in groups if any(joined(stroke, one) for one in group)]
        groups = [group for group in groups if group not in mine] + [[stroke, *(one for group in mine for one in group)]]
    return groups


def _box(group: list[Stroke]) -> tuple[float, float, float, float]:
    xs = [value for one in group for value in ((one.at, one.at) if one.vertical else (one.start, one.end))]
    ys = [value for one in group for value in ((one.start, one.end) if one.vertical else (one.at, one.at))]
    return min(xs), min(ys), max(xs), max(ys)


def redrawn(image: Image.Image, words: list[Word]) -> Image.Image | None:
    """The same plan with clean walls, in the size of `image`. None: there is no sketch of a plan in it."""
    factor = SIDE / max(image.size)
    small = image.resize((round(image.width * factor), round(image.height * factor)), Image.Resampling.LANCZOS)
    texts = [
        word.model_copy(update={side: getattr(word, side) * factor for side in ("x1", "y1", "x2", "y2")})
        for word in words if len(word.text.strip()) > 1
    ]  # fmt: skip
    ink = _pen(small, texts)
    if not 0.002 < ink.mean() < 0.2:
        return None
    windows = _windows(ink, SIDE)
    strokes = [*_strokes(ink, False, SIDE), *_strokes(ink, True, SIDE), *windows]
    if not 6 <= len(strokes) <= 400:
        return None

    def size(group: list[Stroke]) -> float:
        x1, y1, x2, y2 = _box(group)
        return (x2 - x1) * (y2 - y1)

    plan = max(_groups(strokes, TOUCH * SIDE, SIDE), key=size)
    x1, y1, x2, y2 = _box(plan)
    side = max(x2 - x1, y2 - y1)
    if min(x2 - x1, y2 - y1) < 0.15 * SIDE or not all(sum(one.vertical == way for one in plan) >= 2 for way in (True, False)):
        return None
    reach = TOUCH * side
    _aligned(plan, LEAN * side)
    plan = _without_leaves(plan, reach, side)
    # Each wall ends exactly at the wall that it meets.
    ends = []
    for one in plan:
        spots = []
        for end in (one.start, one.end):
            near = [] if one.window else _touching(one, end, plan, reach)
            spots.append(min((other.at for other in near), key=lambda at: abs(at - end), default=end))
        ends.append(spots)
    for one, (start, end) in zip(plan, ends, strict=True):
        one.start, one.end = start, max(end, start + 1)

    drawn = np.full((small.height, small.width), 255, np.uint8)
    thick = max(int(WALL * side), 6)
    half = thick // 2

    def box(one: Stroke, more: int) -> tuple[slice, slice]:
        across = slice(max(int(one.at) - half, 0), int(one.at) + half + 1)
        along = slice(max(int(one.start) - more, 0), int(one.end) + more + 1)
        return (along, across) if one.vertical else (across, along)

    for one in plan:
        if not one.window:
            drawn[box(one, half)] = 0
    for one in windows:
        if one in plan:
            # A wall that the pen drew up to the window can go a little into it.
            rows, columns = box(one, 0)
            drawn[rows, columns] = 255
            for shift in (-half, 0, half - 1):
                line = slice(max(int(one.at) + shift, 0), int(one.at) + shift + 2)
                drawn[(rows, line) if one.vertical else (line, columns)] = 0
    return Image.fromarray(drawn).resize(image.size, Image.Resampling.LANCZOS).convert("RGB")
