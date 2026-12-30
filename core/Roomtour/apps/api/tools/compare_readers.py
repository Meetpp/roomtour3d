"""Compare our engine and each ready AI on pictures of real plans: find the plan, read it, make the home.

uv run python tools/compare_readers.py <folder with pictures> <truth.json> <output folder> [--readers engine groq] [--plans a b]
    [--sizes sizes.json]

truth.json, with places from 0 to 1 of the picture:
{"<file without its end>": {"plans": 1, "rooms": [["Living", 0.4, 0.3]], "doors": [[0.1, 0.2]], "windows": [[0.5, 0]]}}

A room is right when the printed name lies in a room with that name. A door or a window is right when
one lies at its place. "extra" is what a reader found and the plan does not have.

The line "strict" below each plan is harder. See strict_score. The sizes come from a person who read
them on the plan: {"<file>": [[3.0, 4.2], null]}, in metres, one for each room of truth.json.
The home takes the sizes that the reader read, so a size from the reader itself would prove nothing.
In the drawings, a circle is missed and a cross is extra, both by the strict score.
Each AI uses the key and the model of the admin page. The script never prints a key.
"""

import argparse
import hashlib
import io
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import astuple, dataclass, field, fields
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from PIL import Image, ImageDraw
from shapely.geometry import LineString, Point, Polygon

from app import plan_ai, plan_drawing, plan_ocr, plan_workflow
from app.ai_client import COMPANIES, AiError, ChosenAi
from app.ai_settings import is_ready, provider_of, unlock
from app.db import SessionLocal
from app.plan_files import PlanError, kind_of, page_images, to_jpeg
from app.plan_geometry import build_home
from app.plan_reading import ReadOpening, ReadPoint

AT_ONCE = 2  # A free key allows only some questions in a minute.
NEAR = 0.035  # of the longer side: how far an opening can be from its place
SIZE_OFF = 0.1  # how far a side of a room can be from its printed size
COLOURS = {"door": "red", "window": "blue", "passage": "orange"}


@dataclass
class Shown:
    """One room of the home, as the customer sees it."""

    name: str
    corners: list[ReadPoint]  # in pixels of the page
    size: tuple[float, float]  # in metres, of the finished home
    added: bool = False  # the home added it between the rooms of the reader


@dataclass
class Strict:
    rooms: int = 0
    all_rooms: int = 0
    extra_rooms: int = 0
    unnamed: int = 0  # of the extra rooms: "Room 7", or a space that the home added
    sizes: int = 0
    all_sizes: int = 0
    doors: int = 0
    all_doors: int = 0
    extra_doors: int = 0
    doors_as_passage: int = 0  # of the missed doors
    passages: int = 0
    windows: int = 0
    all_windows: int = 0
    extra_windows: int = 0
    missed: list[tuple] = field(default_factory=list)  # name or kind, x, y from 0 to 1
    extra: list[tuple] = field(default_factory=list)  # the same

    def numbers(self) -> list[int]:
        return [value for value in astuple(self) if isinstance(value, int)]


def ready_ais() -> dict[str, ChosenAi]:
    with SessionLocal() as db:
        rows = [provider_of(db, company) for company in COMPANIES]
        return {
            row.company: ChosenAi(row.company, row.model, key, unlock(row.spare_key_locked))
            for row in rows
            if is_ready(row) and row.model and (key := unlock(row.key_locked))
        }


def read(ai: ChosenAi | None, data: bytes, page: Image.Image) -> tuple[int, list[Shown], list[ReadOpening]]:
    """The number of plans, and what their homes keep of each reading, in pixels of the page."""
    # New code of the text reader must not get the saved words of the old code.
    words_of = hashlib.sha256(page.tobytes() + Path(plan_ocr.__file__).read_bytes()).hexdigest()
    file = SimpleNamespace(id="compare", file_kind=kind_of(data), file_hash=words_of)
    if ai:
        found, sizes = plan_ai.find_plans(ai, [page], time.monotonic() + plan_workflow.AI_TIME)
        choices = plan_workflow._choices(found, sizes, 1, margin=0.02)
    else:
        words = plan_workflow._seen(file, 1, page)  # type: ignore[arg-type]
        choices = plan_workflow._choices(plan_drawing.find_on_page(page, words, 1), [page.size], 1, margin=0)
    rooms, openings = [], []
    for chosen in choices:
        left, top, right, bottom = (int(part * side) for part, side in zip(chosen.box, page.size * 2, strict=True))
        crop = page.crop((left, top, right, bottom))
        if ai:
            reading = plan_ai.read_plan(ai, crop, page, time.monotonic() + plan_workflow.AI_TIME)
        else:
            reading = plan_workflow._read_with_rules(file, chosen, crop, page)  # type: ignore[arg-type]
        home = build_home(reading)
        kept = {item.id: item for item in home.rooms}
        places: list[tuple] = []
        for number, room in enumerate(reading.rooms, start=1):
            if built := kept.pop(f"room-{number}", None):
                for corner in room.corners:
                    corner.x, corner.y = corner.x + left, corner.y + top
                rooms.append(Shown(room.name, room.corners, _sides(built.corners)))
                for axis, name in enumerate("xy"):
                    pixels, metres = [getattr(c, name) for c in room.corners], [c[axis] for c in built.corners]
                    places += [(axis, min(metres), min(pixels)), (axis, max(metres), max(pixels))]
        for built in kept.values():
            corners = [ReadPoint(x=_pixel(places, 0, x), y=_pixel(places, 1, y)) for x, y in built.corners]
            rooms.append(Shown(built.name, corners, _sides(built.corners), added=True))
        kept = {item.id for item in home.openings}
        for number, line in enumerate(reading.openings, start=1):
            if line.kind == "passage" or f"{line.kind}-{number}" in kept:
                line.x1, line.x2, line.y1, line.y2 = line.x1 + left, line.x2 + left, line.y1 + top, line.y2 + top
                openings.append(line)
    return len(choices), rooms, openings


def _sides(corners: list) -> tuple[float, float]:
    xs, ys = zip(*corners, strict=True)
    return max(xs) - min(xs), max(ys) - min(ys)


def _pixel(places: list[tuple], axis: int, metres: float) -> float:
    """Where a place of the home is on the page, from the rooms that have both."""
    known = sorted((m, p) for a, m, p in places if a == axis)
    return float(np.interp(metres, [m for m, _ in known], [p for _, p in known]))


def draw(page: Image.Image, rooms: list[Shown], openings: list[ReadOpening], missed: list[tuple], extra: list[tuple]) -> Image.Image:
    more = 1400 / max(page.size)
    picture = page.convert("RGB").resize((int(page.width * more), int(page.height * more)))
    pen = ImageDraw.Draw(picture)
    for room in rooms:
        corners = [(p.x * more, p.y * more) for p in room.corners]
        pen.line([*corners, corners[0]], fill="grey" if room.added else "green", width=4)
        middle = [sum(values) / len(corners) for values in zip(*corners, strict=True)]
        pen.text(middle, room.name, fill="purple", font_size=22, anchor="mm")
    for item in openings:
        pen.line([v * more for v in (item.x1, item.y1, item.x2, item.y2)], fill=COLOURS[item.kind], width=8)
    for kind, x, y in missed:
        x, y = x * picture.width, y * picture.height
        pen.ellipse((x - 14, y - 14, x + 14, y + 14), outline=COLOURS.get(kind, "magenta"), width=5)
    for kind, x, y in extra:
        x, y = x * picture.width, y * picture.height + (0 if kind in COLOURS else 24)
        for up in (-10, 10):
            pen.line((x - 10, y - up, x + 10, y + up), fill=COLOURS.get(kind, "magenta"), width=5)
    return picture


def clean(name: str) -> str:
    # DINNING on the plan and DINING from the reader are the same name.
    return re.sub("[^a-z0-9]", "", plan_ocr.repaired(name).lower())


def _pair(truth: list, lines: list[ReadOpening], page: tuple[int, int]) -> dict[int, int]:
    """Which line is at which true place. Each line counts once, and the nearest pairs go first."""
    shapes = [LineString([(item.x1, item.y1), (item.x2, item.y2)]) for item in lines]
    near = [(shape.distance(Point(x * page[0], y * page[1])), i, j) for i, (x, y) in enumerate(truth) for j, shape in enumerate(shapes)]
    pairs: dict[int, int] = {}
    for far, i, j in sorted(near):
        if far < NEAR * max(page) and i not in pairs and j not in pairs.values():
            pairs[i] = j
    return pairs


def _size_right(size: tuple[float, float], printed: list[float]) -> bool:
    # Some plans print the long side first, so the order does not matter.
    return any(all(abs(a - b) <= SIZE_OFF * b for a, b in zip(size, order, strict=True)) for order in (printed, printed[::-1]))


def strict_score(page: tuple[int, int], truth: dict, sizes: list | None, rooms: list[Shown], openings: list[ReadOpening]) -> Strict:
    """What the customer sees against what the plan has.

    A room is right when its name is at its place and its shape is right: the printed size within 10%,
    or, when the plan prints none, no printed name of another room inside it. Each other room that
    the home shows is extra, also one with no name. A passage is not a door.
    """
    wide, high = page
    result = Strict(all_rooms=len(truth["rooms"]), all_doors=len(truth["doors"]), all_windows=len(truth["windows"]))
    places = [Point(x * wide, y * high) for _, x, y in truth["rooms"]]
    shapes = [Polygon([(p.x, p.y) for p in room.corners]).buffer(0) for room in rooms]
    left = set(range(len(rooms)))
    for number, (printed, x, y) in enumerate(truth["rooms"]):
        size = sizes[number] if sizes else None
        result.all_sizes += size is not None
        others = places[:number] + places[number + 1 :]
        right = [
            (shapes[i].distance(places[number]), i)
            for i in left
            if clean(rooms[i].name) == clean(printed)
            and shapes[i].distance(places[number]) < NEAR * max(page) / 2
            and (_size_right(rooms[i].size, size) if size else not any(shapes[i].contains(other) for other in others))
        ]
        if right:
            left.remove(min(right)[1])
            result.rooms += 1
            result.sizes += size is not None
        else:
            result.missed.append((printed, x, y))
    result.extra_rooms = len(left)
    result.unnamed = sum(rooms[i].added or bool(re.fullmatch(r"Room \d+", rooms[i].name)) for i in left)
    result.extra += [(rooms[i].name, shapes[i].centroid.x / wide, shapes[i].centroid.y / high) for i in sorted(left) if not shapes[i].is_empty]

    lines = {kind: [item for item in openings if item.kind == kind] for kind in COLOURS}
    for kind in ("door", "window"):
        true = truth[f"{kind}s"]
        pairs = _pair(true, lines[kind], page)
        setattr(result, f"{kind}s", len(pairs))
        setattr(result, f"extra_{kind}s", len(lines[kind]) - len(pairs))
        lost = [place for i, place in enumerate(true) if i not in pairs]
        result.missed += [(kind, *place) for place in lost]
        result.extra += [
            (kind, (item.x1 + item.x2) / 2 / wide, (item.y1 + item.y2) / 2 / high) for j, item in enumerate(lines[kind]) if j not in pairs.values()
        ]
        if kind == "door":
            result.doors_as_passage = len(_pair(lost, lines["passage"], page))
    result.passages = len(lines["passage"])
    return result


def compare(name: str, ai: ChosenAi | None, file: Path, truth: dict, sizes: list | None, out: Path) -> tuple[str, list[int], Strict]:
    data = file.read_bytes()
    # The app reads its own saved picture of the page, and not the file itself.
    page = Image.open(io.BytesIO(to_jpeg(next(iter(page_images(data, kind_of(data)))))))
    page.load()
    totals = [0, len(truth["rooms"]), 0, len(truth["doors"]), 0, 0, len(truth["windows"]), 0]
    # A plan that fails has found nothing. It stays in the sum.
    nothing = strict_score(page.size, truth, sizes, [], [])
    start = time.monotonic()
    try:
        plans, rooms, openings = read(ai, data, page)
    except (AiError, PlanError) as error:
        return f"{file.stem:25} {name:8} failed: {error}", totals, nothing
    except Exception as error:
        # The text of an unknown error can hold the key.
        return f"{file.stem:25} {name:8} failed: {type(error).__name__}", totals, nothing
    seconds = time.monotonic() - start
    wide, high = page.size
    near = NEAR * max(page.size)
    missed: list[tuple] = []
    shapes = [(clean(room.name), Polygon([(p.x, p.y) for p in room.corners])) for room in rooms if not room.added]
    for printed, x, y in truth["rooms"]:
        here = [i for i, (other, shape) in enumerate(shapes) if other == clean(printed) and shape.distance(Point(x * wide, y * high)) < near / 2]
        if here:
            shapes.pop(here[0])
            totals[0] += 1
        else:
            missed.append((printed, x, y))
    for kinds, places, at in ((("door", "passage"), "doors", 2), (("window",), "windows", 5)):
        lines = [(item.kind, LineString([(item.x1, item.y1), (item.x2, item.y2)])) for item in openings if item.kind in kinds]
        used = set()
        for x, y in truth[places]:
            near_ones = sorted((line.distance(Point(x * wide, y * high)), i) for i, (_, line) in enumerate(lines) if i not in used)
            if near_ones and near_ones[0][0] < near:
                used.add(near_ones[0][1])
                totals[at] += 1
            else:
                missed.append((kinds[0], x, y))
        totals[at + 2] = sum(kind == kinds[0] for i, (kind, _) in enumerate(lines) if i not in used)
    strict = strict_score(page.size, truth, sizes, rooms, openings)
    draw(page, rooms, openings, strict.missed, strict.extra).save(out / f"{file.stem}.{name}.png")
    wrong = ", ".join(str(item[0]) for item in missed if item[0] not in COLOURS)
    got = f"plans {plans}/{truth['plans']}  {line_of(totals)}  {seconds:3.0f} s"
    return f"{file.stem:25} {name:8} {got}  {'rooms missed: ' + wrong if wrong else ''}", totals, strict


def line_of(t: list[int]) -> str:
    return f"rooms {t[0]:3}/{t[1]:<3} doors {t[2]:3}/{t[3]:<3} extra {t[4]:<2} windows {t[5]:3}/{t[6]:<3} extra {t[7]:<2}"


def strict_line(n: list[int]) -> str:
    s = Strict(*n)
    return (
        f"strict: rooms {s.rooms:3}/{s.all_rooms:<3} extra {s.extra_rooms:<3} (no name {s.unnamed})  sizes {s.sizes:3}/{s.all_sizes:<3}  "
        f"doors {s.doors:3}/{s.all_doors:<3} extra {s.extra_doors:<3} (as passage {s.doors_as_passage}, passages {s.passages})  "
        f"windows {s.windows:3}/{s.all_windows:<3} extra {s.extra_windows}"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Compare the plan readers on real plans.")
    parser.add_argument("folder", type=Path)
    parser.add_argument("truth", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--readers", nargs="*")
    parser.add_argument("--sizes", type=Path)
    parser.add_argument("--json", type=Path, help="also save the strict numbers, with each miss and each extra")
    parser.add_argument("--plans", nargs="*")
    options = parser.parse_args()
    truth = json.loads(options.truth.read_text())
    sizes = json.loads(options.sizes.read_text()) if options.sizes else {}
    saved = {}
    options.out.mkdir(parents=True, exist_ok=True)
    readers: dict[str, ChosenAi | None] = {"engine": None, **ready_ais()}
    files = [file for file in sorted(options.folder.iterdir()) if file.stem in (options.plans or truth)]
    for name in options.readers or readers:
        with ThreadPoolExecutor(AT_ONCE) as pool:
            results = list(pool.map(lambda file, name=name: compare(name, readers[name], file, truth[file.stem], sizes.get(file.stem), options.out), files))
        for file, (line, _, strict) in zip(files, results, strict=True):
            print(line)
            print(f"{file.stem:25} {name:8} {strict_line(strict.numbers())}")
            saved[f"{file.stem}/{name}"] = {item.name: getattr(strict, item.name) for item in fields(strict)}
        print(f"{'ALL':25} {name:8}            {line_of([sum(values) for values in zip(*(t for _, t, _ in results), strict=True)])}")
        print(f"{'ALL':25} {name:8} {strict_line([sum(values) for values in zip(*(s.numbers() for _, _, s in results), strict=True)])}")
    if options.json:
        options.json.write_text(json.dumps(saved, indent=1))


if __name__ == "__main__":
    main()
