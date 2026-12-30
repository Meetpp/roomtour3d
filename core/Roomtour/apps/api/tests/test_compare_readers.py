"""The strict score of tools/compare_readers.py. The small shapes here test the score, not a reader."""

import pytest

from app.plan_reading import ReadOpening, ReadPoint, ReadRoom
from tools.compare_readers import Shown, strict_score

PAGE = (1000, 1000)


def shown(name, x1, y1, x2, y2, size=None):
    corners = [ReadPoint(x=x, y=y) for x, y in ((x1, y1), (x2, y1), (x2, y2), (x1, y2))]
    room = ReadRoom(name=name, type="other", corners=corners, width_text=None, depth_text=None, unsure=False)
    return Shown(room.name, room.corners, size or (1, 1))


def line(kind, x1, y1, x2, y2):
    return ReadOpening(kind=kind, x1=x1, y1=y1, x2=x2, y2=y2, main_entrance=False, unsure=False)


def score(rooms=(), openings=(), true_rooms=(), doors=(), windows=(), sizes=None):
    truth = {"plans": 1, "rooms": list(true_rooms), "doors": list(doors), "windows": list(windows)}
    return strict_score(PAGE, truth, sizes, list(rooms), list(openings))


KITCHEN, STORE = ["Kitchen", 0.2, 0.2], ["Store", 0.35, 0.35]


def test_a_room_that_is_not_on_the_plan_is_extra():
    got = score([shown("KITCHEN", 100, 100, 300, 300), shown("Room 2", 600, 600, 800, 800)], true_rooms=[KITCHEN])
    assert (got.rooms, got.extra_rooms, got.unnamed) == (1, 1, 1)


@pytest.mark.parametrize(
    ("size", "right"),
    [((3.0, 4.0), 1), ((4.0, 3.0), 1), ((3.29, 4.0), 1), ((3.31, 4.0), 0), ((3.0, 3.5), 0), ((2.0, 6.0), 0)],
)
def test_a_printed_size_must_be_right_within_ten_percent(size, right):
    got = score([shown("Kitchen", 100, 100, 300, 300, size)], true_rooms=[KITCHEN], sizes=[[3.0, 4.0]])
    assert (got.rooms, got.extra_rooms, got.sizes, got.all_sizes) == (right, 1 - right, right, 1)


def test_a_room_with_no_printed_size_may_not_cover_another_room():
    got = score([shown("Kitchen", 100, 100, 400, 400)], true_rooms=[KITCHEN, STORE], sizes=[None, None])
    assert (got.rooms, got.extra_rooms, got.all_sizes) == (0, 1, 0)
    got = score([shown("Kitchen", 100, 100, 300, 300)], true_rooms=[KITCHEN, STORE])
    assert (got.rooms, got.extra_rooms) == (1, 0)


def test_the_right_one_of_two_rooms_with_one_name_counts():
    # The first Toilet has the wrong size, so it must not hide the second one.
    rooms = [shown("Toilet", 100, 100, 300, 300, (9, 9)), shown("Toilet", 110, 110, 290, 290, (2, 1))]
    got = score(rooms, true_rooms=[["Toilet", 0.2, 0.2]], sizes=[[2, 1]])
    assert (got.rooms, got.extra_rooms) == (1, 1)


def test_an_open_passage_is_not_a_door():
    got = score(openings=[line("passage", 100, 100, 200, 100), line("door", 500, 100, 600, 100)], doors=[[0.15, 0.1], [0.55, 0.1]])
    assert (got.doors, got.all_doors, got.extra_doors) == (1, 2, 0)
    assert (got.passages, got.doors_as_passage) == (1, 1)


def test_an_extra_door_or_window_counts_once_and_a_wrong_kind_counts_as_both():
    got = score(openings=[line("door", 100, 100, 200, 100), line("window", 800, 100, 900, 100)], windows=[[0.15, 0.1]])
    assert (got.doors, got.extra_doors) == (0, 1)
    assert (got.windows, got.all_windows, got.extra_windows) == (0, 1, 1)
