"""Plans that print names or areas, but no room sizes. The pictures are drawn here, at 70 pixels a metre."""

import numpy as np
import pytest
from PIL import Image, ImageDraw

from app import plan_drawing, plan_page, plan_regions, plan_rules
from app.plan_geometry import build_home
from app.plan_rules import Word, type_of

SCALE = 70
WALL = 14


def _word(text: str, x: float, y: float) -> Word:
    half = len(text) * 4
    return Word(text=text, x1=x - half, y1=y - 7, x2=x + half, y2=y + 7)


def _plan(names: bool = True) -> tuple[Image.Image, list[Word]]:
    """8 x 6 m. A living room with the shape of an L, a bath in its corner, and a bedroom on the right."""
    image = Image.new("RGB", (800, 660), "white")
    draw = ImageDraw.Draw(image)
    left, top, right, bottom = 100, 100, 100 + 8 * SCALE, 100 + 6 * SCALE
    draw.rectangle((left, top, right, bottom), outline="black", width=WALL)
    middle = left + 5 * SCALE
    draw.rectangle((middle, top, middle + WALL, bottom), fill="black")
    draw.rectangle((left, bottom - 2 * SCALE, left + 2 * SCALE, bottom - 2 * SCALE + WALL), fill="black")
    draw.rectangle((left + 2 * SCALE, bottom - 2 * SCALE, left + 2 * SCALE + WALL, bottom), fill="black")
    # The doors: the entrance, the bedroom and the bath.
    draw.rectangle((left + 3 * SCALE, bottom - WALL, left + 4 * SCALE - 10, bottom), fill="white")
    draw.rectangle((middle, top + 2 * SCALE, middle + WALL, top + 3 * SCALE - 10), fill="white")
    draw.rectangle((left + 60, bottom - 2 * SCALE, left + 120, bottom - 2 * SCALE + WALL), fill="white")
    words = [
        _word("Living", left + 2.5 * SCALE, top + 1.5 * SCALE),
        _word("Bath", left + 1.1 * SCALE, bottom - 0.9 * SCALE),
        _word("Bedroom", middle + 1.6 * SCALE, top + 4 * SCALE),
        _word("15.2 m²", middle + 1.6 * SCALE, top + 4 * SCALE + 20),
    ]
    return image, words if names else []


def _spans(room) -> tuple[float, float]:
    xs, ys = [c.x for c in room.corners], [c.y for c in room.corners]
    return max(xs) - min(xs), max(ys) - min(ys)


def test_names_and_one_area_give_the_rooms_and_the_scale():
    reading = plan_drawing.read_plan(*_plan())
    rooms = {room.name: room for room in reading.rooms}
    assert {name: room.type for name, room in rooms.items()} == {"Living": "living", "Bath": "toilet", "Bedroom": "bedroom"}
    assert len(rooms["Living"].corners) == 6
    home = build_home(reading)
    assert home.sizesKnown
    bedroom = next(room for room in home.rooms if room.name == "Bedroom")
    xs, ys = zip(*bedroom.corners, strict=True)
    assert max(xs) - min(xs) == pytest.approx(3, abs=0.25) and max(ys) - min(ys) == pytest.approx(6, abs=0.35)
    assert sum(opening.kind == "door" for opening in home.openings) == 3
    assert sum(opening.main for opening in home.openings) == 1


def test_the_places_are_in_pixels_of_the_picture():
    """As in `plan_rules`. The reader works on a picture with a different size."""
    image, words = _plan()
    more = 3
    words = [word.model_copy(update={side: getattr(word, side) * more for side in ("x1", "y1", "x2", "y2")}) for word in words]
    reading = plan_drawing.read_plan(image.resize((image.width * more, image.height * more)), words)
    xs = [corner.x for room in reading.rooms for corner in room.corners]
    assert min(xs) == pytest.approx(100 * more, abs=20 * more) and max(xs) == pytest.approx(660 * more, abs=20 * more)
    assert max(max(line.x1, line.x2) for line in reading.openings + reading.walls) > 600 * more


def test_a_plan_without_a_text_still_gives_rooms_and_asks_for_a_size():
    home = build_home(plan_drawing.read_plan(*_plan(names=False)))
    assert len(home.rooms) == 3 and not home.sizesKnown


def test_a_turned_plan_is_made_straight():
    image, words = _plan()
    turned, moved = plan_drawing._straighten(image, words, 12)
    assert plan_regions.turned_by(turned) == pytest.approx(-12, abs=1)
    reading = plan_drawing.read_plan(turned, moved)
    assert {room.name for room in reading.rooms} >= {"Living", "Bath", "Bedroom"}


def test_a_text_beside_the_plan_does_not_remove_walls():
    image, words = _plan()
    # Left of the picture, so its place is negative.
    beside = Word(text="TOTAL AREA", x1=-700, y1=-500, x2=-100, y2=-60)
    assert len(plan_drawing.read_plan(image, [*words, beside]).rooms) == 3


def test_a_page_with_a_table_or_nothing_is_no_plan():
    page = Image.new("RGB", (800, 600), "white")
    assert plan_drawing.find_on_page(page, [], 1).plans == []
    found = plan_drawing.find_on_page(*_plan(), 1)
    assert len(found.plans) == 1 and found.plans[0].left < 110 and found.plans[0].right > 650


@pytest.mark.parametrize(
    ("text", "metres"),
    [("12,89 m²", 12.89), ("15.2 m2", 15.2), ("1,250 sq ft", 116.1), ("6帖", 9.72), ("Bedroom 2", None)],
)
def test_areas_of_other_countries(text, metres):
    assert plan_drawing.area_in(text) == (pytest.approx(metres, rel=0.03) if metres else None)


@pytest.mark.parametrize(
    ("name", "kind"),
    [("Schlafzimmer", "bedroom"), ("Chambre 1", "bedroom"), ("Cocina", "kitchen"), ("badkamer", "toilet"),
     ("Balcon", "balcony"), ("TERRACE", "balcony"), ("Wohnen", "living"), ("Abstellraum", "store")],
)  # fmt: skip
def test_room_names_of_other_languages(name, kind):
    assert type_of(name) == kind


def test_the_largest_rectangle_in_an_l_shape():
    corners = [(0, 0), (6, 0), (6, 3), (4, 3), (4, 6), (0, 6)]
    assert plan_regions.largest_box(corners) == (0, 0, 4, 6)


def test_a_list_of_sizes_beside_the_plan_gives_the_scale():
    image, words = _plan()
    words = [word for word in words if "m²" not in word.text]
    listed = [("Living", 5.0, 4.0), ("Bedroom", 2.8, 5.8), ("Bath", 1.9, 1.9)]
    for row, (name, wide, deep) in enumerate(listed):
        words.append(_word(f"{name} {wide} x {deep} m", 760, 200 + 22 * row))
    # The sizes stand in a list, so they do not say where a room is.
    assert not plan_drawing.prints_sizes(words)
    home = build_home(plan_drawing.read_plan(image, words))
    assert home.sizesKnown and len(home.rooms) == 3


def test_a_table_is_no_plan():
    page = Image.new("RGB", (800, 600), "white")
    draw = ImageDraw.Draw(page)
    for row in range(5):
        draw.rectangle((100, 80 + 80 * row, 700, 160 + 80 * row), outline="black", width=10)
    words = [_word(name, 300, 120 + 80 * row) for row, name in enumerate(("Living", "Kitchen", "Bath", "Store", "Hall"))]
    assert plan_drawing.find_on_page(page, words, 1).plans == []


def test_a_size_on_two_lines_is_one_size():
    words = [_word("TOILET", 100, 100), _word("1.37X", 100, 118), _word("2.29", 100, 136)]
    (label,) = plan_rules.labels_of(words)
    assert (label.name, label.width, label.depth) == ("TOILET", 1.37, 2.29)


def test_a_balcony_behind_a_thin_line_is_its_own_room():
    """The glass doors of a balcony are only a thin line, so the walls give one room for both names."""
    image, words = _plan()
    draw = ImageDraw.Draw(image)
    y = 100 + 1.2 * SCALE
    draw.line((100, y, 100 + 5 * SCALE, y), fill="black", width=3)
    words = [_word("Balcony", 100 + 2.5 * SCALE, 100 + 0.7 * SCALE), *(w for w in words if w.text != "Living"),
             _word("Living", 100 + 3 * SCALE, 100 + 2.8 * SCALE)]  # fmt: skip
    reading = plan_drawing.read_plan(image, words)
    rooms = {room.name: room for room in reading.rooms}
    assert rooms.keys() == {"Balcony", "Living", "Bath", "Bedroom"}
    assert _spans(rooms["Balcony"])[1] == pytest.approx(1.1 * SCALE, abs=0.3 * SCALE)
    home = build_home(reading)
    assert len(home.rooms) == 4


def test_a_page_full_of_names_does_not_take_long():
    words = [_word("Kitchen", 40 + 100 * (n % 100), 20 + 40 * (n // 100)) for n in range(5000)]
    assert len(plan_rules.names_alone(words, [])) == plan_rules.MAX_NAMES


def _moved(words: list[Word], x: float, y: float) -> list[Word]:
    return [w.model_copy(update={"x1": w.x1 + x, "x2": w.x2 + x, "y1": w.y1 + y, "y2": w.y2 + y}) for w in words]


def test_two_versions_of_a_flat_on_one_page_are_two_plans():
    image, words = _plan()
    page = Image.new("RGB", (900, 1200), "white")
    page.paste(image.crop((80, 80, 700, 560)), (100, 100))
    page.paste(image.crop((80, 80, 700, 560)), (100, 640))
    found = plan_drawing.find_on_page(page, [*_moved(words, 20, 20), *_moved(words, 20, 560)], 1).plans
    assert len(found) == 2
    assert found[0].bottom < 640 and found[1].top > 560


def test_a_map_with_roads_is_no_plan():
    image, words = _plan()
    roads = [_word("Waterville Road", 380, 60), _word("Airway Road", 380, 560)]
    assert plan_drawing.find_on_page(image, words, 1).plans
    assert plan_drawing.find_on_page(image, [*words, *roads], 1).plans == []


def _office() -> tuple[Image.Image, list[Word]]:
    """An outer wall, and six offices with walls of one line. Only two rooms have a name."""
    image = Image.new("RGB", (1100, 700), "white")
    draw = ImageDraw.Draw(image)
    draw.rectangle((50, 50, 1050, 650), outline="black", width=10)
    for column in range(6):
        x = 50 + 166 * column
        draw.line((x + 166, 60, x + 166, 200), fill="black", width=2)
        draw.line((x, 200, x + 90, 200), fill="black", width=2)
        draw.line((x + 140, 200, x + 166, 200), fill="black", width=2)
    return image, [_word("Office 1", 130, 120), _word("Conference", 300, 120), _word("Open work area", 550, 450)]


def test_an_office_has_walls_of_one_line_and_no_beds():
    image, words = _office()
    assert plan_drawing.is_work(plan_drawing._lines(words)) and not plan_drawing.prints_sizes(words)
    reading = plan_drawing.read_plan(image, words)
    assert len(reading.rooms) == 7 and not reading.furniture
    assert build_home(reading).wallBlocks


def test_a_floor_part_inside_the_outer_wall_is_the_same_drawing():
    image = Image.new("RGB", (1000, 800), "white")
    draw = ImageDraw.Draw(image)
    draw.rectangle((50, 50, 950, 500), outline="black", width=6)
    draw.rectangle((400, 200, 600, 350), outline="black", width=6)
    draw.rectangle((50, 600, 500, 760), outline="black", width=6)
    boxes = plan_page.drawings(image, [])
    assert len(boxes) == 2
    assert boxes[0][0] < 70 and boxes[0][2] > 930


def test_rooms_over_walls_or_over_each_other_look_wrong():
    reading = plan_drawing.read_plan(*_plan())
    assert plan_drawing._looks_wrong(reading) is None
    living = next(room for room in reading.rooms if room.name == "Living")
    twice = reading.model_copy(update={"rooms": [*reading.rooms, living.model_copy(update={"name": "Dining"})]})
    assert plan_drawing._looks_wrong(twice) == "rooms"


def test_a_photo_is_no_drawing():
    noise = np.random.default_rng(1).integers(0, 255, (60, 80, 3), np.uint8)
    assert plan_drawing._is_photo(Image.fromarray(noise).resize((800, 600), Image.Resampling.BICUBIC))
    assert not plan_drawing._is_photo(_plan()[0])


def test_two_printed_areas_tell_more_than_the_doors():
    regions = [
        plan_regions.Region(mask=np.ones((400, 300), bool), x=x, y=0, area=120_000, square=12.0) for x in (0, 320)
    ]
    layout = plan_regions.Layout(walls=np.zeros((400, 620)), scale=190.0, regions=regions, gaps=[], score=1.0)
    scale, known = plan_drawing._scale(layout, [], 1.0, None, False)
    assert known and abs(scale - 100) < 1


def _sized() -> tuple[Image.Image, list[Word]]:
    """9 x 7.2 m to scale: three rooms above a living room and a bedroom, each with its printed size."""
    image = Image.new("RGB", (1100, 920), "white")
    draw = ImageDraw.Draw(image)
    m, left, top, words = 100, 100, 100, []
    rooms = [
        ("BEDROOM 1", 0, 0, 3.6, 3.6), ("BATHROOM", 3.6, 0, 1.8, 3.6), ("KITCHEN", 5.4, 0, 3.6, 3.6),
        ("LIVING ROOM", 0, 3.6, 5.4, 3.6), ("BEDROOM 2", 5.4, 3.6, 3.6, 3.6),
    ]  # fmt: skip
    for name, x, y, w, d in rooms:
        box = left + x * m - 8, top + y * m - 8, left + (x + w) * m + 8, top + (y + d) * m + 8
        draw.rectangle(box, outline="black", width=16)
        words.append(_word(name, left + (x + w / 2) * m, top + (y + d / 2) * m - 9))
        words.append(_word(f"{w:.1f} x {d:.1f} m", left + (x + w / 2) * m, top + (y + d / 2) * m + 9))
    # Three doors inside, and the front door of the living room.
    for x, y in ((2.4, 3.6), (4.1, 3.6), (6, 3.6), (3.5, 7.2)):
        draw.rectangle((left + x * m, top + y * m - 8, left + (x + 0.8) * m, top + y * m + 8), fill="white")
    draw.rectangle((left + 5.4 * m - 8, top + 4.2 * m, left + 5.4 * m + 8, top + 5 * m), fill="white")
    return image, words


@pytest.mark.parametrize("wide, high", [(1, 1), (1, 0.86), (0.86, 1)])
def test_a_stretched_picture_keeps_its_printed_sizes(wide, high):
    """A picture from an AI often has two scales: one across and a different one down."""
    image, words = _sized()
    image = image.resize((round(image.width * wide), round(image.height * high)))
    words = [
        word.model_copy(update={"x1": word.x1 * wide, "x2": word.x2 * wide, "y1": word.y1 * high, "y2": word.y2 * high})
        for word in words
    ]
    assert plan_rules.stretch_of(image, words) == pytest.approx(high / wide, rel=0.05)
    home = build_home(plan_drawing.read_plan(image, words))
    found = {}
    for room in home.rooms:
        xs, ys = zip(*room.corners, strict=True)
        found[room.name] = round(max(xs) - min(xs), 1), round(max(ys) - min(ys), 1)
        assert room.note is None
    assert found == {
        "BEDROOM 1": (3.6, 3.6), "BATHROOM": (1.8, 3.6), "KITCHEN": (3.6, 3.6), "LIVING ROOM": (5.4, 3.6), "BEDROOM 2": (3.6, 3.6),
    }  # fmt: skip
    doors = [opening for opening in home.openings if opening.kind == "door"]
    assert len(doors) == 5
    main = [door for door in doors if door.main]
    assert len(main) == 1 and main[0].y == pytest.approx(7.2, abs=0.1)


@pytest.mark.parametrize("glass", [1, 3, 5])
def test_a_thick_line_of_glass_does_not_hide_the_window(glass):
    """An upper wall with a window that is drawn as three lines: the faces of the wall, and the glass."""
    image, words = _sized()
    draw = ImageDraw.Draw(image)
    draw.rectangle((200, 92, 350, 108), fill="white")
    for y in (92, 100, 108):
        draw.line((200, y, 350, y), fill="black", width=glass if y == 100 else 1)
    home = build_home(plan_drawing.read_plan(image, words))
    windows = [opening for opening in home.openings if opening.kind == "window"]
    assert [(round(one.x, 1), round(one.y, 1), round(one.width, 1)) for one in windows] == [(1.8, 0.0, 1.5)]
