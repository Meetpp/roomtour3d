"""Reads a plan from its walls, for plans that do not print the size of each room.

`plan_rules.py` starts from the printed sizes. Most of the world prints less: only names, only
areas, or nothing. So this file starts from the drawing: find the walls, close the doors and the
windows, and each closed area is a room. The names give the rooms their type, and any size that is
printed gives the scale. No AI, only measuring. All values are in pixels of the working picture.
"""

import re
from dataclasses import dataclass, field

import cv2
import numpy as np
from PIL import Image

from app.home_format import RoomType
from app.plan_trace import Block, trace_walls

SIDE, FIND_SIDE = 1200, 1400  # pixels of the longer side: to read a plan, and to find the plans of a page
WALL = 0.2  # metres: a usual wall, only for the first guess of the scale
DETAIL = 70  # pixels of one metre that show walls and doors best
DOOR, WIDE = 1.35, 4.5  # metres: the widest door, and the widest window
MIN_AREA = 0.9  # square metres of the smallest room
MIN_WIDE = 0.65  # metres: a smaller strip is a cupboard or a sill
GUESS_DOOR = 0.85
THICKEST = 0.7  # metres: we keep not more of a wall than this
WIDEST = 0.045  # of the picture: anything wider is a column or an area, not a usual wall
STRAIGHT = 0.5  # of the edge of a picture of walls
MAX_PIECES = 1500  # a photo falls into more loose pieces than the walls of a tower


@dataclass
class Gap:
    """An opening in a wall. `at` is the middle of the wall, and it goes from `start` to `end`."""

    vertical: bool
    at: float
    start: float
    end: float
    glass: bool  # it has lines along the wall
    weak: bool = False  # only a line of the drawing, no wall beside it
    maybe: bool = False  # too wide for a door, and nothing shows a window


@dataclass(eq=False)
class Region:
    mask: np.ndarray  # inside its box
    x: int
    y: int
    area: int
    name: str = ""
    type: RoomType = "other"
    size: tuple[str, str, float, float] | None = None
    square: float | None = None  # printed area in square metres
    corners: list[tuple[float, float]] = field(default_factory=list)

    @property
    def box(self) -> tuple[int, int, int, int]:
        return self.x, self.y, self.x + self.mask.shape[1], self.y + self.mask.shape[0]

    def holds(self, x: float, y: float) -> bool:
        a, b = int(x) - self.x, int(y) - self.y
        return 0 <= b < self.mask.shape[0] and 0 <= a < self.mask.shape[1] and bool(self.mask[b, a])


@dataclass
class Layout:
    walls: np.ndarray
    scale: float  # pixels of one metre, a guess until a printed size is found
    regions: list[Region]
    gaps: list[tuple[Gap, int, int]]  # with the region on both sides, -1 is outside
    score: float

    @property
    def box(self) -> tuple[int, int, int, int]:
        boxes = [region.box for region in self.regions]
        return min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)

    @property
    def worth(self) -> float:
        """The score, but less for a shape that is much smaller than the picture."""
        x1, y1, x2, y2 = self.box
        return self.score * min(float((x2 - x1) * (y2 - y1)) ** 0.5 / (0.3 * max(self.walls.shape)), 1)


# --- The walls ---


def wall_candidates(pixels: np.ndarray, thin: bool = False) -> list[np.ndarray]:
    """Pictures of where the walls can be. Each large plain colour that has the shape of bars is one."""
    small = pixels.astype(np.int16)
    codes = (small // 20) @ np.array([1, 16, 256], dtype=np.int16)
    # A pixel inside a plain area has the same colour as its neighbours.
    grey = cv2.cvtColor(pixels, cv2.COLOR_RGB2GRAY)
    flat = cv2.morphologyEx(grey, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8)) < 12
    found, counts = np.unique(codes[flat], return_counts=True)
    masks: list[np.ndarray] = []
    total = grey.size

    def add(mask: np.ndarray) -> None:
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        # A wide area is a dark page, a garden or a photo, or it is a thick column. Try it both ways.
        size = int(WIDEST * max(grey.shape))
        wide = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((size, size), np.uint8))
        if cv2.countNonZero(wide) > 0.4 * cv2.countNonZero(mask):
            keep(mask, 0.5)
            mask = mask & (1 - cv2.dilate(wide, np.ones((3, 3), np.uint8)))
        keep(mask)

    def keep(mask: np.ndarray, most: float = 0.3) -> None:
        # A few per cent of a page is wall. The paper and the floors are much more.
        share = cv2.countNonZero(mask) / total
        if 0.002 < share < most and all(cv2.countNonZero(mask ^ other) > 0.002 * total for other in masks):
            masks.append(mask)

    for code in found[np.argsort(-counts)][:8]:
        if counts[found == code][0] < 0.001 * total:
            break
        colour = np.median(small[flat & (codes == code)], axis=0)
        add(cv2.inRange(pixels, np.clip(colour - 31, 0, 255), np.clip(colour + 31, 0, 255)) // 255)
    paper = np.percentile(grey, 75)
    dark = (grey < paper - 90).astype(np.uint8)
    add(dark)
    # A wall can also be two thin lines. Fill the space between them.
    for wide in (7, 13):
        lines = cv2.morphologyEx(dark, cv2.MORPH_OPEN, np.ones((1, 25), np.uint8)) | cv2.morphologyEx(
            dark, cv2.MORPH_OPEN, np.ones((25, 1), np.uint8)
        )
        add(cv2.morphologyEx(cv2.morphologyEx(lines, cv2.MORPH_CLOSE, np.ones((wide, wide), np.uint8)),
                             cv2.MORPH_OPEN, np.ones((wide // 2 + 1, wide // 2 + 1), np.uint8)))  # fmt: skip
    if thin:
        # An office plan draws the walls between its rooms as one line.
        size = max(int(0.012 * max(grey.shape)), 5) | 1
        line = (cv2.morphologyEx(grey, cv2.MORPH_BLACKHAT, np.ones((size, size), np.uint8)) > 40).astype(np.uint8)
        long = max(int(0.018 * max(grey.shape)), 15)
        lines = cv2.morphologyEx(line, cv2.MORPH_OPEN, np.ones((1, long), np.uint8)) | cv2.morphologyEx(line, cv2.MORPH_OPEN, np.ones((long, 1), np.uint8))
        keep(cv2.dilate(lines, np.ones((3, 3), np.uint8)) | cv2.morphologyEx(dark, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)))
    return masks


def _thickness(mask: np.ndarray) -> float:
    """How thick the bars of this picture usually are."""
    far = cv2.distanceTransform(mask, cv2.DIST_L2, 3)
    ridge = (far >= cv2.dilate(far, np.ones((3, 3), np.uint8)) - 0.01) & (far > 1) & (far < WIDEST / 2 * max(mask.shape))
    if not ridge.any():
        return 0
    # By area: a few walls count more than many thin lines.
    values = np.sort(far[ridge])
    total = np.cumsum(values)
    return float(values[np.searchsorted(total, total[-1] / 2)]) * 2


def _bars(mask: np.ndarray, thick: float) -> np.ndarray:
    """Only long pieces. Text, columns and furniture of the same colour go away."""
    thin = max(int(0.3 * thick), 1)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((thin, thin), np.uint8))
    long = max(int(3 * thick), 9)
    kept = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((1, long), np.uint8))
    kept |= cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((long, 1), np.uint8))
    near = cv2.dilate(kept, np.ones((3, 3), np.uint8))
    walls = mask & near
    # A column between two windows stands alone.
    count, parts, stats, _ = cv2.connectedComponentsWithStats(mask & (1 - near), connectivity=4)
    _, _, w, h, area = stats.T
    column = (np.minimum(w, h) > 0.6 * thick) & (area > 0.85 * w * h)
    column[0] = False
    return walls | column[parts].astype(np.uint8) if 0 < column.sum() < 60 else walls


def _straight(mask: np.ndarray, long: int) -> float:
    """How much of the edge of this picture is in long straight lines. High for walls, low for a photo."""
    edge = straight = 0
    for turned in (mask, mask.T):
        change = (turned[1:] != turned[:-1]).astype(np.uint8)
        edge += int(change.sum())
        straight += int(cv2.morphologyEx(change, cv2.MORPH_OPEN, np.ones((1, long), np.uint8)).sum())
    return straight / edge if edge else 0


def angle_of(mask: np.ndarray) -> float:
    """How many degrees the walls are turned, from -45 to 45. 0 when the plan is straight, or not clear."""
    lines = cv2.HoughLinesP(cv2.Canny(mask * 255, 50, 150), 1, np.pi / 360, 60, minLineLength=max(mask.shape) // 25, maxLineGap=4)
    if lines is None:
        return 0
    x1, y1, x2, y2 = lines.reshape(-1, 4).T.astype(float)
    turn = (np.degrees(np.arctan2(y2 - y1, x2 - x1)) + 45) % 90 - 45
    long = np.hypot(x2 - x1, y2 - y1)
    share, edges = np.histogram(turn, bins=90, range=(-45, 45), weights=long)
    share = share + np.roll(share, 1)
    best = int(share.argmax())
    straight = share[45] + share[44]
    if share[best] < 0.35 * long.sum() or share[best] < 1.5 * straight:
        return 0
    middle = edges[best]
    near = np.abs((turn - middle + 45) % 90 - 45) < 1.5
    if not long[near].any():
        return 0
    result = middle + np.average((turn[near] - middle + 45) % 90 - 45, weights=long[near])
    return float(result) if abs(result) > 1.5 else 0


# --- The openings ---


def _lines_along(light: np.ndarray, vertical: bool, at: float, start: float, end: float, reach: float) -> int:
    """How many lines go along the wall inside this gap."""
    part = light if vertical else light.T
    edge = 0.2 * (end - start)
    part = part[int(start + edge) : int(end - edge) + 1, max(int(at - reach), 0) : int(at + reach) + 1]
    if part.size == 0 or part.shape[1] < 3:
        return 0
    across = np.median(part, axis=0)
    on = across < np.percentile(across, 85) - 25
    return int((np.diff(np.concatenate([[False], on]).astype(int)) == 1).sum())


def _gaps(walls: np.ndarray, blocks: list[Block], light: np.ndarray, scale: float, door: float) -> list[Gap]:
    """From the end of each wall, look along it for the next wall."""
    gaps: list[Gap] = []
    height, width = walls.shape
    for vertical in (False, True):
        mask = walls.T if vertical else walls
        size = mask.shape
        for block in blocks:
            x1, y1, x2, y2 = (block.y1, block.x1, block.y2, block.x2) if vertical else (block.x1, block.y1, block.x2, block.y2)
            thick = y2 - y1
            # A short piece beside a door also shows the direction, but a long wall has no gap at its side.
            if x2 - x1 < 0.8 * thick or thick > 0.8 * scale:
                continue
            low, high = int(y1 + 0.25 * thick), max(int(np.ceil(y2 - 0.25 * thick)), int(y1 + 0.25 * thick) + 1)
            low, high = max(low, 0), min(high, size[0])
            for side in (1, -1):
                far = int(WIDE * scale)
                strip = mask[low:high, int(x2) : int(x2) + far] if side == 1 else mask[low:high, max(int(x1) - far, 0) : int(x1)][:, ::-1]
                if strip.size == 0:
                    continue
                on = strip.mean(axis=0) > 0.4
                if not on.any():
                    continue
                long = int(on.argmax())
                if long < 0.3 * scale:
                    # A small hole in the drawing. Close it, but it is not an opening.
                    if long > 1:
                        a = x2 if side == 1 else x1 - long
                        gaps.append(Gap(vertical, (y1 + y2) / 2, a, a + long, False, True))
                    continue
                a, b = (x2, x2 + long) if side == 1 else (x1 - long, x1)
                lines = _lines_along(light, vertical, (y1 + y2) / 2, a, b, max(0.6 * thick, 0.1 * scale))
                sure = long <= door * scale or lines >= 2
                if sure or long <= 3.5 * scale:
                    gaps.append(Gap(vertical, (y1 + y2) / 2, a, b, lines >= 2, maybe=not sure))
    # Both ends of an opening find it.
    near = 0.25 * scale
    rows: dict[tuple[bool, int], list[Gap]] = {}
    for gap in sorted(gaps, key=lambda g: g.end - g.start):
        row = int(gap.at // near)
        if not any(
            abs(gap.at - k.at) < near and min(gap.end, k.end) - max(gap.start, k.start) > 0.5 * (k.end - k.start)
            for n in (row - 1, row, row + 1) for k in rows.get((gap.vertical, n), ())
        ):  # fmt: skip
            rows.setdefault((gap.vertical, row), []).append(gap)
    return [gap for row in rows.values() for gap in row]


def _glass_lines(lines: np.ndarray, walls: np.ndarray, scale: float) -> list[Gap]:
    """A line of the drawing that goes from wall to wall: a glass front, a railing or an open side."""
    gaps = []
    for vertical in (False, True):
        ink, mask = (lines.T, walls.T) if vertical else (lines, walls)
        near = cv2.dilate(mask, np.ones((3, max(int(0.12 * scale), 2) * 2 + 1), np.uint8))
        joined = cv2.morphologyEx(ink.copy(), cv2.MORPH_CLOSE, np.ones((1, max(int(0.08 * scale), 3) | 1), np.uint8))
        level = cv2.morphologyEx(joined, cv2.MORPH_OPEN, np.ones((1, max(int(0.55 * scale), 9)), np.uint8))
        count, _, stats, _ = cv2.connectedComponentsWithStats(level, connectivity=8)
        for x, y, w, h, _ in stats[1:count]:
            if h > 0.25 * scale or w > 12 * scale:
                continue
            row = min(y + h // 2, near.shape[0] - 1)
            if near[row, max(x - 1, 0)] and near[row, min(x + w, near.shape[1] - 1)]:
                gaps.append(Gap(vertical, y + h / 2, x, x + w, True, True))
    return gaps


def _measures(gap: Gap, texts: list[tuple[float, float, float, float]], light: np.ndarray, scale: float) -> bool:
    """A single line with a text on it is a dimension line, not glass."""
    if gap.end - gap.start < 0.6 * scale or _lines_along(light, gap.vertical, gap.at, gap.start, gap.end, 0.15 * scale) > 1:
        return False
    if not len(texts):
        return False
    x1, y1, x2, y2 = np.asarray(texts).T
    across, along, half = ((x1 + x2) / 2, (y1 + y2) / 2, (x2 - x1) / 2) if gap.vertical else ((y1 + y2) / 2, (x1 + x2) / 2, (y2 - y1) / 2)
    return bool(((gap.start < along) & (along < gap.end) & (np.abs(across - gap.at) < 1.6 * half + 3)).any())


# --- The rooms ---


def _draw(shape: tuple[int, int], gaps: list[Gap], thick: int) -> np.ndarray:
    drawn = np.zeros(shape, np.uint8)
    for gap in gaps:
        a, b, at = int(gap.start) - 2, int(np.ceil(gap.end)) + 2, int(round(gap.at))
        ends = ((at, a), (at, b)) if gap.vertical else ((a, at), (b, at))
        cv2.line(drawn, *ends, 1, thick)
    return drawn


def _regions(walls: np.ndarray, closed: np.ndarray, ink: np.ndarray, scale: float) -> list[Region]:
    """The closed areas. Thin lines that hang on a wall, such as a railing, only keep the outside out."""
    solid = walls | closed
    # A window frame often stops some pixels before the wall. Close such cracks.
    crack = max(int(0.07 * scale), 2) * 2 + 1
    drawn = np.pad(cv2.dilate(ink, np.ones((3, 3), np.uint8)) | solid, crack)
    drawn = cv2.morphologyEx(drawn, cv2.MORPH_CLOSE, np.ones((crack, crack), np.uint8))[crack:-crack, crack:-crack]
    count, parts = cv2.connectedComponents(drawn, connectivity=8)
    on_wall = np.zeros(count, bool)
    on_wall[np.unique(parts[walls > 0])] = True
    on_wall[0] = False
    open_ = np.pad((~on_wall[parts]).astype(np.uint8), 1, constant_values=1)
    outside = cv2.connectedComponents(open_, connectivity=4)[1]
    outside = cv2.dilate((outside == outside[0, 0]).astype(np.uint8), np.ones((3, 3), np.uint8))[1:-1, 1:-1]
    free = ((solid | outside) == 0).astype(np.uint8)
    height, width = free.shape
    count, labels, stats, _ = cv2.connectedComponentsWithStats(free, connectivity=4)
    regions = []
    for number in range(1, count):
        x, y, w, h, area = stats[number]
        if area < 0.3 * MIN_AREA * scale**2 or x == 0 or y == 0 or x + w == width or y + h == height:
            continue
        mask = labels[y : y + h, x : x + w] == number
        regions.append(Region(mask, x, y, int(area)))
    return regions


def widest(region: Region) -> float:
    """The widest square place in the room."""
    return 2 * float(cv2.distanceTransform(np.pad(region.mask, 1).astype(np.uint8), cv2.DIST_C, 3).max())


def outline(region: Region, scale: float) -> list[tuple[float, float]]:
    """The room as a shape with only right angles. A slanted wall becomes some steps."""
    step = 0.3 * scale
    size = max(int(0.35 * scale), 3)
    # Fill the holes of columns and shafts, and drop door niches.
    contours, _ = cv2.findContours(np.pad(region.mask, size + 1).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    full = np.zeros((region.mask.shape[0] + 2 * size + 2, region.mask.shape[1] + 2 * size + 2), np.uint8)
    cv2.drawContours(full, contours, -1, 1, -1)
    kernel = np.ones((size, size), np.uint8)
    clean = cv2.morphologyEx(cv2.morphologyEx(full, cv2.MORPH_CLOSE, kernel), cv2.MORPH_OPEN, kernel)
    count, parts, stats, _ = cv2.connectedComponentsWithStats(clean, connectivity=4)
    if count < 2:
        return []
    clean = (parts == 1 + int(stats[1:, 4].argmax())).astype(np.uint8)
    left, top = region.x - size - 1, region.y - size - 1
    while step < 4 * scale:
        contours, _ = cv2.findContours(clean, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        points = cv2.approxPolyDP(max(contours, key=len), 0.35 * step, True).reshape(-1, 2)
        cuts = []
        for axis in (0, 1):
            groups: list[list[float]] = []
            for value in sorted(points[:, axis].tolist()):
                if groups and value - groups[-1][0] < step:
                    groups[-1].append(value)
                else:
                    groups.append([value])
            low, high = points[:, axis].min(), points[:, axis].max()
            lines = [float(np.median(group)) for group in groups]
            lines[0], lines[-1] = float(low), float(high) + 1
            cuts.append(lines)
        xs, ys = cuts
        if len(xs) < 2 or len(ys) < 2:
            return []
        grid = np.zeros((len(ys) - 1, len(xs) - 1), np.uint8)
        for j in range(len(ys) - 1):
            for i in range(len(xs) - 1):
                cell = clean[int(ys[j]) : int(np.ceil(ys[j + 1])), int(xs[i]) : int(np.ceil(xs[i + 1]))]
                grid[j, i] = cell.size > 0 and cell.mean() > 0.5
        count, parts, stats, _ = cv2.connectedComponentsWithStats(grid, connectivity=4)
        if count < 2:
            return []
        corners = _around(parts == 1 + int(np.argmax([
            sum((xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]) for j, i in zip(*np.nonzero(parts == n), strict=True))
            for n in range(1, count)
        ])))  # fmt: skip
        if len(corners) <= 24:
            return [(xs[i] + left, ys[j] + top) for i, j in corners]
        step *= 1.5
    return []


def _around(cells: np.ndarray) -> list[tuple[int, int]]:
    """The corners of a group of cells, in order. A hole in the group is filled."""
    grid = np.pad(cells, 1)
    count, parts = cv2.connectedComponents((~grid).astype(np.uint8), connectivity=4)
    grid = parts != parts[0, 0] if count > 1 else grid
    nexts: dict[tuple[int, int], list[tuple[int, int]]] = {}
    for j, i in zip(*np.nonzero(grid), strict=True):
        for inside, a, b in (
            (grid[j - 1, i], (i, j), (i + 1, j)), (grid[j, i + 1], (i + 1, j), (i + 1, j + 1)),
            (grid[j + 1, i], (i + 1, j + 1), (i, j + 1)), (grid[j, i - 1], (i, j + 1), (i, j)),
        ):  # fmt: skip
            if not inside:
                nexts.setdefault(a, []).append(b)
    start = min(nexts)
    path, spot, before = [start], start, (0, -1)
    while True:
        ways = nexts[spot]
        # Where two cells touch only with a corner, turn right to stay on the same cell.
        way = ways[0] if len(ways) == 1 else max(ways, key=lambda w: before[0] * (w[1] - spot[1]) - before[1] * (w[0] - spot[0]))
        ways.remove(way)
        before = way[0] - spot[0], way[1] - spot[1]
        spot = way
        if spot == start:
            break
        path.append(spot)
    corners = [
        p for n, p in enumerate(path)
        if (path[n - 1][0] - p[0]) * (path[(n + 1) % len(path)][1] - p[1]) != (path[n - 1][1] - p[1]) * (path[(n + 1) % len(path)][0] - p[0])
    ]  # fmt: skip
    return [(i - 1, j - 1) for i, j in corners]


def largest_box(corners: list[tuple[float, float]]) -> tuple[float, float, float, float]:
    """The largest rectangle inside a shape with right angles."""
    xs, ys = sorted({x for x, _ in corners}), sorted({y for _, y in corners})
    path = np.array(corners, np.float32)
    inside = np.array([
        [cv2.pointPolygonTest(path, ((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2), False) > 0 for i in range(len(xs) - 1)]
        for j in range(len(ys) - 1)
    ])  # fmt: skip
    best = 0.0, (xs[0], ys[0], xs[-1], ys[-1])
    for a in range(len(ys) - 1):
        for b in range(a + 1, len(ys)):
            open_ = inside[a:b].all(axis=0)
            i = 0
            while i < len(open_):
                k = i
                while k < len(open_) and open_[k]:
                    k += 1
                if k > i:
                    best = max(best, ((xs[k] - xs[i]) * (ys[b] - ys[a]), (xs[i], ys[a], xs[k], ys[b])))
                i = max(k, i + 1)
    return best[1]


def _solid(region: Region, walls: np.ndarray) -> float:
    """How much of the edge of a room is a real wall."""
    x1, y1, x2, y2 = region.box
    mask = np.pad(region.mask, 3).astype(np.uint8)
    ring = cv2.dilate(mask, np.ones((5, 5), np.uint8)) - mask
    near = np.pad(walls, 3)[y1 : y2 + 6, x1 : x2 + 6]
    return float((near[ring > 0] > 0).mean())


def _groups(regions: list[Region], reach: float) -> list[list[Region]]:
    """Rooms with not more than a wall between them are one plan."""
    groups: list[list[Region]] = []
    for region in regions:
        a = region.box
        near = [
            group for group in groups
            if any(max(a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3]) < reach for b in (other.box for other in group))
        ]  # fmt: skip
        groups = [group for group in groups if group not in near] + [[region, *(r for group in near for r in group)]]
    return groups


def _score(regions: list[Region], scale: float) -> float:
    """High when some good rooms cover the whole plan. Furniture gives many small shapes with holes between them."""
    points = np.array([corner for region in regions for corner in region.corners], np.float32)
    hull = cv2.contourArea(cv2.convexHull(points))
    if not hull:
        return 0
    areas = np.array([region.area for region in regions], float)
    good = np.zeros(len(regions))
    for n, region in enumerate(regions):
        shape = abs(cv2.contourArea(np.array(region.corners, np.float32)))
        fill = min(region.area / shape, shape / region.area)
        good[n] = max(fill - 0.5, 0) * 2 * min(1, 8 / len(region.corners))
    covered = float((areas * good).sum() / hull)
    many = float(areas.sum() ** 2 / (areas**2).sum())  # how many rooms, when a small one counts less
    small = float((areas < 1.6 * scale**2).mean())
    return covered * min(many, 12) ** 0.5 * (1 - 0.7 * small)


def _bars_of(mask: np.ndarray, scale: float | None, quick: bool) -> tuple[np.ndarray, list[Block], float] | None:
    """The walls of this picture, if it can be a plan: as a mask, as blocks, and the first scale."""
    thick = _thickness(mask)
    side = max(mask.shape)
    if not 2 < thick < 0.04 * side:
        return None
    walls = _bars(mask, thick)
    if not walls.any() or cv2.connectedComponents(walls)[0] > MAX_PIECES // (3 if quick else 1):
        return None
    if _straight(walls, int(2.5 * thick)) < (0.85 if quick else 0.6) * STRAIGHT:
        return None
    scale = scale or max(_thickness(walls), 3) / WALL
    blocks = trace_walls(walls, scale)
    return (walls, blocks, scale) if 4 <= len(blocks) <= 1500 else None


def _layouts(
    light: np.ndarray, walls: np.ndarray, blocks: list[Block], scale: float, known: bool, door: float,
    ink: dict[int, np.ndarray], texts: list[tuple[float, float, float, float]],
) -> list[Layout]:  # fmt: skip
    """Each plan that this picture of walls shows."""
    side = max(walls.shape)
    gaps = _gaps(walls, blocks, light, scale, door)
    if not known:
        # Doors tell more than the thickness of the walls. Look again with the better scale.
        doors = [g.end - g.start for g in gaps if not g.glass and not g.weak and not g.maybe]
        if len(doors) >= 3:
            better = float(np.median(doors)) / GUESS_DOOR
            if 0.5 < better / scale < 2:
                scale = better
                gaps = _gaps(walls, blocks, light, scale, door)
    thin = max(int(0.12 * scale), 3) | 1
    if thin not in ink:
        ink[thin] = (cv2.morphologyEx(light, cv2.MORPH_BLACKHAT, np.ones((thin, thin), np.uint8)) > 28).astype(np.uint8)
    lines = ink[thin].copy()
    lines[walls > 0] = 0
    weak = [gap for gap in _glass_lines(lines, walls, scale) if not _measures(gap, texts, light, scale)]
    line = max(int(0.06 * scale), 2)
    closed = _draw(walls.shape, gaps, line) | _draw(walls.shape, weak, 2)
    regions = _regions(walls, closed, lines, scale)
    # A wide gap in the outer wall is a window. Inside the home it is an open side, so open it again.
    inner = {
        id(gap) for gap in gaps
        if gap.maybe and all(any(region.holds(*spot) for region in regions) for spot in _beside(gap, 0.25 * scale))
    }  # fmt: skip
    if inner:
        gaps = [gap for gap in gaps if id(gap) not in inner]
        closed = _draw(walls.shape, gaps, line) | _draw(walls.shape, weak, 2)
        regions = _regions(walls, closed, lines, scale)
    # A strip in front of a wall is a counter, a wardrobe or a sill, and no room. Open its line again.
    strips = [region for region in regions if widest(region) < MIN_WIDE * scale]
    if strips and weak:
        keep = []
        for gap in weak:
            a = (gap.start + gap.end) / 2
            spots = [(gap.at + s * k, a) if gap.vertical else (a, gap.at + s * k) for s in (-1, 1) for k in (4, 0.15 * scale)]
            if not any(strip.holds(*spot) for strip in strips for spot in spots):
                keep.append(gap)
        weak = keep
        closed = _draw(walls.shape, gaps, line) | _draw(walls.shape, weak, 2)
        regions = _regions(walls, closed, lines, scale)
    regions = [
        region for region in regions
        if region.area >= MIN_AREA * scale**2 and widest(region) >= MIN_WIDE * scale and _solid(region, walls) > 0.2
    ]  # fmt: skip
    if not 1 <= len(regions) <= 400:
        return []
    for region in regions:
        region.corners = outline(region, scale)
    regions = [region for region in regions if region.corners]
    found = []
    for group in _groups(regions, 0.6 * scale):
        x1, y1, x2, y2 = (f(r.box[n] for r in group) for n, f in enumerate((min, min, max, max)))
        if max(x2 - x1, y2 - y1) < 0.08 * side:
            continue
        if _straight(walls[y1:y2, x1:x2], int(0.4 * scale)) < STRAIGHT:
            continue
        near = [g for g in gaps + weak if _in(g, (x1, y1, x2, y2), 0.5 * scale)]
        area = light[y1:y2, x1:x2]
        floor = np.median([np.median(light[r.y : r.box[3], r.x : r.box[2]][r.mask]) for r in group])
        # Almost every plan draws its walls darker than its floors.
        dark = 1 if np.median(area[walls[y1:y2, x1:x2] > 0]) < floor - 15 else 0.6
        # Dark ground, or the walls of the neighbour, are not a part of this home.
        rooms = np.zeros_like(walls)
        for r in group:
            rooms[r.y : r.box[3], r.x : r.box[2]] |= r.mask.astype(np.uint8)
        reach = int(THICKEST * scale)
        near_rooms = cv2.dilate(rooms, np.ones((2 * reach + 1, 2 * reach + 1), np.uint8))
        found.append(Layout(walls & near_rooms, scale, group, _joined(near, group, scale), dark * _score(group, scale)))
    return found


def _beside(gap: Gap, far: float) -> list[tuple[float, float]]:
    middle = (gap.start + gap.end) / 2
    return [(gap.at + way * far, middle) if gap.vertical else (middle, gap.at + way * far) for way in (-1, 1)]


def _in(gap: Gap, area: tuple[int, int, int, int], reach: float) -> bool:
    middle = (gap.start + gap.end) / 2
    x, y = (gap.at, middle) if gap.vertical else (middle, gap.at)
    return area[0] - reach < x < area[2] + reach and area[1] - reach < y < area[3] + reach


def _joined(gaps: list[Gap], regions: list[Region], scale: float) -> list[tuple[Gap, int, int]]:
    def at(x: float, y: float) -> int:
        return next((n for n, region in enumerate(regions) if region.holds(x, y)), -1)

    joined = []
    for gap in gaps:
        middle = (gap.start + gap.end) / 2
        sides = []
        for way in (-1, 1):
            hit = -1
            for far in (0.06, 0.15, 0.25, 0.4):
                spot = gap.at + way * max(far * scale, 3)
                hit = at(spot, middle) if gap.vertical else at(middle, spot)
                if hit >= 0:
                    break
            sides.append(hit)
        if sides[0] != sides[1] and gap.end - gap.start >= 0.45 * scale:
            joined.append((gap, *sides))
    return joined


def _without_text(part: np.ndarray) -> None:
    """Remove the letters in this part of a picture. A wall that goes through it stays."""
    if not part.any():
        return
    edge = np.concatenate([part[0], part[-1], part[:, 0], part[:, -1]])
    if edge.mean() > 0.8:
        part[:] = 1  # White text on a dark bar is a hole in the bar.
        return
    _, shapes = cv2.connectedComponents(part, connectivity=8)
    through = np.unique(np.concatenate([shapes[0], shapes[-1], shapes[:, 0], shapes[:, -1]]))
    part[~np.isin(shapes, through)] = 0


def turned_by(image: Image.Image) -> float:
    """The angle of the walls, when most of the drawing is not straight on the page."""
    for mask in wall_candidates(np.asarray(image.convert("RGB"))):
        if not 2 < _thickness(mask) < 0.04 * max(mask.shape) or cv2.connectedComponents(mask)[0] > 4 * MAX_PIECES:
            continue
        if angle := angle_of(mask):
            return angle
    return 0


def _by_names(layout: Layout, names: list[tuple[float, float]], quick: bool) -> float:
    """More when each printed room name has its own room, less when names are together or outside."""
    if quick:
        x1, y1, x2, y2 = layout.box
        room = 2 * layout.scale
        names = [(x, y) for x, y in names if x1 - room < x < x2 + room and y1 - room < y < y2 + room]
    if len(names) < 2:
        return 1
    held = [sum(region.holds(x, y) for x, y in names) for region in layout.regions]
    # Living, dining and kitchen are often one open room.
    return 0.4 + 1.2 * sum(1 + 0.35 * (n - 1) for n in held if n) / len(names)


def read_layouts(
    image: Image.Image, texts: list[tuple[float, float, float, float]] = (), scale: float | None = None, quick: bool = False,
    names: list[tuple[float, float]] = (), thin: bool = False,
) -> list[Layout]:  # fmt: skip
    """The plans in this picture, the best way to see each one. `image` is the small working picture.

    `quick` only finds where the plans are, on a page that can also be a photo. It gives every way to see
    them, also the wrong ones: the caller first drops what is no plan, and then calls `best_of`.
    `names`: where the room names are printed. `thin`: a wall can be a single line.
    """
    pixels = np.asarray(image.convert("RGB"))
    light = np.asarray(image.convert("L"))
    texts = np.array(texts, float).reshape(-1, 4)
    found: list[Layout] = []
    ink: dict[int, np.ndarray] = {}
    for mask in wall_candidates(pixels, thin):
        for x1, y1, x2, y2 in texts:
            # The letters of a title are as thick as a wall.
            if min(x2 - x1, y2 - y1) > 0.012 * max(light.shape):
                _without_text(mask[max(int(y1) - 2, 0) : int(y2) + 3, max(int(x1) - 2, 0) : int(x2) + 3])
        bars = _bars_of(mask, scale, quick)
        # An office has thinner walls than a house, so the first scale can be too small.
        for more, worth in (((1, 1), (1.8, 0.95)) if quick else ((1, 1), (1.6, 0.93), (2.5, 0.87))) if bars else ():
            walls, blocks, first = bars
            for layout in _layouts(light, walls, blocks, first * (1 if scale else more), scale is not None, DOOR, ink, texts):
                layout.score *= worth * _by_names(layout, names, quick)
                if thin:
                    layout.score *= min(len(layout.regions), 40) ** 0.25  # An office has many rooms, and few have a name.
                found.append(layout)
            if scale:
                break
    if quick:
        return sorted(found, key=lambda one: -one.worth)
    return best_of(found)


def best_of(found: list[Layout]) -> list[Layout]:
    """The best way to see each plan, without the other ways to see the same place."""
    kept: list[Layout] = []
    # A small wrong shape can have a high score. It must not push out the plan around it.
    for layout in sorted(found, key=lambda one: -one.worth):
        if all(_shared(layout.box, other.box) < 0.25 for other in kept):
            kept.append(layout)
    return kept


def _shared(a: tuple[int, int, int, int], b: tuple[int, int, int, int]) -> float:
    wide, deep = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    if wide <= 0 or deep <= 0:
        return 0
    return wide * deep / min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
