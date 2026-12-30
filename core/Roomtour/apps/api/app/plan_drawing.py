"""The reader without AI for every kind of plan. It selects the best way to read a drawing.

A plan that prints the size of each room goes to `plan_rules.py`. Every other plan is read from its
walls with `plan_regions.py`, and this file adds the names and the scale: from a printed size, an
area, a list of areas, the numbers on the dimension lines, or a text such as "1 : 100".
"""

import math
import re
from collections.abc import Callable
from dataclasses import dataclass
from functools import cache

import cv2
import numpy as np
from PIL import Image

from app import plan_page, plan_regions, plan_rules, plan_sketch
from app.home_format import RoomType
from app.plan_doors import SURE, find_swings, with_swings
from app.plan_geometry import build_home
from app.plan_glass import with_glass
from app.plan_reading import Found, FoundPlan, ReadDimension, ReadLine, ReadOpening, ReadPiece, ReadPoint, ReadRoom, TracedReading
from app.plan_regions import Layout, Region, best_of, largest_box, read_layouts, widest
from app.plan_rules import ROOM_TYPES, Word, lines_of, size_in, type_of
from app.plan_sides import with_known_sides
from app.plan_trace import Piece, trace_furniture, trace_home

VERSION = f"{plan_rules.VERSION}.2"
MIN_SCORE = 0.8  # of a layout, to show it as a plan
MAX_ROOMS = 100
SIZED = 0.54  # of the rooms have a printed size
LARGEST = 120  # square metres of a room of a home
MANY = 60  # printed sizes: more is an office floor or a mall, and there the walls tell more

_NUMBER = r"(\d{1,3}(?:[ ,]\d{3})+(?![\d.,])|\d{1,6}(?:[.,]\d{1,3})?)"
_AREA = re.compile(rf"{_NUMBER}\s*(m²|[mn]2\b|㎡|sq\.? ?m(?:t|tr|ts|trs)?\b|sqm|s\.?m\.?\b|sq\.? ?f(?:ee)?t|sqft|[rnu]?sf\b|ft²|ft2|帖|畳|qm\b)", re.I)
_METRES = {"帖": 1.62, "畳": 1.62}
_ALONE = re.compile(r"^[^\d\w]*(\d{1,2}[.,]\d{1,3}|\d{1,2}[.,]?\d{3}|\d{3})\s*(m|mm|cm)?$", re.I)
_RATIO = re.compile(r"\b1\s*[:/]\s*(20|25|50|75|100|125|150|200|250|500)\b")
_LISTED = re.compile(r"^\(?(\d{1,2})\)?\s*[.):\-–]?\s+(\D.*)$")
# Rooms of an office, a shop or a factory. They have no own type, so they keep only their name.
_WORK = re.compile(
    r"office|shop|retail|showroom|suite|unit\b|warehouse|storage|production|workshop|factory|loading|dock|conference|"
    r"meeting|board ?room|reception|copy|break|server|it room|lab\b|mezzanine|lift|elevator|plant|ahu|elect|kiosk|"
    r"anchor|caf[eé]|gym|studio|study|rumpus|media|theat|games|office|b[üu]ro|arbeit|bureau|oficina|local|tienda|escrit[oó]rio|"
    r"loja|lager|magasin|kantoor|open plan|work ?area|sunroom|mud",
    re.I,
)

_ROAD = re.compile(r"\b(road|street|avenue|boulevard|highway|drive|parking stalls?|trailer)\b", re.I)


@dataclass
class Line:
    text: str
    x: float
    y: float
    height: float
    turn: int
    x1: float
    x2: float


def _lines(words: list[Word]) -> list[Line]:
    found = []
    for turn in (0, 1, -1):
        some = [word for word in words if word.turn == turn]
        for line in lines_of([plan_rules._turn(word, turn) for word in some] if turn else some):
            x, y = line.x, line.y
            if turn:
                x, y, _, _ = plan_rules.turned((x, y, x, y), -turn)
            found.append(Line(line.text.translate(plan_rules._QUOTES), x, y, line.height, turn, line.x1, line.x2))
    return found


def _known(text: str) -> bool:
    return any(re.search(pattern, text, re.I) for pattern, _ in ROOM_TYPES)


def area_in(text: str) -> float | None:
    """A printed area in square metres."""
    match = _AREA.search(text)
    if not match:
        return None
    number, unit = match[1], match[2].lower()
    number = number.replace(" ", "")
    number = number.replace(",", "") if re.fullmatch(r"\d{1,3}(,\d{3})+", number) else number.replace(",", ".")
    factor = _METRES.get(unit) or (0.0929 if "f" in unit else 1)
    value = float(number) * factor
    return value if 0.5 <= value <= 100_000 else None


def _alone(text: str) -> float | None:
    """The metres of a number on a dimension line."""
    match = _ALONE.match(text.strip())
    if not match:
        if feet := re.fullmatch(plan_rules._FEET, text.strip()):
            value = plan_rules._feet(feet[0])
            return value * plan_rules.FOOT if value and value > 2 else None
        return None
    digits, unit = match[1], (match[2] or "").lower()
    if re.fullmatch(r"\d{1,2}[.,]\d{3}", digits) and unit != "m" or re.fullmatch(r"\d{4,5}", digits):
        value = float(re.sub(r"\D", "", digits)) / 1000
    elif re.fullmatch(r"\d{3}", digits):
        value = float(digits) / (1000 if unit == "mm" else 100)
    else:
        value = float(digits.replace(",", "."))
    return value if 0.8 <= value <= 60 else None


# --- The names ---


def _numbers(lines: list[Line], regions: list[Region]) -> dict[str, str]:
    """The list beside a plan: "3. Bedroom". The plan itself then shows only the number."""
    found: dict[str, str] = {}
    outside = [line for line in lines if not any(region.holds(line.x, line.y) for region in regions)]
    for line in outside:
        if (match := _LISTED.match(line.text)) and (_known(match[2]) or _WORK.search(match[2])):
            found.setdefault(match[1], match[2].strip())
        elif re.fullmatch(r"\d{1,2}[.)]?", line.text):
            near = [
                other for other in outside
                if other.turn == line.turn == 0 and abs(other.y - line.y) < 0.8 * max(line.height, other.height)
                and 0 < other.x1 - line.x2 < 4 * max(line.height, other.height)
                and (_known(other.text) or _WORK.search(other.text))
            ]  # fmt: skip
            if near:
                found.setdefault(line.text.strip(".)"), min(near, key=lambda other: other.x1).text)
    return found


def _name(region: Region, lines: list[Line], listed: dict[str, str]) -> None:
    inside = sorted((line for line in lines if region.holds(line.x, line.y)), key=lambda line: (line.y, line.x))
    for line in inside:
        if region.size is None and (size := size_in(line.text, "'" in line.text)):
            region.size = size[0], size[1], size[2], size[3]
        elif region.square is None:
            region.square = area_in(line.text)
    names: list[Line] = []
    for line in inside:
        text = re.split(r"\d+(?:[.,]\d+)?\s*(?:['\"x×]|m\b|m²|m2|mm|cm|sq)", line.text, maxsplit=1, flags=re.I)[0].strip(" :-,.(")
        if len(text) >= 2 and len(text) <= 60 and (_known(text) or _WORK.search(text)):
            names.append(Line(text, line.x, line.y, line.height, line.turn, line.x1, line.x2))
    # The two lines of one name: MASTER above BEDROOM.
    texts: list[tuple[str, Line]] = []
    for line in names:
        if texts and 0 < line.y - texts[-1][1].y < 1.8 * line.height and abs(line.x - texts[-1][1].x) < 2.5 * line.height:
            texts[-1] = f"{texts[-1][0]} {line.text}", line
        elif line.text.lower() not in (text.lower() for text, _ in texts):
            texts.append((line.text, line))
    if not texts:
        texts = [(listed[line.text.strip(" .()")], line) for line in inside if line.text.strip(" .()") in listed]
    if texts:
        # An open space can hold a living room, a dining place and a kitchen.
        order = [kind for _, kind in ROOM_TYPES]
        main = [text for text, _ in texts if type_of(text) not in ("store", "other")] or [text for text, _ in texts]
        region.name = " / ".join(dict.fromkeys(main[:4]))[:80]
        kinds = [type_of(text) for text in main]
        first = {"living": 0, "mainBedroom": 1, "bedroom": 2, "kitchen": 3, "dining": 4}
        region.type = min(kinds, key=lambda kind: (first.get(kind, 5), order.index(kind) if kind in order else 99))
        if _WORK.search(region.name) and region.type == "bedroom" and re.search(r"su[ií]te|unit", region.name, re.I):
            region.type = "other"


def _listed_sizes(layout: Layout, lines: list[Line]) -> None:
    """The list of rooms beside a plan: "Kitchen  3074 x 3070 mm"."""
    x1, y1, x2, y2 = layout.box
    outside = [line for line in lines if not (x1 < line.x < x2 and y1 < line.y < y2)]
    sizes = [(line, size) for line in outside if (size := size_in(line.text, "'" in line.text))]
    for region in layout.regions:
        if not sizes or not region.name or region.size:
            continue
        first = region.name.split("/")[0].strip().lower()
        for line in outside:
            if not line.text.lower().startswith(first):
                continue
            row = [
                (max(other.x1 - line.x1, 0), size) for other, size in sizes
                if other is line or other.x1 > line.x1 and abs(other.y - line.y) < 0.6 * line.height
            ]  # fmt: skip
            if row:
                size = min(row, key=lambda one: one[0])[1]
                region.size = size[0], size[1], size[2], size[3]
                break


# --- The scale ---


def _scale(layout: Layout, lines: list[Line], factor: float, per_point: float | None, work: bool) -> tuple[float, bool]:
    """Pixels of one metre, and if a text on the plan says it. `per_point`: working pixels of one PDF point."""
    regions, votes = layout.regions, []
    for region in regions:
        x1, y1, x2, y2 = region.box
        wide, deep = x2 - x1, y2 - y1
        if region.size:
            a, b = region.size[2], region.size[3]
            for first, second in ((a, b), (b, a)):
                one, two = wide / first, deep / second
                if abs(math.log(one / two)) < 0.2:
                    votes.append((math.sqrt(one * two), 2.0))
                    break
            else:
                votes += [(value, 0.4) for value in (wide / a, deep / b, wide / b, deep / a)]
        if region.square:
            votes.append((math.sqrt(region.area / region.square), 1.5))
    x1, y1, x2, y2 = layout.box
    room = 0.12 * max(x2 - x1, y2 - y1)
    for line in lines:
        if not (x1 - room < line.x < x2 + room and y1 - room < line.y < y2 + room):
            continue
        metres = _alone(line.text)
        if metres is None:
            continue
        # A number on a dimension line is the size of a room, or of the full plan.
        spans = {x2 - x1} if line.turn == 0 else {y2 - y1}
        for region in regions:
            a, b, c, d = region.box
            if line.turn == 0 and a < line.x < c:
                spans.add(c - a)
            elif line.turn and b < line.y < d:
                spans.add(d - b)
        votes += [(span / metres, 0.8 / len(spans) ** 0.5) for span in spans]
    # The list of areas beside the plan: "Schlafen 14,59 m²".
    outside = [line for line in lines if not (x1 < line.x < x2 and y1 < line.y < y2)]
    for region in regions:
        if not region.name or region.square:
            continue
        for line in outside:
            if line.text.split(" ")[0].lower().strip(":") != region.name.split(" ")[0].lower():
                continue
            square = area_in(line.text)
            if square is None:
                row = [
                    (other.x1, value) for other in outside
                    if other is not line and other.x1 > line.x1 and abs(other.y - line.y) < 0.6 * line.height
                    and (value := area_in(other.text))
                ]  # fmt: skip
                square = min(row)[1] if row else None
            if square:
                votes.append((math.sqrt(region.area / square), 0.9))
                break
    text = " ".join(line.text for line in lines)
    if per_point and (match := _RATIO.search(text)):
        votes.append((per_point * 72 / 0.0254 / int(match[1]), 1.5))
    # The area of the full home. With and without its balconies.
    whole = sum(region.area for region in regions)
    indoors = sum(region.area for region in regions if region.type != "balcony")
    for line in outside:
        if (square := area_in(line.text)) and square > 15:
            votes += [(math.sqrt(area * 1.06 / square), 0.9) for area in {whole, indoors}]
    if work:
        # "Suite 400, 28,061 RSF" is the area of the full floor.
        large = [
            (max(x1 - line.x, line.x - x2, 0) + max(y1 - line.y, line.y - y2, 0), square)
            for line in lines if (square := area_in(line.text)) and square > 200
        ]  # fmt: skip
        if large:
            votes.append((math.sqrt(whole * 1.1 / min(large)[1]), 1.5))
    guess = layout.scale
    if not votes:
        return guess, False
    values, weights = np.array(votes).T

    def support(scale: float) -> float:
        near = float((weights * np.exp(-((np.log(values / scale) / 0.05) ** 2))).sum())
        # Doors are 0.6 to 1.2 m wide, so the scale is never far from the first one.
        return near * math.exp(-((math.log(scale / guess) / (1.1 if work else 0.55)) ** 2))

    # Rooms that have both their printed sides, or their area, tell more than any door.
    areas = [math.sqrt(region.area / region.square) for region in regions if region.square]
    for exact in (values[weights == 2.0], np.array(areas)):
        if len(exact) < 2:
            continue
        middle = float(np.median(exact))
        near = np.abs(np.log(exact / middle))
        if (near < 0.08).mean() > 0.5 if len(exact) > 2 else near.max() < 0.03:
            return middle, True
    best = max(values, key=support)
    if support(best) < 0.6 or not 0.4 < best / guess < 2.5 and not work:
        return guess, False
    near = np.abs(np.log(values / best)) < 0.08
    return float(np.average(values[near], weights=weights[near])), True


# --- Turned plans ---


def _straighten(image: Image.Image, words: list[Word], angle: float) -> tuple[Image.Image, list[Word]]:
    """Turn the picture so that its walls go across and down."""
    edge = np.asarray(image.convert("RGB"))
    paper = tuple(int(v) for v in np.median(np.concatenate([edge[0], edge[-1], edge[:, 0], edge[:, -1]]), axis=0))
    turned = image.convert("RGB").rotate(angle, Image.Resampling.BICUBIC, expand=True, fillcolor=paper)
    rad = math.radians(angle)
    cos, sin = math.cos(rad), math.sin(rad)

    def spot(x: float, y: float) -> tuple[float, float]:
        x, y = x - image.width / 2, y - image.height / 2
        return x * cos + y * sin + turned.width / 2, -x * sin + y * cos + turned.height / 2

    moved = []
    for word in words:
        x, y = spot(word.x, word.y)
        half, high = (word.x2 - word.x1) / 2, word.height / 2
        moved.append(word.model_copy(update={"x1": x - half, "x2": x + half, "y1": y - high, "y2": y + high}))
    return turned, moved


# --- The two questions of the workflow ---


def _small(image: Image.Image, words: list[Word], side: int = plan_regions.SIDE) -> tuple[Image.Image, list[Word], float]:
    factor = min(side / max(image.size), 1.5)
    small = image.resize((max(round(image.width * factor), 1), max(round(image.height * factor), 1)), Image.Resampling.BICUBIC)
    moved = []
    for word in words:
        x1, y1, x2, y2 = (value * factor for value in (word.x1, word.y1, word.x2, word.y2))
        # The text reader gives no direction, but a high and narrow text reads up.
        turn = word.turn or int(len(word.text) > 2 and y2 - y1 > 1.6 * (x2 - x1))
        moved.append(Word(text=word.text, x1=x1, y1=y1, x2=x2, y2=y2, turn=turn))
    return small, moved, factor


def _boxes(words: list[Word]) -> list[tuple[float, float, float, float]]:
    # A text left of the picture or above it has negative places. They would count from the other end.
    return [
        (max(word.x1, 0), max(word.y1, 0), word.x2, word.y2)
        for word in words if word.text.strip() and word.x2 > 0 and word.y2 > 0
    ]  # fmt: skip


def is_work(lines: list[Line]) -> bool:
    """True for an office floor, a mall or a factory: its rooms are offices or shops, and almost none is of a home."""
    homes = sum(type_of(line.text) in ("bedroom", "mainBedroom", "living", "kitchen", "dining", "balcony") for line in lines)
    works = sum(bool(_WORK.search(line.text)) and len(line.text) < 40 for line in lines)
    return works > 2 * homes


def may_hold_plan(image: Image.Image, words: list[Word]) -> bool:
    """A quick look, about 0.1 seconds: room names, or a drawing that is no photo. The search of a page takes seconds."""
    if sum(len(line.text) < 40 and _known(line.text) for line in _lines(words)) >= 2:
        return True
    small, moved, _ = _small(image, words, plan_regions.FIND_SIDE)
    return any(
        max(box[2] - box[0], box[3] - box[1]) > 0.15 * max(small.size) and not _is_photo(small.crop(box))
        for box in plan_page.drawings(small, _boxes(moved))
    )


def find_on_page(image: Image.Image, words: list[Word], number: int) -> Found:
    """The plans on one page: from the printed sizes, or from the walls."""
    plans: list[FoundPlan] = []
    if prints_sizes(words):
        plans = plan_rules.find_plans(image, words, number).plans
    else:
        plans = find_plans(image, words)
        if not plans and plan_rules.MIN_ROOMS <= len(plan_rules.labels_of(words)) <= MANY:
            plans = plan_rules.find_plans(image, words, number).plans
    plans = _by_drawing(image, words, plans)
    # A small key plan beside the real one is not a home to read.
    largest = max((_area(p) for p in plans), default=0)
    plans = [p for p in plans if _area(p) > 0.12 * largest]
    plan_rules.name_plans(plans, lines_of(words), image.height, number, None)
    return Found(is_floor_plan=bool(plans), what_it_shows="", plans=plans)


def find_sketch(image: Image.Image, words: list[Word], number: int) -> Found:
    """A plan that somebody drew with a pen. Only for a photo in which `find_on_page` finds nothing."""
    words = plan_sketch.written(words)
    clean = plan_sketch.redrawn(image, words)
    found = find_on_page(clean, words, number) if clean else Found(is_floor_plan=False, what_it_shows="", plans=[])
    # Any photo has some strokes. Only the names of rooms show that they are the walls of a home.
    found.plans = [
        plan for plan in found.plans
        if sum(_known(line.text) and plan.left < line.x < plan.right and plan.top < line.y < plan.bottom for line in _lines(words)) >= 2
    ]  # fmt: skip
    found.is_floor_plan = bool(found.plans)
    return found


def read_photo(image: Image.Image, words: list[Word]) -> TracedReading:
    """A plan in a picture: a printed one, or one that somebody drew with a pen."""
    inside = [word for word in words if 0 <= word.x < image.width and 0 <= word.y < image.height]
    if find_on_page(image, inside, 1).plans or not find_sketch(image, inside, 1).plans:
        return read_plan(image, words)
    words = plan_sketch.written(words)
    clean = plan_sketch.redrawn(image, plan_sketch.written(inside))
    assert clean
    reading = read_walls(clean, words)
    # Nobody draws to scale by hand, so the written sizes are right and the lengths of the lines are not.
    plan_rules.with_printed_sizes(reading, plan_sketch.written(inside))
    _to_written_sizes(reading)
    near = 0.03 * max(clean.size)
    seen: list[ReadOpening] = []
    for one in reading.openings:
        middle = (one.x1 + one.x2) / 2, (one.y1 + one.y2) / 2
        if not any(math.dist(middle, ((o.x1 + o.x2) / 2, (o.y1 + o.y2) / 2)) < near for o in seen):
            seen.append(one)
    reading.openings = seen
    nameless = [room for room in reading.rooms if room.unsure]
    if nameless and not any(room.type == "living" for room in reading.rooms):
        # People write no name in the large space that all doors open to.
        largest = max(nameless, key=lambda room: plan_rules.area_of(room))
        if plan_rules.area_of(largest) > 0.25 * sum(plan_rules.area_of(room) for room in reading.rooms):
            largest.name, largest.type = "Living room", "living"
    return reading


def _to_written_sizes(reading: TracedReading) -> None:
    """Move the walls of a sketch until each room has its written size. What has no size keeps its share."""
    sized = []
    for room in reading.rooms:
        if room.width_text and room.depth_text and (size := size_in(f"{room.width_text} x {room.depth_text}", "'" in room.width_text)):
            xs, ys = [corner.x for corner in room.corners], [corner.y for corner in room.corners]
            sized.append(((min(xs), max(xs), size[2]), (min(ys), max(ys), size[3])))
    if len(sized) < 2:
        return
    scale = float(np.median([(end - start) / metres for room in sized for start, end, metres in room]))
    lines: list[ReadLine] = [*reading.openings, *reading.dimensions, *reading.walls]
    points = [corner for room in reading.rooms for corner in room.corners]
    for axis, side in enumerate("xy"):
        places: list[float] = []
        for value in sorted(getattr(point, side) for point in points):
            if not places or value - places[-1] > 0.15 * scale:
                places.append(value)
        old = np.array(places)
        rows, wanted = [np.eye(len(old))[0]], [old[0]]

        def ask(first: int, last: int, length: float, weight: float) -> None:
            row = np.zeros(len(old))
            row[last], row[first] = weight, -weight
            rows.append(row)
            wanted.append(weight * length)

        for n in range(len(old) - 1):
            ask(n, n + 1, old[n + 1] - old[n], 0.1)
        for room in sized:
            start, end, metres = room[axis]
            first, last = (int(np.abs(old - value).argmin()) for value in (start, end))
            if first < last:
                ask(first, last, metres * scale, 1)
        new = np.linalg.lstsq(np.array(rows), np.array(wanted), rcond=None)[0]
        if len(old) < 2 or (np.diff(new) < 0.25 * np.diff(old)).any():
            continue  # The sizes do not fit together, so the drawing tells more.

        def moved(value: float) -> float:
            if value <= old[0]:
                return value + new[0] - old[0]
            return value + new[-1] - old[-1] if value >= old[-1] else float(np.interp(value, old, new))

        for point in points:
            setattr(point, side, moved(getattr(point, side)))
        for line in lines:
            for end in (f"{side}1", f"{side}2"):
                setattr(line, end, moved(getattr(line, end)))
        for piece in reading.furniture:
            setattr(piece, side, moved(getattr(piece, side)))
    # The scale line came from the drawing. The sizes of the rooms tell it now.
    reading.dimensions = []


def _area(plan: FoundPlan) -> int:
    return (plan.right - plan.left) * (plan.bottom - plan.top)


def find_plans(image: Image.Image, words: list[Word]) -> list[FoundPlan]:
    """The plans on one page that prints no room sizes."""
    small, moved, factor = _small(image, words, plan_regions.FIND_SIDE)
    plans = _found(small, moved, factor, image.size, 0)
    if not plans and (angle := plan_regions.turned_by(small)):
        plans = _found(*_straighten(small, moved, angle), factor, image.size, angle)
    return plans


def _by_drawing(image: Image.Image, words: list[Word], plans: list[FoundPlan]) -> list[FoundPlan]:
    """Correct the plans of a page with its drawings: one plan is never two drawings, nor a piece of an office floor."""
    small, moved, factor = _small(image, words, plan_regions.FIND_SIDE)
    boxes = [tuple(int(v / factor) for v in box) for box in plan_page.drawings(small, _boxes(moved))[:12]]
    lines = _lines(words)
    sites = [box for box in boxes if _is_site(lines, box)]
    kept = [p for p in plans if not _is_site(lines, _box(p))]
    news: list[FoundPlan] = []

    @cache
    def plan_in(box: plan_page.Box) -> bool:
        return _shows_plan(image, words, box)

    def shows(box: plan_page.Box) -> bool:
        # A drawing of the same size as a plan is another floor of it.
        same = [other for other in boxes if all(abs(math.log((other[n + 2] - other[n]) / (box[n + 2] - box[n]))) < 0.05 for n in (0, 1))]
        return plan_in(box) or any(plan_in(other) for other in same)

    for box in boxes:
        if box in sites:
            continue
        mine = [p for p in kept if plan_page.inside(_box(p), box) > 0.6]
        if mine:
            texts = [line.text for line in lines if box[0] < line.x < box[2] and box[1] < line.y < box[3]]
            # Without texts, only two plans that cross each other show that they are one.
            cross = any(plan_page.inside(_box(a), _box(b)) > 0.1 for a in mine for b in mine if a is not b)
            if len(texts) < 3 and not cross or any(type_of(text) in ("bedroom", "mainBedroom", "kitchen") for text in texts):
                # One bedroom of a flat is not the flat.
                if max(plan_page.inside(box, _box(p)) for p in mine) > 0.35 or len(mine) > 1 or not shows(box):
                    continue
                kept = [p for p in kept if p not in mine]
                news.append(_whole(box, image.size))
                continue
            if not cross and any(plan_page.inside(box, _box(p)) > 0.8 for p in mine):
                continue
            # The rooms of an office or a mall are one floor.
            kept = [p for p in kept if p not in mine]
            news.append(_whole(box, image.size))
            continue
        around = [p for p in kept if plan_page.inside(box, _box(p)) > 0.6]
        others = [other for other in boxes if around and other != box and plan_page.inside(other, _box(around[0])) > 0.6]
        beside = [other for other in others if plan_page.apart(image, box, other)]
        if around and not beside:
            continue
        # A balcony or a key plan is also a drawing beside the plan. Two drawings that both show rooms and doors are two plans.
        # A drawing that is much smaller than a plan of this page is its key plan or a symbol.
        largest = max((_area(p) for p in [*news, *(p for p in kept if p not in around)]), default=0)
        # An icon and a logo are small on their page.
        icon = not around and max(box[2] - box[0], box[3] - box[1]) < 0.19 * max(image.size)
        if icon or (box[2] - box[0]) * (box[3] - box[1]) < 0.25 * largest or not shows(box):
            continue
        if not around or any(shows(other) for other in beside) and _hold_names([box, *others], shows, lines):
            news.append(_whole(box, image.size))
    # A plan over several drawings, or over the edge of one, goes away for the drawings that are plans.
    kept = [p for p in kept if not any(plan_page.inside(_box(new), _box(p)) > 0.3 for new in news)]
    largest = max((_area(p) for p in kept + news), default=0)
    return kept + [p for p in news if _area(p) > 0.3 * largest]


def _hold_names(parts: list[plan_page.Box], shows: Callable[[plan_page.Box], bool], lines: list[Line]) -> bool:
    """False when many room names lie between the drawings that are plans. Then they are pieces of one pale plan."""

    def within(line: Line, box: plan_page.Box) -> bool:
        return box[0] < line.x < box[2] and box[1] < line.y < box[3]

    around = min(b[0] for b in parts), min(b[1] for b in parts), max(b[2] for b in parts), max(b[3] for b in parts)
    names = [line for line in lines if within(line, around) and len(line.text) < 40 and _known(line.text)]
    plans = [box for box in parts if shows(box)]
    return sum(any(within(line, box) for box in plans) for line in names) >= 0.7 * len(names)


def _box(plan: FoundPlan) -> plan_page.Box:
    return plan.left, plan.top, plan.right, plan.bottom


def _whole(box: plan_page.Box, page: tuple[int, int]) -> FoundPlan:
    room = int(0.02 * max(box[2] - box[0], box[3] - box[1]))
    return FoundPlan(page=1, label="", left=max(box[0] - room, 0), top=max(box[1] - room, 0),
                     right=min(box[2] + room, page[0]), bottom=min(box[3] + room, page[1]))  # fmt: skip


def _is_site(lines: list[Line], box: plan_page.Box) -> bool:
    """A map of roads and land is no plan of a building."""
    room = 0.08 * max(box[2] - box[0], box[3] - box[1])
    return sum(
        box[0] - room < line.x < box[2] + room and box[1] - room < line.y < box[3] + room and bool(_ROAD.search(line.text))
        for line in lines
    ) >= 2  # fmt: skip


def _shows_plan(image: Image.Image, words: list[Word], box: plan_page.Box) -> bool:
    plan = _whole(box, image.size)
    inside = [word for word in words_near(words, _box(plan)) if 0 < word.x < plan.right - plan.left and 0 < word.y < plan.bottom - plan.top]
    part = image.crop(_box(plan))
    if _is_photo(part):
        return False
    # A floor with a hundred small rooms shows its doors only in a larger picture.
    for side in (1000, 1400) if is_work(_lines(words)) else (1000,):
        small, moved, _ = _small(part, inside, side)
        for layout in read_layouts(small, _boxes(moved), quick=True, names=_names(_lines(moved), small)):
            x1, y1, x2, y2 = layout.box
            size = (x2 - x1) * (y2 - y1)
            # A table gives some shapes, but no doors. The front of a house has windows that look like doors, but its
            # shapes fill only a small part of it.
            full = sum(region.area for region in layout.regions) > 0.42 * size or len(layout.regions) > 20 or layout.score > 0.45
            if size > 0.4 * small.width * small.height and _doors(layout) >= 3 and layout.score > 0.33 and full:
                return True
    return False


def _is_photo(image: Image.Image) -> bool:
    """A drawing has large plain areas and a few colours. A photo has almost none, and many."""
    light = np.asarray(image.convert("L").resize((400, max(round(400 * image.height / image.width), 1))))
    change = cv2.morphologyEx(light, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8))
    colours = np.asarray(image.convert("RGB").resize((200, 200))).reshape(-1, 3).astype(np.int32) // 16
    counts = np.sort(np.bincount(colours @ np.array([256, 16, 1])))[::-1]
    return float((change < 3).mean()) < 0.3 or counts[:5].sum() < 0.35 * counts.sum()


def _doors(layout: Layout) -> int:
    return sum(not (gap.glass or gap.weak) and 0.55 < (gap.end - gap.start) / layout.scale < 1.4 for gap, _, _ in layout.gaps)


def _found(small: Image.Image, words: list[Word], factor: float, page: tuple[int, int], angle: float) -> list[FoundPlan]:
    """The plans in the working picture, in pixels of the page. `angle`: how much we turned the picture."""
    lines = _lines(words)
    good = []
    for layout in read_layouts(small, _boxes(words), quick=True, names=_names(lines, small)):
        for region in layout.regions:
            _name(region, lines, {})
        named = sum(bool(region.name) for region in layout.regions)
        # A table and a picture frame are also closed shapes. A plan has some rooms, or a name in them.
        if layout.score < MIN_SCORE * (0.75 if named >= 2 else 1) or len(layout.regions) < (2 if named else 3):
            continue
        # A photo, a map or a table has closed shapes too, but no doors.
        doors = _doors(layout)
        glass = sum(gap.glass and not gap.weak for gap, _, _ in layout.gaps)
        if doors < 3 and not (named and (doors or glass >= 3)):
            continue
        good.append(layout)
    plans = []
    for layout in best_of(good):
        x1, y1, x2, y2 = layout.box
        room = 1.2 * layout.scale
        x1, y1, x2, y2 = x1 - room, y1 - room, x2 + room, y2 + room
        if angle:
            # The four corners, back on the page.
            rad = math.radians(angle)
            spots = [(x - small.width / 2, y - small.height / 2) for x in (x1, x2) for y in (y1, y2)]
            xs = [x * math.cos(rad) - y * math.sin(rad) + page[0] * factor / 2 for x, y in spots]
            ys = [x * math.sin(rad) + y * math.cos(rad) + page[1] * factor / 2 for x, y in spots]
            x1, y1, x2, y2 = min(xs), min(ys), max(xs), max(ys)
        plans.append(
            FoundPlan(
                page=1, label="", left=max(int(x1 / factor), 0), top=max(int(y1 / factor), 0),
                right=min(int(x2 / factor), page[0]), bottom=min(int(y2 / factor), page[1]),
            )  # fmt: skip
        )
    return plans


def read_plan(image: Image.Image, words: list[Word], points: float | None = None) -> TracedReading:
    """The best way to read this plan. `words` can lie beside the picture. `points`: pixels of one PDF point."""
    inside = [word for word in words if 0 <= word.x < image.width and 0 <= word.y < image.height]
    if not prints_sizes(inside):
        return read_walls(image, words, points)
    stretch = plan_rules.stretch_of(image, inside)
    if stretch != 1:
        # From here all pixels are of the corrected picture. Only their ratio to the printed sizes matters.
        image, words = _unstretched(image, words, stretch)
        points = None  # a printed scale such as 1:100 is not true for this picture
        inside = [word for word in words if 0 <= word.x < image.width and 0 <= word.y < image.height]
    sized = plan_rules.read_plan(image, inside)
    wrong = _looks_wrong(sized)
    if not wrong:
        return sized
    walls, fits = _from_walls(image, words, points)
    if wrong == "parts":
        return _with_halls(sized, walls) if fits else sized
    names = sum(not room.unsure for room in walls.rooms)
    return walls if walls.rooms and not _looks_wrong(walls) and names >= 0.5 * len(sized.rooms) else sized


def _unstretched(image: Image.Image, words: list[Word], stretch: float) -> tuple[Image.Image, list[Word]]:
    """The picture with one scale. It only becomes larger, so no thin line gets lost."""
    wide, high = (stretch, 1.0) if stretch > 1 else (1.0, 1 / stretch)
    moved = [
        word.model_copy(update={"x1": word.x1 * wide, "x2": word.x2 * wide, "y1": word.y1 * high, "y2": word.y2 * high})
        for word in words
    ]
    return image.resize((round(image.width * wide), round(image.height * high))), moved


def _with_halls(sized: TracedReading, walls: TracedReading) -> TracedReading:
    """The rooms with a printed size, and the halls and stairs without one that lie between them."""
    fine = 700 / max(max(point.x, point.y) for room in sized.rooms for point in room.corners)

    def drawn(corners: list[ReadPoint]) -> np.ndarray:
        area = np.zeros((900, 900), np.uint8)
        cv2.fillPoly(area, [np.array([(point.x * fine, point.y * fine) for point in corners]).round().astype(np.int32)], 1)
        return area

    taken = np.max([drawn(room.corners) for room in sized.rooms], axis=0)
    extra = []
    for room in walls.rooms:
        area = drawn(room.corners)
        if area.any() and (area & taken).sum() < 0.12 * area.sum():
            # Every other room prints its size, so a space without a name is a hall.
            extra.append(room.model_copy(update={"name": "Hall", "type": "hall"}) if room.unsure else room)
    return sized.model_copy(update={"rooms": sized.rooms + extra})


def _looks_wrong(reading: TracedReading) -> str | None:
    """"rooms": they lie over walls or over each other. "parts": two groups of rooms with nothing between them."""
    home = build_home(reading)
    rooms = [room.corners for room in home.rooms if room.name not in ("Passage", "Shaft")]
    if len(rooms) < 2:
        return "rooms"
    fine = 20  # pixels of one metre
    places = np.array([corner for corners in rooms for corner in corners])
    low = places.min(axis=0) - 1
    wide, deep = ((places.max(axis=0) - low + 1) * fine).astype(int)
    if max(wide, deep) > 6000:
        return None
    walls, inner, count = (np.zeros((deep, wide), np.uint8) for _ in range(3))
    for block in home.wallBlocks:
        a, b = ((np.array([[block.x1, block.y1], [block.x2, block.y2]]) - low) * fine).round().astype(int).tolist()
        cv2.rectangle(walls, a, b, 1, -1)
    for corners in rooms:
        one = np.zeros_like(count)
        cv2.fillPoly(one, [((np.array(corners) - low) * fine).round().astype(np.int32)], 1)
        count += one
        inner |= cv2.erode(one, np.ones((13, 13), np.uint8))
    if walls.any() and (walls & inner).sum() > 0.35 * walls.sum() or (count > 1).sum() > 0.06 * (count > 0).sum():
        return "rooms"
    near = cv2.dilate((count > 0).astype(np.uint8), np.ones((13, 13), np.uint8))
    parts = cv2.connectedComponents(near)[1]
    homes = {int(parts[int((np.mean([y for _, y in c]) - low[1]) * fine), int((np.mean([x for x, _ in c]) - low[0]) * fine)]) for c in rooms}
    sizes = [sum(int(parts[int((c[0][1] - low[1]) * fine), int((c[0][0] - low[0]) * fine)]) == part for c in rooms) for part in homes]
    return "parts" if sum(size >= 2 for size in sizes) > 1 else None


def read_walls(image: Image.Image, words: list[Word], points: float | None = None) -> TracedReading:
    return _from_walls(image, words, points)[0]


def _from_walls(image: Image.Image, words: list[Word], points: float | None) -> tuple[TracedReading, bool]:
    """Also tells if the places fit this picture. They do not when we turned it. `words` in pixels of this picture. `points`: pixels of one PDF point."""
    empty = TracedReading(unit=None, rooms=[], openings=[], dimensions=[], north_arrow=None,
                          wall_height_text=None, address=None, floors=None, unit_floor=None)  # fmt: skip
    tries: list[tuple[float, Layout, Image.Image, list[Word], float]] = []

    work = is_work([line for line in _lines(words) if 0 < line.x < image.width and 0 < line.y < image.height])

    def look(small: Image.Image, moved: list[Word], factor: float) -> None:
        for layout in read_layouts(small, _boxes(moved), names=_names(_lines(moved), small), thin=work):
            tries.append((_size(layout) / max(small.size), layout, small, moved, factor))

    usual = _small(image, words)
    look(*usual)
    first = max(tries, key=lambda one: one[0], default=None)
    # The rules see walls and doors best at one size of the picture.
    side = int(min(max(plan_regions.SIDE * plan_regions.DETAIL / first[1].scale, 600), 2200)) if first else plan_regions.SIDE
    if abs(math.log(side / plan_regions.SIDE)) > 0.15:
        look(*_small(image, words, side))
    if angle := plan_regions.turned_by(usual[0]):
        look(*_straighten(usual[0], usual[1], angle), usual[2])
    if not tries:
        return empty, False
    worth, layout, small, moved, factor = max(tries, key=lambda one: one[0])
    lines = _lines(moved)
    scale, known = _read_texts(layout, moved, small, lines, factor, points, work)
    if known and abs(math.log(scale / layout.scale)) > 0.1:
        # The first scale was wrong, so small rooms and doors can be wrong too.
        again = max(read_layouts(small, _boxes(moved), scale, names=_names(_lines(moved), small), thin=work), key=_size, default=None)
        if again and _size(again) / max(small.size) > 0.8 * worth:
            layout = again
            scale, known = _read_texts(layout, moved, small, lines, factor, points, work)
    turned = small.size != _small(image, [], max(small.size))[0].size
    return _larger(_reading(empty, layout, small, moved, scale, known, work), 1 / factor), not turned


def _split_open_spaces(layout: Layout, words: list[Word], lines: list[Line], image: Image.Image) -> None:
    """A room for each printed name, where a thin line or a piece of wall shows its place: a balcony beside a living room.

    Also adds the rooms that have a name, but no closed walls.
    """
    masks = plan_rules.wall_masks(image)
    names = plan_rules.names_alone(words, [])
    if not masks or not names or len(layout.regions) > MAX_ROOMS:
        return
    space = plan_rules.Space(layout.walls > 0, masks[-1], layout.scale)
    x1, y1, x2, y2 = layout.box
    for name in sorted(names, key=lambda one: one.name):
        if not (x1 - layout.scale < name.x < x2 + layout.scale and y1 - layout.scale < name.y < y2 + layout.scale):
            continue
        at = next((n for n, region in enumerate(layout.regions) if region.holds(name.x, name.y)), -1)
        parent = layout.regions[at] if at >= 0 else None
        if parent and not any(parent.holds(other.x, other.y) for other in names if other is not name):
            continue
        others = [plan_rules.Box(*largest_box(region.corners)) for region in layout.regions if region is not parent]
        box = plan_rules.room_around(name, others, names, space)
        if box is None or any(box.x1 < o.x < box.x2 and box.y1 < o.y < box.y2 for o in names if o is not name):
            continue
        left, top, right, bottom = int(box.x1), int(box.y1), int(box.x2), int(box.y2)
        inside = np.zeros(layout.walls.shape, bool)
        inside[top:bottom, left:right] = True
        if parent is None:
            taken = np.zeros_like(inside)
            for region in layout.regions:
                a, b, c, d = region.box
                taken[b:d, a:c] |= region.mask
            if taken[top:bottom, left:right].mean() > 0.15:
                continue
        else:
            a, b, c, d = parent.box
            own = np.zeros_like(inside)
            own[b:d, a:c] = parent.mask
            rest = own & ~inside
            count, parts, stats, _ = cv2.connectedComponentsWithStats(rest.astype(np.uint8), connectivity=4)
            if own[top:bottom, left:right].mean() < 0.7 or count < 2:
                continue
            large = 1 + int(stats[1:, cv2.CC_STAT_AREA].argmax())
            a, b, w, h, area = (int(value) for value in stats[large])
            smaller = Region(parts[b : b + h, a : a + w] == large, a, b, area)
            if area < 2 * layout.scale**2 or not any(smaller.holds(o.x, o.y) for o in names):
                continue
            smaller.corners = plan_regions.outline(smaller, layout.scale)
            if len(smaller.corners) < 4:
                continue
            layout.regions[at] = smaller
            _name(smaller, lines, {})
        room = Region(np.ones((bottom - top, right - left), bool), left, top, (bottom - top) * (right - left))
        room.corners = [(left, top), (right, top), (right, bottom), (left, bottom)]
        _name(room, lines, {})
        layout.regions.append(room)
        if parent is not None:
            _open_side(layout, at, len(layout.regions) - 1)


def _open_side(layout: Layout, parent: int, child: int) -> None:
    """The doors of the old room that are now in the new one, and the open side between both."""
    left, top, right, bottom = layout.regions[child].box
    near = 0.3 * layout.scale

    def of_child(gap: plan_regions.Gap) -> bool:
        middle = (gap.start + gap.end) / 2
        x, y = (gap.at, middle) if gap.vertical else (middle, gap.at)
        return left - near < x < right + near and top - near < y < bottom + near

    layout.gaps = [
        (gap, child if one == parent and of_child(gap) else one, child if two == parent and of_child(gap) else two)
        for gap, one, two in layout.gaps
    ]
    old, step = layout.regions[parent], max(int(near), 2)
    sides = []
    for vertical, at, out in ((True, left, -step), (True, right, step), (False, top, -step), (False, bottom, step)):
        start, end = (top, bottom) if vertical else (left, right)
        open_ = [p for p in range(start, end) if (old.holds(at + out, p) if vertical else old.holds(p, at + out))]
        if open_:
            sides.append((len(open_), plan_regions.Gap(vertical, at, open_[0], open_[-1] + 1, glass=False, weak=True)))
    if sides:
        length, gap = max(sides, key=lambda one: one[0])
        if length > 0.6 * layout.scale:
            layout.gaps.append((gap, parent, child))


def _larger(reading: TracedReading, more: float) -> TracedReading:
    """From pixels of the working picture to pixels of the picture that we got."""
    for room in reading.rooms:
        for corner in room.corners:
            corner.x, corner.y = corner.x * more, corner.y * more
    for line in (*reading.openings, *reading.dimensions, *reading.walls):
        line.x1, line.y1, line.x2, line.y2 = line.x1 * more, line.y1 * more, line.x2 * more, line.y2 * more
    for piece in reading.furniture:
        piece.x, piece.y, piece.width, piece.depth = piece.x * more, piece.y * more, piece.width * more, piece.depth * more
    reading.leaf = reading.leaf and reading.leaf * more
    return reading


def _names(lines: list[Line], image: Image.Image) -> list[tuple[float, float]]:
    """Where a room name is printed in the picture."""
    return [
        (line.x, line.y) for line in lines
        if 0 <= line.x < image.width and 0 <= line.y < image.height and len(line.text) < 40 and _known(line.text)
    ]  # fmt: skip


def _size(layout: Layout) -> float:
    x1, y1, x2, y2 = layout.box
    return layout.score * math.sqrt((x2 - x1) * (y2 - y1))


def _read_texts(
    layout: Layout, words: list[Word], image: Image.Image, lines: list[Line], factor: float, points: float | None, work: bool
) -> tuple[float, bool]:
    listed = _numbers(lines, layout.regions)
    for region in layout.regions:
        _name(region, lines, listed)
    _split_open_spaces(layout, words, lines, image)
    _listed_sizes(layout, lines)
    return _scale(layout, lines, factor, points * factor if points else None, work)


def _guess_types(layout: Layout, image: Image.Image, scale: float, texts: list[tuple[float, float, float, float]]) -> dict[int, tuple[RoomType, str]]:
    """What a room without a name is, from the furniture in it."""
    fine = 50 / scale
    size = round(image.width * fine), round(image.height * fine)
    if max(size) > 6000:
        return {}
    if len(layout.regions) > plan_rules.HOME:
        return {}  # A floor of offices or shops, and no home.
    if max(region.area for region in layout.regions) > LARGEST * scale**2:
        return {}
    walls = np.asarray(Image.fromarray(layout.walls > 0).resize(size))
    thin = 5
    light = np.asarray(image.convert("L").resize(size))
    lines = (cv2.morphologyEx(light, cv2.MORPH_BLACKHAT, np.ones((thin, thin), np.uint8)) > 32).astype(np.float32)
    for x1, y1, x2, y2 in texts:
        lines[max(int(y1 * fine) - 2, 0) : int(y2 * fine) + 2, max(int(x1 * fine) - 2, 0) : int(x2 * fine) + 2] = 0
    lines[walls] = 0
    found: dict[int, tuple[RoomType, str]] = {}
    for number, region in enumerate(layout.regions):
        if region.name:
            continue
        square = region.area / scale**2
        if square > LARGEST:
            continue
        area = tuple(value * fine for value in largest_box(region.corners))
        tries: list[tuple[RoomType, str, str]] = []
        if square < 8 and widest(region) > 1.1 * scale:
            tries.append(("toilet", "toilet", "Bathroom"))
        if 6 < square < 40:
            tries.append(("bedroom", "doubleBed", "Bedroom"))
        if square > 12:
            tries.append(("living", "sofa", "Living room"))
        for kind, sign, name in tries:
            if any(piece.kind == sign for piece in trace_furniture(lines, walls, area, kind, 50)):
                found[number] = kind, name
                break
    return found


def _reading(
    empty: TracedReading, layout: Layout, image: Image.Image, words: list[Word], scale: float, known: bool, work: bool,
) -> TracedReading:  # fmt: skip
    if len(layout.regions) > MAX_ROOMS:
        kept = sorted(range(len(layout.regions)), key=lambda n: -layout.regions[n].area)[:MAX_ROOMS]
        places = {old: new for new, old in enumerate(kept)} | {-1: -1}
        layout.gaps = [(gap, places[one], places[two]) for gap, one, two in layout.gaps if one in places and two in places]
        layout.regions = [layout.regions[n] for n in kept]
    regions = layout.regions
    texts = _boxes(words)
    guessed = {} if work else _guess_types(layout, image, scale, texts)
    rooms, units = [], []
    for number, region in enumerate(regions):
        name, kind = region.name, region.type
        if number in guessed:
            kind, name = guessed[number]
        width = depth = None
        if region.size:
            x1, y1, x2, y2 = region.box
            first, second = region.size[2] * scale, region.size[3] * scale
            texts_ = region.size[:2]
            if abs(first / (y2 - y1) - 1) + abs(second / (x2 - x1) - 1) < abs(first / (x2 - x1) - 1) + abs(second / (y2 - y1) - 1):
                first, second, texts_ = second, first, texts_[::-1]
            if abs(first / (x2 - x1) - 1) < 0.12 and abs(second / (y2 - y1) - 1) < 0.12:
                width, depth = texts_
            units.append("ft" if "'" in texts_[0] else "m")
        rooms.append(
            ReadRoom(
                name=name or f"Room {number + 1}", type=kind, corners=[ReadPoint(x=x, y=y) for x, y in region.corners],
                width_text=width, depth_text=depth, unsure=not region.name,
            )  # fmt: skip
        )
    light = np.asarray(image.convert("L"))
    swings = find_swings(light, layout.walls, scale)
    leaves = [swing.size for swing in swings if swing.score >= SURE]
    openings = with_swings(_openings(layout, rooms, scale), rooms, swings, scale)
    openings = with_glass(openings, rooms, light, scale)
    openings = with_known_sides(openings, rooms, scale)
    # Desks and shelves are no furniture of a home, and looking for them takes minutes.
    home = len(regions) <= plan_rules.HOME and not work
    areas = [
        (largest_box(region.corners), room.type if home and region.area < LARGEST * scale**2 else None)
        for region, room in zip(regions, rooms, strict=True)
    ]  # fmt: skip
    blocks, pieces = trace_home(image, layout.walls, 1, scale, areas, texts)
    pieces = [piece for piece in pieces if piece.kind != "tvUnit" or not plan_rules._at_an_opening(piece, openings, scale)]
    x1, _, x2, _ = layout.box
    feet = any("'" in word.text or re.search(r"sq\.? ?f|\bsf\b", word.text, re.I) for word in words)
    return empty.model_copy(
        update={
            "unit": max(set(units), key=units.count) if units else "ft" if feet else "m",
            "rooms": rooms, "openings": openings,
            # The scale as one measured line, because no single text gives it.
            "dimensions": [ReadDimension(x1=x1, y1=0, x2=x2, y2=0, text=f"{(x2 - x1) / scale:.3f} m")] if known else [],
            "walls": [ReadLine(x1=b.x1, y1=b.y1, x2=b.x2, y2=b.y2) for b in blocks],
            "furniture": [_piece(piece) for piece in pieces],
            "leaf": float(np.median(leaves)) if len(leaves) >= 3 else None,
        }  # fmt: skip
    )


def _piece(p: Piece) -> ReadPiece:
    return ReadPiece(kind=p.kind, x=p.x, y=p.y, width=p.width, depth=p.depth, turn=p.turn)


def _openings(layout: Layout, rooms: list[ReadRoom], scale: float) -> list[ReadOpening]:
    openings: list[ReadOpening] = []
    entrances: list[tuple[int, int]] = []
    for gap, one, two in layout.gaps:
        size = (gap.end - gap.start) / scale
        ends = (
            dict(x1=gap.at, y1=gap.start, x2=gap.at, y2=gap.end) if gap.vertical
            else dict(x1=gap.start, y1=gap.at, x2=gap.end, y2=gap.at)
        )  # fmt: skip
        kinds = {rooms[n].type for n in (one, two) if n >= 0}
        outside = -1 in (one, two)
        if outside:
            if "balcony" in kinds:
                continue  # A railing. The screen leaves the outer sides of a balcony open.
            kind = "window" if gap.glass or size > 1.3 else "door"
        elif "balcony" in kinds:
            kind = "door"
        elif gap.weak or size > 1.6:
            kind = "passage"
        else:
            kind = "window" if gap.glass and size > 1.3 else "door"
        if kind == "door" and outside:
            named = rooms[max(one, two)]
            entrances.append((0 if named.type == "hall" else 1 if named.type in ("living", "other") else 2, len(openings)))
        unsure = kind == "door" and "balcony" not in kinds and not 0.6 <= size <= 1.35
        openings.append(ReadOpening(kind=kind, **ends, main_entrance=False, unsure=unsure))
    if entrances:
        _, main = min(entrances)
        openings[main] = openings[main].model_copy(update={"main_entrance": True, "unsure": False})
    return openings


def prints_sizes(words: list[Word]) -> bool:
    """True when most rooms of this plan have their size printed in them. Then the sizes tell more than the walls."""
    labels = plan_rules.labels_of(words)
    if not plan_rules.MIN_ROOMS <= len(labels) <= MANY:
        return False
    # A list of rooms beside the plan has its sizes close below each other.
    if is_work(_lines(words)):
        return False  # Only some rooms of such a floor print a size, and the walls show all of them.
    rows = [
        any(one is not two and abs(one.x - two.x) < 6 * one.height and 0.8 < abs(one.y - two.y) / one.height < 2.6 for two in labels)
        for one in labels
    ]  # fmt: skip
    if sum(rows) >= 0.5 * len(labels):
        return False
    lines = _lines(words)
    names = set(plan_rules.room_names([line.text for line in lines]))
    alone = sum(
        line.text in names and not size_in(line.text, False) and len(line.text) < 40
        and not any(abs(line.x - label.x) < 5 * label.height and abs(line.y - label.y) < 4 * label.height for label in labels)
        for line in lines
    )  # fmt: skip
    return len(labels) >= SIZED * (len(labels) + alone)


def words_near(words: list[Word], box: tuple[int, int, int, int]) -> list[Word]:
    """The texts on a plan, and beside it: its list of rooms or areas. In pixels of the cut picture."""
    left, top, right, bottom = box
    room = 0.6 * max(right - left, bottom - top)
    return [
        word.model_copy(update={"x1": word.x1 - left, "x2": word.x2 - left, "y1": word.y1 - top, "y2": word.y2 - top})
        for word in words
        if left - room < word.x < right + room and top - room < word.y < bottom + room
    ]


def useful(words: list[Word]) -> list[Line]:
    """The texts that tell a name or a size. Many files have their texts only as drawn shapes."""
    return [
        line for line in _lines(words)
        if len(line.text) < 60 and (_known(line.text) or _WORK.search(line.text) or area_in(line.text) or size_in(line.text, False))
    ]  # fmt: skip
