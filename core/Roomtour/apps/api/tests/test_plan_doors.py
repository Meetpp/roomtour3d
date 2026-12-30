"""Doors from their leaf and arc. Small drawn pictures, 60 pixels are 1 metre."""

import tracemalloc

import cv2
import numpy as np
import pypdfium2 as pdfium
import pytest
from PIL import ImageDraw

from app import plan_drawing, plan_rules
from app.plan_doors import Swing, find_swings, with_swings
from app.plan_files import pdf_words
from app.plan_geometry import DRAWN_LEAF, build_home
from app.plan_reading import TracedReading
from app.plan_rules import Word
from tests.plan_samples import opening, room
from tests.test_plan_drawing import SCALE as SIDE
from tests.test_plan_drawing import _plan
from tests.test_plan_rules import HIGH, M, pdf_of, plan_page

SCALE = 60


def drawn(arc=True, leaf=True):
    """Two rooms with a wall between them at x = 300. The door is the gap from y = 200 to 254, its leaf is in the left room."""
    light, walls = np.full((420, 620), 235, np.uint8), np.zeros((420, 620), np.uint8)
    for x1, y1, x2, y2 in ((40, 40, 580, 50), (40, 370, 580, 380), (40, 40, 50, 380), (570, 40, 580, 380), (295, 40, 305, 200), (295, 254, 305, 380)):
        walls[y1:y2, x1:x2] = 1
    light[walls > 0] = 60
    if leaf:
        cv2.line(light, (246, 200), (295, 200), 150, 2)
    if arc:
        cv2.ellipse(light, (300, 200), (54, 54), 0, 90, 180, 150, 1, cv2.LINE_AA)
    return light, walls


ROOMS = [room("Bedroom", 45, 45, 300, 375), room("Hall", 300, 45, 575, 375)]


def fixed(openings, **changes):
    light, walls = drawn(**changes)
    return with_swings(openings, ROOMS, find_swings(light, walls, SCALE), SCALE)


@pytest.mark.parametrize("kind", ["passage", "window", "door"])
def test_an_opening_with_a_leaf_and_an_arc_is_a_door(kind):
    (door,) = fixed([opening(kind, 300, 198, 300, 256)])
    assert door.kind == "door" and door.x1 == door.x2 == 300
    assert (door.y1, door.y2) == pytest.approx((200, 254), abs=5)


def test_an_opening_without_an_arc_does_not_change():
    before = [opening("passage", 300, 198, 300, 256)]
    assert fixed(before, arc=False) == before
    assert fixed(before, arc=False, leaf=False) == before


def test_a_door_that_no_opening_shows_is_added():
    (door,) = fixed([])
    assert door.kind == "door" and (door.x1, door.y1) == pytest.approx((300, 200), abs=5)


def test_a_door_in_a_wide_passage_leaves_the_rest_open():
    door, rest = sorted(fixed([opening("passage", 300, 198, 300, 366)]), key=lambda one: one.kind)
    assert (door.kind, rest.kind) == ("door", "passage")
    assert (rest.y1, rest.y2) == pytest.approx((254, 366), abs=5)


def test_a_large_floor_needs_little_memory():
    light = np.full((3000, 4000), 235, np.uint8)
    walls = np.zeros_like(light)
    walls[::400], walls[:, ::400] = 1, 1
    tracemalloc.start()
    find_swings(light, walls, 90)  # with fewer pixels for a metre it does not search at all
    peak = tracemalloc.get_traced_memory()[1]
    tracemalloc.stop()
    assert peak < 300e6


def with_leaf(image, hinge, size, right, down, leaf_level):
    """Draws a leaf and its arc. `right` and `down` are 1 or -1."""
    draw = ImageDraw.Draw(image)
    x, y = hinge
    draw.line((x, y, x + right * size, y) if leaf_level else (x, y, x, y + down * size), fill="grey", width=3)
    start = {(1, 1): 0, (-1, 1): 90, (-1, -1): 180, (1, -1): 270}[right, down]
    draw.arc((x - size, y - size, x + size, y + size), start, start + 90, fill="grey", width=3)


def test_a_plan_with_sizes_gets_its_drawn_doors():
    """A gap in the outer wall of a bedroom is a window, but not when a leaf is drawn there."""
    m, left, top = 2 * M, 200, 120 + 4.1 * 2 * M
    page = plan_page(100).replace(
        "0 g BT /F 18", f"1 1 1 rg {100 - 5} {HIGH - 60 - 6.9 * M} 5.5 {0.9 * M} re f 0 g BT /F 18"
    )
    image = pdfium.PdfDocument(pdf_of(page))[0].render(scale=2).to_pil()
    with_leaf(image, (left, top + 1.9 * m), 0.9 * m, 1, 1, leaf_level=True)
    words = [
        Word(text=text, x1=a * image.width, y1=b * image.height, x2=c * image.width, y2=d * image.height, turn=turn)
        for text, a, b, c, d, turn in pdf_words(pdf_of(page))[0]
    ]
    outer = [o for o in plan_rules.read_plan(image, words).openings if max(o.x1, o.x2) < left + 20]
    assert [o.kind for o in outer] == ["door"]


def test_a_plan_without_sizes_gets_its_drawn_doors():
    """A line from wall to wall looks like glass, but a leaf is drawn there."""
    image, words = _plan()
    draw = ImageDraw.Draw(image)
    x, y = 100 + 3 * SIDE, 100 + 6 * SIDE
    draw.rectangle((x, y - 14, x + SIDE - 10, y), fill="white")
    for line in (y - 12, y - 2):
        draw.line((x, line, x + SIDE - 10, line), fill="black", width=2)
    assert "window" in [o.kind for o in plan_drawing.read_plan(image, words).openings if min(o.y1, o.y2) > y - 30]
    with_leaf(image, (x, y - 14), SIDE - 10, 1, -1, leaf_level=False)
    assert [o.kind for o in plan_drawing.read_plan(image, words).openings if min(o.y1, o.y2) > y - 30] == ["door"]


@pytest.mark.parametrize(("top", "bottom"), [(40, 50), (49, 51), (47, 48)])
def test_a_leaf_against_a_side_wall_is_not_the_opening(top, bottom):
    """The open leaf lies along the top wall. The hinge is at y = 55, some centimetres below that wall."""
    light, walls = np.full((420, 620), 235, np.uint8), np.zeros((420, 620), np.uint8)
    for x1, y1, x2, y2 in ((40, top, 580, bottom), (40, 370, 580, 380), (40, 40, 50, 380), (570, 40, 580, 380), (295, 110, 305, 380)):
        walls[y1:y2, x1:x2] = 1
    light[walls > 0] = 60
    cv2.ellipse(light, (298, 55), (54, 54), 0, 90, 180, 150, 1, cv2.LINE_AA)
    cv2.line(light, (298, 59), (298, 108), 150, 1)  # the step of the door
    (swing,) = find_swings(light, walls, SCALE)
    assert swing.upright and not swing.level
    (door,) = with_swings([], ROOMS, [swing], SCALE)
    assert door.x1 == door.x2 == 300


def test_drawn_leaves_give_the_scale_when_no_size_is_printed():
    """The width of a gap is only a guess, for example 1.5 m here. A drawn leaf is measured."""
    openings = [opening("door", 300, 100 + 100 * n, 300, 190 + 100 * n) for n in range(3)]
    empty = dict(unit="m", openings=openings, dimensions=[], north_arrow=None, wall_height_text=None, address=None, floors=None, unit_floor=None)
    home = build_home(TracedReading(rooms=ROOMS, leaf=DRAWN_LEAF * 100, **empty))
    xs = [x for corner in home.rooms[0].corners for x in corner[:1]]
    assert not home.sizesKnown and max(xs) - min(xs) == pytest.approx(2.55, abs=0.15)


def arcs(count, score=1.0):
    """Drawn doors far from the rooms, so the plan draws its doors."""
    return [Swing(score, 2000 + 200 * n, 2000, 50, 1, 1, score, 0) for n in range(count)]


HOME = [
    room("Hall", 0, 0, 300, 300, type="living"), room("Kitchen", 300, 0, 600, 300, type="kitchen"),
    room("Balcony", 0, 300, 300, 420, type="balcony"), room("Lift", 300, 300, 420, 420),
]  # fmt: skip


@pytest.mark.parametrize(
    ("line", "kind"),
    [
        ((300, 100, 300, 160), "passage"),  # an open kitchen
        ((400, 0, 470, 0), "window"),  # the outer wall of the kitchen
        ((420, 330, 420, 390), "passage"),  # a lift
        ((50, 300, 250, 300), "door"),  # the glass doors to the balcony
        ((250, 300, 290, 300), "passage"),
    ],
)
def test_an_opening_without_an_arc_is_no_door_when_the_plan_draws_arcs(line, kind):
    before = [opening("door", *line)]
    assert [one.kind for one in with_swings(before, HOME, arcs(4), SCALE) if one.x1 < 1000] == [kind]
    assert with_swings(before, HOME, arcs(3), SCALE)[0].kind == "door"


def test_a_weak_arc_confirms_a_door_but_adds_none():
    weak = Swing(0.6, 300, 100, 54, -1, 1, 0, 0.6)
    before = [opening("door", 300, 100, 300, 154)]
    assert before[0] in with_swings(before, HOME, [*arcs(4), weak], SCALE)
    assert with_swings([], HOME, [weak], SCALE) == []


def test_the_main_entrance_stays_a_door():
    before = [opening("door", 0, 100, 0, 160, main=True)]
    assert before[0] in with_swings(before, HOME, arcs(4), SCALE)


def test_a_door_with_a_window_beside_it():
    """A kitchen often has both in one gap, to its wash area. The far side of the door is glass, so its arc is weak."""
    weak = Swing(0.6, 300, 100, 54, -1, 1, 0, 0.6)
    door, window = sorted(with_swings([opening("door", 300, 100, 300, 190)], HOME, [weak], SCALE), key=lambda one: one.kind)
    assert (door.kind, door.y1, door.y2) == ("door", 100, 154)
    assert (window.kind, window.y1, window.y2) == ("window", 154, 190)


def test_a_sure_door_stays_when_the_room_beside_it_was_not_found():
    (door,) = with_swings([], HOME[1:], [Swing(1.0, 100, 200, 54, 1, 1, 1.0, 0)], SCALE)
    assert (door.kind, door.x1, door.y1, door.x2, door.y2) == ("door", 100, 200, 154, 200)


def test_a_bedroom_needs_a_door():
    """Its arc is lost on the lines of a wooden floor. But no other door leads to it."""
    home = [room("Hall", 0, 0, 300, 300, type="living"), room("Bedroom", 300, 0, 600, 300, type="bedroom")]
    gap = opening("door", 300, 100, 300, 160)
    assert gap in with_swings([gap], home, arcs(4), SCALE)
    other = Swing(1.0, 300, 220, 54, 1, 1, 0, 1.0)
    kinds = [one.kind for one in with_swings([gap], home, [*arcs(4), other], SCALE) if one.x1 < 1000]
    assert sorted(kinds) == ["door", "passage"]


@pytest.mark.parametrize(("end", "kind"), [(156, "door"), (190, "passage")])
def test_a_weak_arc_as_wide_as_a_passage_is_a_door(end, kind):
    weak = Swing(0.6, 300, 100, 54, -1, 1, 0, 0.6)
    assert [one.kind for one in with_swings([opening("passage", 300, 100, 300, end)], HOME, [weak], SCALE)] == [kind]


def test_the_door_to_its_own_bath_is_not_the_door_of_a_bedroom():
    home = [
        room("Hall", 0, 0, 300, 300, type="living"), room("Bedroom", 300, 0, 600, 300, type="bedroom"),
        room("Bath", 600, 0, 750, 300, type="toilet"),
    ]  # fmt: skip
    gap, bath = opening("door", 300, 100, 300, 160), Swing(1.0, 600, 100, 54, 1, 1, 0, 1.0)
    assert gap in with_swings([gap], home, [*arcs(4), bath], SCALE)


@pytest.mark.parametrize(("name", "kind"), [("Wash Area", "door"), ("Store", "passage")])
def test_a_wash_area_needs_a_door_but_a_store_can_be_open(name, kind):
    home = [room("Kitchen", 0, 0, 300, 300, type="kitchen"), room(name, 300, 0, 600, 300, type="store")]
    assert [one.kind for one in with_swings([opening("door", 300, 100, 300, 160)], home, arcs(4), SCALE) if one.x1 < 1000] == [kind]


@pytest.mark.parametrize(
    ("name", "kind"),
    [("ATT.TOI.", "toilet"), ("G.Toi", "toilet"), ("Drg Room", "living"), ("Dinning", "dining"), ("Drg Room / Dinning", "living")],
)
def test_short_names_in_plans_from_india(name, kind):
    assert plan_rules.type_of(name) == kind
