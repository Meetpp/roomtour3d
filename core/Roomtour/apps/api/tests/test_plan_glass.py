"""Glass between two rooms. Small drawn pictures, 60 pixels are 1 metre."""

import numpy as np
import pytest

from app.plan_glass import with_glass
from app.plan_rules import type_of
from tests.plan_samples import opening, room

SCALE = 60


def picture(*lines: int, start=100, end=200):
    """Lines at these places across x = 300, from y = start to y = end."""
    light = np.full((420, 620), 235, np.uint8)
    for line in lines:
        light[start:end, 300 + line] = 150
    return light


def kinds(left, right, light, kind="passage", end=200):
    rooms = [room(name, x1, 0, x2, 400, type=type_of(name)) for name, x1, x2 in ((left, 0, 300), (right, 300, 600)) if name]
    return [one.kind for one in with_glass([opening(kind, 300, 100, 300, end)], rooms, light, SCALE)]


@pytest.mark.parametrize(
    ("left", "right"), [("Bedroom", None), ("Living", "Space for planter"), ("Kitchen", "Wash"), ("Toilet", None)]
)
def test_a_line_across_the_opening_is_glass(left, right):
    assert kinds(left, right, picture(-3, 3), end=180) == ["window"]
    assert kinds(left, right, picture(), end=180) == ["passage"]
    assert kinds(left, right, picture(-3, 3, end=140), end=180) == ["passage"]


@pytest.mark.parametrize(("left", "right"), [("Living", "Dining"), ("Bedroom", "Passage"), ("Store", "Kitchen"), ("Living", None), ("Toilet", "Room 3")])
def test_a_line_between_other_rooms_is_a_step_or_a_beam(left, right):
    assert kinds(left, right, picture(-3, 3)) == ["passage"]


def test_a_kitchen_with_a_store_is_a_kitchen():
    assert type_of("Kitchen & Store") == "kitchen" and type_of("Store") == "store"


def test_a_corridor_without_a_name_is_not_outdoors():
    """The line is the step of the door of the bedroom. Behind the corridor is the next room."""
    rooms = [room("Bedroom", 0, 0, 300, 400, type="bedroom"), room("Kitchen", 370, 0, 600, 400, type="kitchen")]
    assert with_glass([opening("passage", 300, 100, 300, 160)], rooms, picture(-3, 3), SCALE)[0].kind == "passage"


@pytest.mark.parametrize("kind", ["door", "passage"])
@pytest.mark.parametrize("low", [True, False])
def test_a_wide_gap_between_kitchen_and_wash_area_is_a_door_and_a_window(kind, low):
    """The window is the half with the lines of its glass."""
    rooms = [room("Kitchen", 0, 0, 300, 400, type="kitchen"), room("Wash Area", 300, 0, 600, 400, type="store")]
    light = picture(-4, 0, 4, start=100, end=150) if low else picture(-4, 0, 4, start=150, end=200)
    door, window = sorted(with_glass([opening(kind, 300, 100, 300, 200)], rooms, light, SCALE), key=lambda one: one.kind)
    assert (door.kind, window.kind) == ("door", "window")
    assert (window.y1, window.y2, door.y1, door.y2) == ((100, 150, 150, 200) if low else (150, 200, 100, 150))
    assert len(with_glass([opening(kind, 300, 100, 300, 170)], rooms, light, SCALE)) == 1
