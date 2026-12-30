"""From the pixels that the AI gives to a home in metres. No AI here, only calculation.

The AI is good at "where" and bad at "how long". So it gives positions in pixels and the
printed text, and this file calculates every size.
"""

import math
import re
from collections.abc import Callable
from dataclasses import dataclass
from itertools import combinations, product
from statistics import median

import numpy as np
from shapely import LineString, Point, Polygon, box, contains_xy, unary_union

from app.home_format import Address, Corner, Furniture, Home, Need, Opening, Room, Scope, Unit, Wall, WallBlock
from app.plan_reading import ReadLine, Reading, TracedReading

FOOT = 0.3048
TO_METRES: dict[Unit, float] = {"m": 1, "cm": 0.01, "mm": 0.001, "ft": FOOT, "in": FOOT / 12}
# Two wall lines that are closer than this are the two faces of one wall.
WALL_GAP = 0.3
# The same for two rooms with a thick wall between them.
THICK_WALL = 0.45
MIN_SIDE = 0.3
# Used only to draw a plan that shows no sizes, until the user gives one size.
GUESS_DOOR = 0.85
# A drawn leaf is measured more exactly than a gap. The usual one in plans that also print sizes.
DRAWN_LEAF = 0.73
# A space between rooms smaller than this is the thickness of a wall, not a corridor.
MIN_PASSAGE = 0.5
# A piece of wall beside an open side that is shorter than this is only a wrong measurement.
MIN_STUB = 0.15
# A drawn wall further from all rooms than this belongs to a different home.
WALL_REACH = 0.3
# A person cannot come in through a gap smaller than this, so it is only a small hole in the drawing.
SMALL_GAP = 0.5
SHAFT_NOTE = "We found no name and no door here. If it is a room, rename it and add its door."
PASSAGE_NOTE = "We found no name here. It is the space between rooms. Rename it, or correct the rooms beside it."
EPS = 1e-6

_NUMBER = r"(\d+(?:[.,]\d+)?)"
_FEET = re.compile(rf"^{_NUMBER}\s*(?:'|ft|feet|foot)\.?\s*-?\s*(?:{_NUMBER}?\s*(?:(\d+)/(\d+))?\s*(?:\"|in|inch|inches)?\.?)?$")
_INCHES = re.compile(rf"^{_NUMBER}\s*(?:\"|in|inch|inches)\.?$")
_FEET_DASH = re.compile(r"^(\d+)\s*-\s*(\d+)$")
_METRIC = re.compile(rf"^{_NUMBER}\s*(mm|cm|m|mtr|mts|metres?|meters?)?\.?$")


def _number(text: str) -> float:
    # "3,60" is a decimal comma. "3,600" is three thousand six hundred.
    return float(text.replace(",", "") if re.fullmatch(r"\d+,\d{3}", text) else text.replace(",", "."))


def to_metres(text: str | None, unit: Unit | None = None) -> float | None:
    """Read one printed length. None means that the text is not a clear length."""
    if not text:
        return None
    clean = text.strip().lower()
    for old, new in (("''", '"'), ("’’", '"'), ("′′", '"'), ("’", "'"), ("‘", "'"), ("′", "'"),
                     ("”", '"'), ("“", '"'), ("″", '"'), ("–", "-"), ("½", " 1/2"), ("¼", " 1/4"), ("¾", " 3/4")):  # fmt: skip
        clean = clean.replace(old, new)
    clean = re.sub(r"\s+", " ", clean)

    metres = None
    if match := _FEET.match(clean):
        feet, inches, top, bottom = match.groups()
        part = int(top) / int(bottom) if top and int(bottom) else 0
        metres = (_number(feet) + (_number(inches or "0") + part) / 12) * FOOT
    elif match := _INCHES.match(clean):
        metres = _number(match[1]) * FOOT / 12
    elif unit == "ft" and (match := _FEET_DASH.match(clean)):
        metres = (int(match[1]) + int(match[2]) / 12) * FOOT
    elif match := _METRIC.match(clean):
        value, printed = _number(match[1]), match[2]
        if printed:
            metres = value * {"mm": 0.001, "cm": 0.01}.get(printed, 1)
        elif unit and not (1000 <= value <= 30_000 and unit in ("m", "ft", "in")):  # 2400 on a plan in feet is in millimetres.
            metres = value * TO_METRES[unit]
        elif value >= 1000:
            metres = value * 0.001
        elif value >= 100:
            metres = value * 0.01
        elif value < 10:
            metres = value
        # From 10 to 100 with no unit: feet, metres or centimetres. Do not guess.
    return metres if metres and 0.2 <= metres <= 300 else None


def side_in(text: str | None, unit: Unit | None, side: int) -> float | None:
    """One side of a room. An AI can also copy both sides, or both units: "2400 x 3100", or "2400 / 7'-10\"".

    `side`: 0 is the width, 1 is the depth.
    """
    if not text:
        return None
    for part in (text, *re.split(r"[\n(|;=]|\s/\s|/(?=\s*\d+\s*['’′])", text)):
        sides = re.split(r"\s*[x×*]\s*", part.strip(" )"), flags=re.I)
        if metres := to_metres(sides[side] if len(sides) == 2 else part.strip(" )"), unit):
            return metres
    return None


def _box(corners: list[tuple[float, float]]) -> tuple[float, float, float, float]:
    xs, ys = zip(*corners, strict=True)
    return min(xs), min(ys), max(xs), max(ys)


def _length(line: ReadLine) -> float:
    return math.hypot(line.x2 - line.x1, line.y2 - line.y1)


def _fits(metres: float | None, pixels: float, scale: float) -> bool:
    return metres is not None and abs(metres - pixels * scale) <= 0.2 * pixels * scale


def _lines(values: list[float], gap: float) -> list[list[float]]:
    """Group the coordinates that belong to the same wall."""
    groups: list[list[float]] = []
    for value in sorted(set(values)):
        if groups and value - groups[-1][0] <= gap:
            groups[-1].append(value)
        else:
            groups.append([value])
    return groups


def wall_lines(
    values: list[float], boxes: list[tuple[float, float, float, float]], axis: int, gap: float, thick: float
) -> list[list[float]]:
    """The wall lines of one axis. A wall up to `thick` counts only if a room ends and another starts there."""

    def face(before: list[float], after: list[float]) -> bool:
        return after[-1] - before[0] <= thick and any(
            one[axis + 2] in before and two[axis] in after
            and min(one[3 - axis], two[3 - axis]) - max(one[1 - axis], two[1 - axis]) > thick
            for one in boxes for two in boxes
        )  # fmt: skip

    groups: list[list[float]] = []
    for group in _lines(values, gap):
        if groups and face(groups[-1], group):
            groups[-1] = groups[-1] + group
        else:
            groups.append(group)
    return groups


def _solve(
    groups: list[list[float]], scale: float, sizes: list[tuple[float, float, float]]
) -> tuple[Callable[[float], float], Callable[[float], float]]:
    """Place the wall lines of one axis, so that the rooms get their printed sizes.

    Each printed size is strong, each drawn position is weak. sizes: (from pixel, to pixel, metres).
    The first answer places a side of a room on its wall line. The second one places anything else
    that the plan draws, so the two faces of a wall stay apart.
    """
    index = {value: i for i, group in enumerate(groups) for value in group}
    middle = np.array([sum(group) / len(group) for group in groups])
    rows = [np.eye(len(groups)) * 0.005]
    wanted = [middle * scale * 0.005]
    for start, end, metres in sizes:
        # A long room next to two small ones also has the wall between them in its size. Our
        # walls have no thickness, so the small rooms win and the long one takes the difference.
        weight = 1 if index[end] - index[start] == 1 else 0.1
        row = np.zeros(len(groups))
        row[index[end]] += weight
        row[index[start]] -= weight
        rows.append(row[None])
        wanted.append(np.array([metres * weight]))
    placed = np.linalg.lstsq(np.vstack(rows), np.concatenate(wanted), rcond=None)[0]
    placed = np.maximum.accumulate(placed)
    placed -= placed[0]

    def drawn(value: float) -> float:
        # Doors and windows are between the lines. Outside the home, continue with the scale.
        inside = float(np.interp(value, middle, placed))
        return inside + scale * (min(0.0, value - middle[0]) + max(0.0, value - middle[-1]))

    def place(value: float) -> float:
        return float(placed[index[value]]) if value in index else drawn(value)

    return place, drawn


def build_home(reading: Reading) -> Home:
    rooms = [(room, [(p.x, p.y) for p in room.corners]) for room in reading.rooms]
    rooms = [
        (room, corners)
        for room, corners in rooms[:100]
        if 3 <= len(corners) <= 40 and Polygon(corners).area > 0 and room.name.strip()
    ]
    common = dict(
        unit=reading.unit or "m",
        northDeg=_north(reading.north_arrow),
        address=Address(name=reading.address.strip()[:400]) if reading.address and reading.address.strip() else None,
        floors=reading.floors if reading.floors and 1 <= reading.floors <= 200 else None,
        unitFloor=reading.unit_floor if reading.unit_floor is not None and 0 <= reading.unit_floor <= 200 else None,
    )
    height = to_metres(reading.wall_height_text, reading.unit)
    if height and 1.8 <= height <= 10:
        common["wallHeight"] = height
    if not rooms:
        return Home(sizesKnown=False, rooms=[], openings=[], **common)

    # 1. The scale: the middle value of all printed sizes, so one wrong reading does not matter.
    sides = []
    for room, corners in rooms:
        x1, y1, x2, y2 = _box(corners)
        width, depth = side_in(room.width_text, reading.unit, 0), side_in(room.depth_text, reading.unit, 1)
        sides.append([width, depth, x2 - x1, y2 - y1])
    ratios = [m / px for w, d, wide, deep in sides for m, px in ((w, wide), (d, deep)) if m and px]
    whole = _box([corner for _, corners in rooms for corner in corners])
    scales, full_size = _dimension_scales(reading, whole)
    ratios += scales
    known = bool(ratios)
    if known:
        scale = median(ratios)
    elif isinstance(reading, TracedReading) and reading.leaf:
        scale = DRAWN_LEAF / reading.leaf
    else:
        doors = [_length(o) for o in reading.openings if o.kind == "door" and _length(o) > 0]
        scale = GUESS_DOOR / median(doors) if doors else 10 / max(s[2] for s in sides)

    # 2. Wall lines. A small room must not lose a side, so the gap stays below its size.
    smallest = min(min(wide, deep) for _, _, wide, deep in sides)
    gap = min(WALL_GAP / scale, smallest * 0.4)
    across, down, notes, printed_sizes = [], [], [], []
    for (room, corners), (width, depth, wide, deep) in zip(rooms, sides, strict=True):
        x1, y1, x2, y2 = _box(corners)
        if not (_fits(width, wide, scale) and _fits(depth, deep, scale)):
            # Many plans print the long side first. Try the two sizes the other way round.
            if _fits(width, deep, scale) and _fits(depth, wide, scale):
                width, depth = depth, width
        note = "Is this room correct? Check the name and the size." if room.unsure else None
        if (width and not _fits(width, wide, scale)) or (depth and not _fits(depth, deep, scale)):
            note = "The printed size does not match the drawing."
        notes.append(note)
        printed_sizes.append((width, depth))
        if _fits(width, wide, scale):
            across.append((x1, x2, width))
        if _fits(depth, deep, scale):
            down.append((y1, y2, depth))
    if full_size:
        across.append((whole[0], whole[2], full_size[0]))
        down.append((whole[1], whole[3], full_size[1]))
    thick = gap * THICK_WALL / WALL_GAP
    boxes = [_box(corners) for _, corners in rooms]
    place_x, drawn_x = _solve(wall_lines([x for _, c in rooms for x, _ in c], boxes, 0, gap, thick), scale, across)
    place_y, drawn_y = _solve(wall_lines([y for _, c in rooms for _, y in c], boxes, 1, gap, thick), scale, down)

    # 3. The home in metres.
    built, wanted = [], {}
    for number, ((room, corners), note) in enumerate(zip(rooms, notes, strict=True), start=1):
        placed = _closed(_without_tails([(round(place_x(x), 3), round(place_y(y), 3)) for x, y in corners]))
        if len(placed) < 3:
            continue
        wanted[f"room-{number}"] = printed_sizes[number - 1]
        printed = " x ".join(t.strip() for t in (room.width_text, room.depth_text) if t and t.strip())
        built.append(
            Room(
                id=f"room-{number}", name=room.name.strip()[:80], type=room.type, corners=placed,
                printedSize=printed[:80] or None, note=note,
            )  # fmt: skip
        )
    built = _without_overlap(built)
    named = len(built)
    drawn = _drawn_walls(reading, drawn_x, drawn_y, scale)
    spaces = spaces_between([room.corners for room in built], MIN_PASSAGE)
    if drawn:
        spaces = _indoors(spaces, built, drawn, reading, drawn_x, drawn_y)
    spaces = _give_back(built, wanted, spaces)
    for x1, y1, x2, y2 in spaces[: 100 - named]:
        corners = [(x1, y1), (x2, y1), (x2, y2), (x1, y2)]
        number = len(rooms) + len(built) - named + 1
        built.append(Room(id=f"room-{number}", name="Passage", type="hall", corners=corners, note=PASSAGE_NOTE))
    shared = _shared_sides(built)
    openings, vertical = [], {}
    for number, line in enumerate(reading.openings[:300], start=1):
        width = _length(line) * scale
        if width < 0.2:
            continue
        if line.kind == "passage":
            start, end = (place_x(line.x1), place_y(line.y1)), (place_x(line.x2), place_y(line.y2))
            openings += _open_sides(shared, start, end, f"passage-{number}")
            continue
        vertical[f"{line.kind}-{number}"] = abs(line.y2 - line.y1) > abs(line.x2 - line.x1)
        openings.append(
            Opening(
                id=f"{line.kind}-{number}", kind=line.kind,
                x=_limit(place_x((line.x1 + line.x2) / 2)), y=_limit(place_y((line.y1 + line.y2) / 2)),
                width=round(min(max(width, 0.4), 12), 3), main=line.kind == "door" and line.main_entrance,
                note="Is this correct? Check the type, the wall and the width." if line.unsure else None,
            )  # fmt: skip
        )
    common["wallBlocks"] = _own_walls(drawn, built)
    common["furniture"] = _furniture(reading, built, drawn_x, drawn_y, scale)
    home = attach_openings(Home(sizesKnown=known, rooms=built, openings=openings[:300], **common), vertical)
    return _with_shafts(home, shared, named)


def _dimension_scales(
    reading: Reading, whole: tuple[float, float, float, float]
) -> tuple[list[float], tuple[float, float] | None]:
    """Metres for each pixel, from the dimension lines. Also the full width and depth, when only these fit.

    In a sketch, the arrow beside "20 feet" is often shorter than the 20 feet. Then the lines do not agree,
    but the largest size across and the largest size down both fit the outline of the home.
    """
    lines = []
    for line in reading.dimensions:
        metres, pixels = to_metres(line.text, reading.unit), _length(line)
        if metres and pixels > 5:
            lines.append((metres, metres / pixels, abs(line.x2 - line.x1) >= abs(line.y2 - line.y1)))
    ratios = [ratio for _, ratio, _ in lines]
    across = max((metres for metres, _, flat in lines if flat), default=None)
    down = max((metres for metres, _, flat in lines if not flat), default=None)
    wide, deep = whole[2] - whole[0], whole[3] - whole[1]
    if across and down and wide > 0 and deep > 0 and max(ratios) > 1.25 * min(ratios):
        outline = [across / wide, down / deep]
        # A sketch is not exact, so the two can differ a little.
        if max(outline) <= 1.2 * min(outline):
            return outline, (across, down)
    return ratios, None


Place = Callable[[float], float]


def _span(start: float, end: float, place: Place, least: float) -> tuple[float, float]:
    """The place of both ends. The printed sizes can press two lines together, so keep at least this size."""
    a, b = place(start), place(end)
    if b - a < least:
        middle = place((start + end) / 2)
        a, b = middle - least / 2, middle + least / 2
    return _limit(a), _limit(b)


def _drawn_walls(reading: Reading, x: Place, y: Place, scale: float) -> list[Polygon]:
    walls = []
    for wall in reading.walls if isinstance(reading, TracedReading) else []:
        # A wall keeps its thickness. Its length follows the rooms.
        thick = min(wall.x2 - wall.x1, wall.y2 - wall.y1) * scale
        x1, x2 = _span(wall.x1, wall.x2, x, thick)
        y1, y2 = _span(wall.y1, wall.y2, y, thick)
        walls.append(box(x1, y1, x2, y2))
    return walls


def _indoors(
    spaces: list[tuple[float, float, float, float]], rooms: list[Room], walls: list[Polygon],
    reading: Reading, x: Place, y: Place,
) -> list[tuple[float, float, float, float]]:  # fmt: skip
    """Without the spaces that are open to the outside, for example a cut in the outline of the building.

    Fill the plan from the outside, as water. It stops at walls, rooms, doors and windows.
    """
    stops = [Polygon(room.corners) for room in rooms if _valid(room)] + walls
    for line in reading.openings:
        if line.kind != "passage":
            stops.append(LineString([(x(line.x1), y(line.y1)), (x(line.x2), y(line.y2))]).buffer(0.1))
    # Wider stops close the small gaps.
    solid = unary_union(stops).buffer(SMALL_GAP / 2, join_style="mitre")
    left, top, right, bottom = solid.bounds
    left, top, right, bottom = left - 1, top - 1, right + 1, bottom + 1
    free = box(left, top, right, bottom).difference(solid)
    outside = next(part for part in getattr(free, "geoms", [free]) if part.intersects(Point(left, top)))
    outside = outside.buffer(SMALL_GAP / 2, join_style="mitre")
    kept = [s for s in spaces if outside.intersection(box(*s)).area < 0.5 * box(*s).area]
    # A space with rooms all around it stays, also when a window beside it was not found.
    home = unary_union([Polygon(room.corners) for room in rooms if _valid(room)] + [box(*s) for s in kept])
    filled = unary_union([Polygon(part.exterior) for part in getattr(home, "geoms", [home])]).buffer(EPS)
    return [s for s in spaces if s in kept or filled.contains(box(*s))]


def _own_walls(walls: list[Polygon], rooms: list[Room]) -> list[WallBlock]:
    """The walls of this home. A wall that goes on into the next home ends here."""
    if not walls:
        return []
    near = unary_union([Polygon(room.corners) for room in rooms]).buffer(WALL_REACH, join_style="mitre")
    blocks = []
    for wall in walls:
        part = wall.intersection(near)
        for piece in getattr(part, "geoms", [part]):
            if piece.area < 1e-3:
                continue
            x1, y1, x2, y2 = (round(value, 3) for value in piece.bounds)
            if min(x2 - x1, y2 - y1) >= 0.03:
                blocks.append(WallBlock(x1=x1, y1=y1, x2=x2, y2=y2))
    # A very large floor keeps its largest walls.
    return blocks if len(blocks) <= 600 else sorted(blocks, key=lambda b: (b.x1 - b.x2) * (b.y2 - b.y1))[:600]


def _furniture(reading: Reading, rooms: list[Room], x: Place, y: Place, scale: float) -> list[Furniture]:
    pieces = reading.furniture if isinstance(reading, TracedReading) else []
    shapes = [Polygon(room.corners) for room in rooms]
    found = []
    for number, piece in enumerate(pieces[:200], start=1):
        wide, deep = (piece.depth, piece.width) if piece.turn % 180 else (piece.width, piece.depth)
        x1, x2 = _span(piece.x - wide / 2, piece.x + wide / 2, x, 0.85 * wide * scale)
        y1, y2 = _span(piece.y - deep / 2, piece.y + deep / 2, y, 0.85 * deep * scale)
        centre = Point((x1 + x2) / 2, (y1 + y2) / 2)
        if min(x2 - x1, y2 - y1) < 0.1 or not any(shape.contains(centre) for shape in shapes):
            continue
        width, depth = (y2 - y1, x2 - x1) if piece.turn % 180 else (x2 - x1, y2 - y1)
        found.append(
            Furniture(
                id=f"{piece.kind.lower()}-{number}", kind=piece.kind, x=round(centre.x, 3), y=round(centre.y, 3),
                width=round(width, 3), depth=round(depth, 3), turn=piece.turn,
            )  # fmt: skip
        )
    return found


def _without_tails(corners: list[Corner]) -> list[Corner]:
    """Without the parts that have no width: an outline that goes out and comes back on one line.

    A strip thinner than a wall becomes such a tail when both its sides go to the same wall line.
    The room then does not close, and no new size can open the tail.
    """
    points = list(corners)
    i = 0
    while i < len(points) and len(points) > 2:
        a, b, c = points[i - 1], points[i], points[(i + 1) % len(points)]
        back, ahead = (a[0] - b[0], a[1] - b[1]), (c[0] - b[0], c[1] - b[1])
        flat = abs(back[0] * ahead[1] - back[1] * ahead[0]) <= 2e-3 * max(math.hypot(*back), math.hypot(*ahead))
        # Both neighbours on the same side of b: the outline turns back here. Or b repeats.
        if a == b or (flat and back[0] * ahead[0] + back[1] * ahead[1] > 0):
            del points[i]
            i = 0
        else:
            i += 1
    return points


def _give_back(
    rooms: list[Room], wanted: dict[str, tuple[float | None, float | None]],
    spaces: list[tuple[float, float, float, float]],
) -> list[tuple[float, float, float, float]]:  # fmt: skip
    """A room that stops short of its printed size, next to a nameless space with just the missing part.

    Gives that space to the room. Returns the spaces that stay.
    """
    left = list(spaces)
    for number, room in enumerate(rooms):
        for space in list(left):
            x1, y1, x2, y2 = box = _box(room.corners)
            if abs(Polygon(room.corners).area - (x2 - x1) * (y2 - y1)) > 0.01:
                break  # Only a rectangle. We cannot tell what a printed size means for other shapes.
            for axis in (0, 1):  # the direction in which the room gets longer
                other, want = 1 - axis, wanted[room.id][axis]
                whole_side = max(abs(space[other] - box[other]), abs(space[other + 2] - box[other + 2])) < 2e-3
                touches = min(abs(space[axis] - box[axis + 2]), abs(space[axis + 2] - box[axis])) < 2e-3
                if want is None or not (whole_side and touches):
                    continue
                size = box[axis + 2] - box[axis]
                if want - size <= MIN_STUB or abs(size + space[axis + 2] - space[axis] - want) > MIN_STUB:
                    continue
                low, top = min(x1, space[0]), min(y1, space[1])
                high, bottom = max(x2, space[2]), max(y2, space[3])
                corners = [(low, top), (high, top), (high, bottom), (low, bottom)]
                rooms[number] = room = room.model_copy(update={"corners": corners})
                left.remove(space)
                break
    return left


def _without_overlap(rooms: list[Room]) -> list[Room]:
    """Two open rooms can print sizes that share a strip of floor. Give the strip to one of them.

    Without this a wall of one room stands inside the other room. The room that uses less of
    the strip outside the other room becomes smaller.
    """
    rooms = list(rooms)
    for a, b in combinations(range(len(rooms)), 2):
        if len(rooms[a].corners) != 4 or len(rooms[b].corners) != 4:
            continue
        one, two = _box(rooms[a].corners), _box(rooms[b].corners)
        best = None
        for number, box, other in ((a, one, two), (b, two, one)):
            for axis in (0, 1):
                low, high = max(box[axis], other[axis]), min(box[axis + 2], other[axis + 2])
                across = min(box[3 - axis], other[3 - axis]) - max(box[1 - axis], other[1 - axis])
                size, deep = box[axis + 2] - box[axis], box[3 - axis] - box[1 - axis]
                if high - low <= 0.01 or across <= 0.01 or high - low > 0.45 * size:
                    continue
                cut = list(box)
                if low <= box[axis] + EPS:
                    cut[axis] = high
                elif high >= box[axis + 2] - EPS:
                    cut[axis + 2] = low
                else:
                    continue
                lost = (high - low) * (deep - across)
                if best is None or lost < best[0]:
                    best = lost, number, cut, high - low
        if best is None:
            continue
        _, number, (x1, y1, x2, y2), strip = best
        other = rooms[b if number == a else a]
        note = rooms[number].note or (f'A part of this room is also in the size of "{other.name}".'[:200] if strip > 0.3 else None)
        corners = [(x1, y1), (x2, y1), (x2, y2), (x1, y2)]
        rooms[number] = rooms[number].model_copy(update={"corners": corners, "note": note})
    return rooms


def _with_shafts(home: Home, shared: "list[SharedSide]", named: int) -> Home:
    """A space that nobody can enter is a shaft, and a toilet has a window to a shaft or the outside, not a door."""

    def on(side: SharedSide, opening: Opening) -> bool:
        across, along = (opening.x, opening.y) if side.vertical else (opening.y, opening.x)
        return abs(across - side.at) < 5e-3 and side.start < along < side.end

    joins = {opening.id: {id for side in shared if on(side, opening) for id in side.rooms} for opening in home.openings}
    entered = set().union(*(joins[opening.id] for opening in home.openings if opening.kind != "window"))
    rooms = [
        room.model_copy(update={"name": "Shaft", "note": SHAFT_NOTE}) if n >= named and room.id not in entered else room
        for n, room in enumerate(home.rooms)
    ]
    toilets = [Polygon(room.corners).exterior for room in home.rooms if room.type == "toilet"]
    openings = []
    for opening in home.openings:
        outside = not joins[opening.id] and any(wall.distance(Point(opening.x, opening.y)) < 5e-3 for wall in toilets)
        if opening.kind != "passage" and any(
            other.kind == "passage" and max(abs(other.x - opening.x), abs(other.y - opening.y)) < other.width / 2
            and min(abs(other.x - opening.x), abs(other.y - opening.y)) < 5e-3
            for other in home.openings
        ):  # fmt: skip
            continue  # A door or a window in an open side is not real.
        if opening.kind == "door" and not opening.main and outside:
            opening = opening.model_copy(update={"kind": "window", "width": min(opening.width, 0.6)})
        openings.append(opening)
    return home.model_copy(update={"rooms": rooms, "openings": openings})


@dataclass(frozen=True)
class SharedSide:
    """The line where two rooms touch."""

    vertical: bool
    at: float
    start: float
    end: float
    rooms: frozenset[str]

    def opening(self, id: str, start: float, end: float) -> Opening:
        middle = (start + end) / 2
        x, y = (self.at, middle) if self.vertical else (middle, self.at)
        return Opening(id=id, kind="passage", x=round(x, 3), y=round(y, 3), width=round(min(end - start, 12), 3))


def _shared_sides(rooms: list[Room]) -> list[SharedSide]:
    found = []
    for one, two in combinations(rooms, 2):
        for (a, b), (c, d) in product(_sides(one), _sides(two)):
            for axis in (0, 1):  # 0: a vertical line, 1: a horizontal line
                if max(abs(point[axis] - a[axis]) for point in (b, c, d)) > 2e-3:
                    continue
                along = 1 - axis
                start = max(min(a[along], b[along]), min(c[along], d[along]))
                end = min(max(a[along], b[along]), max(c[along], d[along]))
                if end - start >= 0.3:
                    found.append(SharedSide(axis == 0, a[axis], start, end, frozenset((one.id, two.id))))
    return found


def _open_sides(
    shared: list[SharedSide], start: tuple[float, float], end: tuple[float, float], id: str
) -> list[Opening]:
    """An open side, cut to each pair of rooms that it joins. Outside the home it joins nothing."""
    vertical = abs(end[1] - start[1]) > abs(end[0] - start[0])
    axis, along = (0, 1) if vertical else (1, 0)
    at = (start[axis] + end[axis]) / 2
    low, high = sorted((start[along], end[along]))
    openings = []
    for side in shared:
        if side.vertical != vertical or abs(side.at - at) > WALL_GAP:
            continue
        a, b = max(low, side.start), min(high, side.end)
        a = side.start if a - side.start < MIN_STUB else a
        b = side.end if side.end - b < MIN_STUB else b
        if min(b, high) - max(a, low) >= 0.4:
            openings.append(side.opening(f"{id}-{len(openings) + 1}", a, b))
    return openings


def spaces_between(rooms: list[list[Corner]], smallest: float) -> list[tuple[float, float, float, float]]:
    """The spaces between rooms that print no name: a corridor, a lobby, a shaft.

    Without them the home has holes, and the 3D view shows the black background through the floor.
    The rooms cut the plan into a grid. An empty cell is inside the home when rooms stop it on both
    sides of one axis: left and right, or above and below. An empty corner of the outline has open
    sky on two sides, so it stays outside.
    """
    if not rooms:
        return []
    shapes = [Polygon(corners) for corners in rooms]
    xs = sorted({round(x, 3) for corners in rooms for x, _ in corners})
    ys = sorted({round(y, 3) for corners in rooms for _, y in corners})
    if len(xs) < 2 or len(ys) < 2:
        return []
    across, down = np.meshgrid((np.array(xs[1:]) + xs[:-1]) / 2, (np.array(ys[1:]) + ys[:-1]) / 2)
    full = np.zeros(across.shape, bool)
    for shape in shapes:
        full |= contains_xy(shape, across, down)

    def stopped(cells: np.ndarray, axis: int) -> np.ndarray:
        """A room on both sides along this axis."""
        ahead = np.logical_or.accumulate(cells, axis=axis)
        behind = np.flip(np.logical_or.accumulate(np.flip(cells, axis), axis=axis), axis)
        return ahead & behind

    inside = (~full & (stopped(full, 0) | stopped(full, 1))).tolist()

    # One rectangle for each run of cells in a line, then equal runs stacked: one corridor, one room.
    spaces: list[list[float]] = []
    for j, row in enumerate(inside):
        i = 0
        while i < len(row):
            if not row[i]:
                i += 1
                continue
            end = i
            while end + 1 < len(row) and row[end + 1]:
                end += 1
            x1, x2 = xs[i], xs[end + 1]
            above = next((s for s in spaces if s[0] == x1 and s[2] == x2 and s[3] == ys[j]), None)
            if above:
                above[3] = ys[j + 1]
            else:
                spaces.append([x1, ys[j], x2, ys[j + 1]])
            i = end + 1

    return [(x1, y1, x2, y2) for x1, y1, x2, y2 in spaces if min(x2 - x1, y2 - y1) >= smallest][:20]


def _limit(value: float) -> float:
    return min(max(value, -500), 500)


def _north(arrow: ReadLine | None) -> float | None:
    """The compass direction of the top of the plan, from the arrow that points to north."""
    if arrow is None or _length(arrow) == 0:
        return None
    # Clockwise from the top of the page. y goes down.
    points_to = math.degrees(math.atan2(arrow.x2 - arrow.x1, arrow.y1 - arrow.y2))
    return round(-points_to, 1) % 360


def _valid(room: Room) -> bool:
    shape = Polygon(room.corners)
    return shape.is_valid and shape.area >= 0.3


def _closed(corners: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """An outline that goes back over itself gets a small spike. Without it, the walls close."""
    if len(corners) < 3 or (shape := Polygon(corners)).is_valid:
        return corners
    parts = shape.buffer(0)
    largest = max(getattr(parts, "geoms", [parts]), key=lambda part: part.area)
    if largest.is_empty:
        return corners
    fixed = [(round(x, 3), round(y, 3)) for x, y in list(largest.exterior.coords)[:-1]]
    return fixed if len(fixed) <= 40 else corners


def as_floor(home: Home) -> Home:
    """A floor with many units: the user looks at the whole and does not correct each small room."""
    rooms = [room.model_copy(update={"note": None}) for room in home.rooms if _valid(room)]
    openings = [opening.model_copy(update={"note": None}) for opening in home.openings]
    return home.model_copy(update={"rooms": rooms or home.rooms, "openings": openings})


def _sides(room: Room) -> list[tuple[tuple[float, float], tuple[float, float]]]:
    return list(zip(room.corners, room.corners[1:] + room.corners[:1], strict=True))


def attach_openings(home: Home, vertical: dict[str, bool] | None = None) -> Home:
    """Put each door and window on the nearest wall that is long enough for it.

    vertical: the direction of the openings that we know. Without it, a window near a corner can
    go to the wall around the corner.
    """
    sides = [LineString(side) for room in home.rooms for side in _sides(room) if side[0] != side[1]]
    if not sides:
        return home
    openings = []
    for opening in home.openings:
        centre = Point(opening.x, opening.y)
        same = [
            side for side in sides
            if opening.id in (vertical or {}) and centre.distance(side) < 0.5
            and (abs(side.coords[0][0] - side.coords[1][0]) < 2e-3) == vertical[opening.id]
        ]  # fmt: skip
        # A wide balcony door can be some centimetres longer than its wall. It must not go to a different wall.
        near = same or sides
        long_enough = [side for side in near if side.length >= 0.8 * opening.width] or [max(near, key=lambda s: s.length)]
        wall = min(long_enough, key=lambda side: (round(centre.distance(side), 2), -side.length))
        width = min(opening.width, wall.length)
        # The whole opening stays inside the wall, not only its centre.
        along = min(max(wall.project(centre), width / 2), wall.length - width / 2)
        spot = wall.interpolate(along)
        openings.append(
            opening.model_copy(
                update={"x": round(spot.x, 3), "y": round(spot.y, 3), "width": round(max(width, 0.3), 3)}
            )
        )
    return home.model_copy(update={"openings": openings})


def walls_of(home: Home) -> list[Wall]:
    shapes = [Polygon(room.corners) for room in home.rooms if _valid(room)]
    if not shapes:
        return []
    lines = unary_union([shape.exterior for shape in shapes])
    outside = unary_union(shapes).buffer(1e-4).boundary
    walls = []
    for line in getattr(lines, "geoms", [lines]):
        points = list(line.coords)
        for start, end in zip(points, points[1:], strict=False):
            middle = Point((start[0] + end[0]) / 2, (start[1] + end[1]) / 2)
            walls.append(
                Wall(
                    x1=round(start[0], 3), y1=round(start[1], 3), x2=round(end[0], 3), y2=round(end[1], 3),
                    outside=middle.distance(outside) < 2e-3,
                )  # fmt: skip
            )
    return walls


def needs_of(home: Home, scope: Scope | None = None) -> list[Need]:
    """A plan of a floor or a building rarely prints sizes, so there the sizes can stay a guess."""
    many = scope in ("floor", "building")
    needs = []

    def need(code: str, message: str, blocks: bool = False) -> None:
        needs.append(Need(code=code, message=message, blocks=blocks))

    broken = [room.name for room in home.rooms if not _valid(room)]
    if not home.rooms:
        need("closedRoom", "We found no closed room on this plan, so there is nothing to show in 3D yet. Read the plan again, or add a clearer file.", True)
    elif broken:
        need("closedRoom", f"The walls of these rooms do not close: {', '.join(broken[:5])}. Correct their size.", True)
    if not home.sizesKnown and many:
        need("sizes", "The plan shows no sizes, so all sizes are a guess. Give the length of one wall to correct them.")
    elif not home.sizesKnown:
        need("sizes", "The plan shows no sizes. Give the length of one wall.", True)
    if home.northDeg is None:
        need("north", "The plan does not show north. Set it.")
    if home.address is None or home.address.lat is None or home.address.lon is None:
        need("address", "Search the address, or select a point on the map.")
    if home.floors is None:
        # Without this number there is no building to draw.
        need("floors", "How many floors does the building have?", scope == "building")
    if scope == "building":
        return needs
    if home.unitFloor is None:
        need("unitFloor", "Which floor is this?" if many else "On which floor is this home?")
    elif home.floors is not None and home.unitFloor > home.floors:
        need("unitFloor", "The floor of the home is higher than the building. Correct one of them.", True)
    return needs


class GeometryError(ValueError):
    """The text is for the user."""


def _move(home: Home, x: Callable[[float], float], y: Callable[[float], float]) -> Home:
    def spot(px: float, py: float) -> tuple[float, float]:
        return round(x(px), 3), round(y(py), 3)

    rooms = [room.model_copy(update={"corners": [spot(*corner) for corner in room.corners]}) for room in home.rooms]
    openings = []
    for opening in home.openings:
        px, py = spot(opening.x, opening.y)
        openings.append(opening.model_copy(update={"x": px, "y": py}))
    walls = []
    for wall in home.wallBlocks:
        (x1, y1), (x2, y2) = spot(wall.x1, wall.y1), spot(wall.x2, wall.y2)
        if min(x2 - x1, y2 - y1) > 0:
            walls.append(WallBlock(x1=x1, y1=y1, x2=x2, y2=y2))
    furniture = []
    for piece in home.furniture:
        px, py = spot(piece.x, piece.y)
        furniture.append(piece.model_copy(update={"x": px, "y": py}))
    return home.model_copy(update={"rooms": rooms, "openings": openings, "wallBlocks": walls, "furniture": furniture})


def _find_room(home: Home, room_id: str) -> Room:
    room = next((room for room in home.rooms if room.id == room_id), None)
    if room is None:
        raise GeometryError("This room does not exist.")
    return room


def resize_room(home: Home, room_id: str, width: float | None, depth: float | None) -> Home:
    """Give one room a new size. Its right and bottom walls move, and everything behind them moves too."""
    # A plan that was saved before can still have a tail. It would count in the old size.
    rooms = [r.model_copy(update={"corners": _without_tails(r.corners)}) for r in home.rooms]
    home = home.model_copy(update={"rooms": rooms})
    room = _find_room(home, room_id)
    x1, y1, x2, y2 = _box(room.corners)

    def shift(start: float, end: float, size: float | None) -> Callable[[float], float]:
        if size is None:
            return lambda value: value
        new_end = start + size

        def moved(value: float) -> float:
            if value >= end - EPS:
                return value + new_end - end
            return min(value, new_end)

        return moved

    resized = _move(home, shift(x1, x2, width), shift(y1, y2, depth))
    for before, after in zip(home.rooms, resized.rooms, strict=True):
        a, b, c, d = _box(after.corners)
        if _valid(before) and (min(c - a, d - b) < MIN_SIDE or not _valid(after)):
            raise GeometryError(f'With this size there is no space for "{before.name}".')
    rooms = [r.model_copy(update={"note": None}) if r.id == room_id else r for r in resized.rooms]
    return attach_openings(resized.model_copy(update={"rooms": rooms}))


def set_known_size(home: Home, room_id: str, side: int, length: float) -> Home:
    """The user knows the length of one wall. Calculate all other sizes from it."""
    sides = _sides(_find_room(home, room_id))
    if side >= len(sides):
        raise GeometryError("This wall does not exist.")
    drawn = math.dist(*sides[side])
    if drawn < EPS:
        raise GeometryError("This wall has no length. Select a different wall.")
    factor = length / drawn
    x1, y1, x2, y2 = _box([corner for room in home.rooms for corner in room.corners])
    if max(x2 - x1, y2 - y1) * factor > 300:
        raise GeometryError("With this length the home is larger than 300 m. Check the length and the unit.")
    scaled = _move(home, lambda v: v * factor, lambda v: v * factor)
    openings = [
        opening.model_copy(update={"width": round(min(max(opening.width * factor, 0.3), 12), 3)})
        for opening in scaled.openings
    ]
    furniture = [
        piece.model_copy(
            update={
                "width": round(min(max(piece.width * factor, 0.1), 20), 3),
                "depth": round(min(max(piece.depth * factor, 0.1), 20), 3),
            }
        )
        for piece in scaled.furniture
    ]
    return attach_openings(
        scaled.model_copy(update={"openings": openings, "furniture": furniture, "sizesKnown": True})
    )
