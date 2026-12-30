"""What the rooms on both sides tell about an opening. 60 pixels are 1 metre."""

from app.plan_rules import type_of
from app.plan_sides import with_known_sides
from tests.plan_samples import opening, room

SCALE = 60


def named(*rooms):
    return [room(name, *box, type=type_of(name)) for name, *box in rooms]


HALL, BEDROOM = ("Hall", 0, 0, 300, 400), ("Bedroom", 380, 0, 600, 400)


def kinds(openings, rooms):
    return [one.kind for one in with_known_sides(openings, named(*rooms), SCALE)]


def test_a_bedroom_with_no_door_has_it_in_its_narrow_gap():
    """There is a corridor with no name between the two rooms."""
    gap, wide = opening("passage", 380, 100, 380, 155), opening("passage", 300, 0, 300, 200)
    assert kinds([gap, wide], [HALL, BEDROOM]) == ["door", "passage"]
    assert kinds([gap, opening("door", 380, 300, 380, 350)], [HALL, BEDROOM]) == ["passage", "door"]


def test_a_gap_to_the_outdoors_is_not_the_door_of_a_bedroom():
    assert kinds([opening("passage", 600, 100, 600, 155)], [HALL, BEDROOM]) == ["passage"]


def test_the_corner_behind_the_door_belongs_to_the_bedroom():
    """The size of the bedroom does not count the corner where its door is, so there is a space with no name."""
    inner, door = opening("passage", 380, 100, 380, 155), opening("door", 302, 100, 302, 155)
    assert kinds([inner, door], [HALL, BEDROOM]) == ["passage", "door"]
    # The door is not found either: then it is the outer gap.
    assert kinds([inner, opening("passage", 302, 100, 302, 155)], [HALL, BEDROOM]) == ["passage", "door"]


def test_a_second_opening_of_a_toilet_to_a_wash_area_or_the_outdoors_is_a_window():
    bath = ("Toilet", 300, 0, 450, 200)
    door = opening("door", 300, 100, 300, 150)
    assert kinds([door, opening("door", 450, 100, 450, 136)], [HALL, bath]) == ["door", "window"]
    assert kinds([door, opening("door", 450, 100, 450, 136)], [HALL, bath, ("Wash", 450, 0, 600, 200)]) == ["door", "window"]
    assert kinds([door, opening("door", 450, 100, 450, 150)], [HALL, bath, ("Bedroom", 450, 0, 700, 400)]) == ["door", "door"]
    assert kinds([opening("door", 450, 100, 450, 136)], [HALL, bath]) == ["door"]


def test_pieces_of_one_window_become_one():
    """Plants in front of the glass look like pieces of wall."""
    pieces = [opening("window", 600, start, 600, start + 50) for start in (100, 180, 260)]
    (window,) = with_known_sides(pieces, named(HALL, BEDROOM), SCALE)
    assert (window.kind, window.y1, window.y2) == ("window", 100, 310)
    assert len(with_known_sides([opening("window", 600, 20, 600, 70), opening("window", 600, 200, 600, 260)], named(HALL, BEDROOM), SCALE)) == 2


def test_the_windows_of_two_rooms_stay_apart():
    rooms = named(("Bedroom", 0, 0, 300, 200), ("Bedroom 2", 0, 206, 300, 400))
    windows = [opening("window", 300, 120, 300, 190), opening("window", 300, 215, 300, 280)]
    assert len(with_known_sides(windows, rooms, SCALE)) == 2
