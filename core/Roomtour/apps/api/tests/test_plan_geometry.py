import pytest

from app.plan_geometry import (
    GeometryError, attach_openings, build_home, needs_of, resize_room, set_known_size, side_in, to_metres, walls_of,
)  # fmt: skip
from app.plan_reading import ReadDimension, ReadOpening, ReadPiece, TracedReading
from tests.plan_samples import L_SHAPE, line, reading, room


@pytest.mark.parametrize(
    ("text", "unit", "metres"),
    [
        ("3.60 m", None, 3.6), ("3,60", "m", 3.6), ("360", None, 3.6), ("360 cm", None, 3.6),
        ("3600", None, 3.6), ("3,600", "mm", 3.6), ("3600mm", "m", 3.6), ("3.6", None, 3.6),
        ("12'-6\"", None, 3.81), ("12'6\"", None, 3.81), ("12’ 6”", None, 3.81), ("12 ft 6 in", None, 3.81),
        ("12'", None, 3.6576), ("12.5", "ft", 3.81), ("12-6", "ft", 3.81), ("12'-6½\"", None, 3.8227),
        ("150\"", None, 3.81), ("150", "in", 3.81),
        ("12.5", None, None), ("bedroom", None, None), ("", None, None), (None, "m", None), ("0", "m", None),
        ("3.6 x 4.2", "m", None), ("99999", "m", None),
    ],
)  # fmt: skip
def test_printed_lengths(text, unit, metres):
    assert to_metres(text, unit) == (pytest.approx(metres) if metres else None)


@pytest.mark.parametrize("unit", [None, "mm", "m", "ft", "in"])
@pytest.mark.parametrize(
    ("width", "depth"),
    [
        ("2400", "3100"), ("2400 x 3100", "2400 x 3100"), ("2400 / 7'-10\"", "3100 / 10'-2\""),
        ("2400\n7'-10\"", "3100\n10'-2\""), ("2400 (7'-10\")", "3100 (10'-2\")"),
        ("2400 x 3100 / 7'-10\" x 10'-2\"",) * 2, ("7'-10\" x 10'-2\"",) * 2,
    ],
)  # fmt: skip
def test_a_size_that_an_ai_copied_with_too_much_text(width, depth, unit):
    assert side_in(width, unit, 0) == pytest.approx(2.4, abs=0.015)
    assert side_in(depth, unit, 1) == pytest.approx(3.1, abs=0.015)


def test_a_text_without_a_size_stays_unknown():
    assert [side_in(text, "ft", 0) for text in ("", None, "x", "BOX ROOM", "wide x deep")] == [None] * 5


def opening(kind, x1, y1, x2, y2):
    return ReadOpening(kind=kind, x1=x1, y1=y1, x2=x2, y2=y2, main_entrance=False, unsure=False)


def size(home, room_id):
    xs, ys = zip(*next(r for r in home.rooms if r.id == room_id).corners, strict=True)
    return pytest.approx((max(xs) - min(xs), max(ys) - min(ys)), abs=0.002)


def test_rooms_get_their_printed_sizes_and_share_walls():
    home = build_home(reading())
    assert home.sizesKnown and len(home.rooms) == 3 and len(home.openings) == 4
    assert size(home, "room-1") == (3.6, 4.0)
    assert size(home, "room-2") == (3.0, 4.0)
    # The two faces of the wall became one line.
    assert home.rooms[0].corners[1][0] == home.rooms[1].corners[0][0]
    assert not [n for n in needs_of(home) if n.blocks]


def test_feet_and_one_wrong_size():
    rooms = [
        room("Bed", 0, 0, 360, 400, "11'-10\"", "13'-1\""),
        room("Bath", 372, 0, 672, 400, "9'-10\"", "31'-1\""),
        room("Hall", 0, 412, 672, 612, "22'-5\"", "6'-7\""),
    ]
    home = build_home(reading(rooms=rooms, unit="ft"))
    assert size(home, "room-1") == (3.607, 3.988)
    assert home.rooms[0].note is None and "does not match" in home.rooms[1].note


def test_sizes_printed_the_other_way_round():
    rooms = [room("A", 0, 0, 360, 400, "3.6", "4.0"), room("B", 372, 0, 672, 400, "4.0", "3.0")]
    assert size(build_home(reading(rooms=rooms)), "room-2") == (3.0, 4.0)


def test_l_shape_keeps_its_corners():
    home = build_home(reading(rooms=[L_SHAPE]))
    assert len(home.rooms[0].corners) == 6
    assert len(walls_of(home)) == 6 and all(wall.outside for wall in walls_of(home))


def test_no_sizes_then_one_known_wall():
    rooms = [room("A", 0, 0, 360, 400), room("B", 372, 0, 672, 400)]
    home = build_home(reading(rooms=rooms, dimensions=[]))
    assert not home.sizesKnown and "sizes" in [n.code for n in needs_of(home) if n.blocks]
    home = set_known_size(home, "room-1", 0, 4.0)
    assert home.sizesKnown
    assert home.rooms[0].corners[1][0] - home.rooms[0].corners[0][0] == pytest.approx(4.0, abs=0.001)
    assert home.rooms[1].corners[0][0] == home.rooms[0].corners[1][0]


def test_resize_moves_the_rooms_behind_the_wall():
    before = build_home(reading())
    after = resize_room(before, "room-1", 4.2, None)
    assert size(after, "room-1") == (4.2, 4.0)
    assert size(after, "room-2") == (3.0, 4.0)
    assert after.rooms[1].corners[0][0] == after.rooms[0].corners[1][0]
    assert len(after.openings) == len(before.openings) and len(walls_of(after)) == len(walls_of(before))
    smaller = resize_room(before, "room-1", 3.0, 3.5)
    assert size(smaller, "room-1") == (3.0, 3.5) and size(smaller, "room-2") == (3.0, 3.5)


def test_resize_never_removes_a_different_room():
    rooms = [room("Big", 0, 0, 600, 400, "6.0", "4.0"), room("Low", 0, 412, 200, 612, "2.0", "2.0"),
             room("Low 2", 212, 412, 600, 612, "3.9", "2.0")]  # fmt: skip
    with pytest.raises(GeometryError, match="no space"):
        resize_room(build_home(reading(rooms=rooms, openings=[])), "room-1", 1.5, None)


def test_openings_are_always_on_a_wall():
    home = build_home(reading())
    moved = home.openings[0].model_copy(update={"x": 1.8, "y": -3.0, "width": 1.2})
    home = attach_openings(home.model_copy(update={"openings": [moved]}))
    assert (home.openings[0].x, home.openings[0].y) == (1.8, 0)


def test_north_from_the_arrow():
    assert build_home(reading(north_arrow=line(50, 90, 50, 10))).northDeg == 0
    # North points to the right, so the top of the plan is west.
    assert build_home(reading(north_arrow=line(10, 50, 90, 50))).northDeg == 270
    assert build_home(reading()).northDeg is None


def test_short_arrows_beside_a_hand_drawn_plan_give_the_full_size():
    """A sketch prints 20 x 28 feet beside arrows that are shorter than the home. Both sizes fit the full outline."""
    rooms = [room("Room", 25, 52, 364, 271), room("Hall", 25, 271, 364, 586)]
    arrows = [
        ReadDimension(text="20'-0\"", x1=65, y1=25, x2=299, y2=25),
        ReadDimension(text="28'-0\"", x1=391, y1=226, x2=404, y2=455),
    ]
    home = build_home(reading(unit="ft", rooms=rooms, openings=[], dimensions=arrows))
    xs, ys = zip(*(corner for r in home.rooms for corner in r.corners))
    assert home.sizesKnown
    assert max(xs) == pytest.approx(6.1, abs=0.3) and max(ys) == pytest.approx(8.53, abs=0.3)


def test_exact_dimension_lines_of_a_part_keep_their_scale():
    """One line for one room and one for the full depth: they agree, so the outline does not decide."""
    rooms = [room("A", 0, 0, 300, 400), room("B", 300, 0, 900, 400)]
    lines = [ReadDimension(text="3.0", x1=0, y1=-20, x2=300, y2=-20), ReadDimension(text="4.0", x1=-20, y1=0, x2=-20, y2=400)]
    home = build_home(reading(rooms=rooms, openings=[], dimensions=lines))
    assert max(x for r in home.rooms for x, _ in r.corners) == pytest.approx(9, abs=0.05)


def test_no_closed_room():
    home = build_home(reading(rooms=[], openings=[]))
    assert needs_of(home)[0].code == "closedRoom" and needs_of(home)[0].blocks and walls_of(home) == []


def test_strange_answers_do_not_crash():
    flat = room("Flat", 0, 0, 100, 0)
    cross = room("Cross", 0, 0, 300, 300, "3", "3")
    cross.corners[1], cross.corners[2] = cross.corners[2], cross.corners[1]
    far = line(-1e6, 5, 1e6, 5)
    from app.plan_reading import ReadOpening, ReadPiece, TracedReading

    opening = ReadOpening(kind="door", main_entrance=False, unsure=True, **far.model_dump())
    home = build_home(reading(rooms=[flat, cross], openings=[opening], floors=9999, unit_floor=-4))
    assert home.floors is None and home.unitFloor is None
    assert needs_of(home)[0].blocks


def test_a_corridor_between_rooms_becomes_a_passage():
    rooms = [room("Bed", 0, 0, 300, 400, "3.0", "4.0"), room("Living", 400, 0, 700, 400, "3.0", "4.0")]
    home = build_home(reading(rooms=rooms, openings=[opening("door", 300, 100, 300, 190)]))
    passages = [r for r in home.rooms if r.name == "Passage"]
    assert len(passages) == 1 and passages[0].type == "hall" and passages[0].note
    assert size(home, passages[0].id) == (1.0, 4.0)
    assert not [n for n in needs_of(home) if n.blocks]


def test_an_empty_corner_of_the_outline_stays_outside():
    rooms = [
        room("A", 0, 0, 300, 300, "3.0", "3.0"),
        room("B", 0, 300, 300, 600, "3.0", "3.0"),
        room("C", 300, 300, 600, 600, "3.0", "3.0"),
    ]
    assert len(build_home(reading(rooms=rooms, openings=[])).rooms) == 3


def test_a_thin_gap_is_a_wall_not_a_passage():
    # 20 cm between two rooms is a thick wall that the reader drew twice.
    rooms = [room("A", 0, 0, 300, 400, "3.0", "4.0"), room("B", 320, 0, 620, 400, "3.0", "4.0")]
    assert len(build_home(reading(rooms=rooms, openings=[])).rooms) == 2


def test_a_space_that_nobody_can_enter_is_a_shaft():
    rooms = [room("Bed", 0, 0, 300, 400, "3.0", "4.0"), room("Bath", 400, 0, 700, 400, "3.0", "4.0")]
    home = build_home(reading(rooms=rooms, openings=[opening("window", 400, 100, 400, 160)]))
    assert [r.name for r in home.rooms] == ["Bed", "Bath", "Shaft"]


def test_an_open_side_is_cut_to_the_rooms_that_it_joins():
    rooms = [
        room("Living", 0, 0, 300, 600, "3.0", "6.0"),
        room("Kitchen", 300, 0, 600, 300, "3.0", "3.0"),
        room("Dining", 300, 300, 600, 600, "3.0", "3.0"),
    ]
    # The right side of the living room is open. The left side has no room behind it, so it stays a wall.
    open_sides = [opening("passage", 300, 100, 300, 590), opening("passage", 0, 0, 0, 600)]
    home = build_home(reading(rooms=rooms, openings=open_sides))
    assert [(o.kind, o.x, o.y, o.width) for o in home.openings] == [("passage", 3, 2, 2), ("passage", 3, 4.5, 3)]


def test_two_rooms_that_share_floor_get_one_line():
    rooms = [room("Living", 0, 0, 500, 600, "5.0", "6.0"), room("Kitchen", 400, 0, 700, 400, "3.0", "4.0")]
    home = build_home(reading(rooms=rooms, openings=[]))
    living, kitchen = home.rooms[:2]
    assert living.corners[1][0] == kitchen.corners[0][0] and "Living" in kitchen.note


def test_a_wide_balcony_door_stays_on_its_wall():
    rooms = [
        room("Living", 0, 0, 350, 500, "3.5", "5.0"),
        room("Balcony", 0, 500, 350, 700, "3.5", "2.0"),
        room("Bed", 350, 0, 700, 500, "3.5", "5.0"),
    ]
    home = build_home(reading(rooms=rooms, openings=[opening("door", -5, 500, 360, 500)]))
    assert (home.openings[0].y, home.openings[0].width) == (5, 3.5)


def traced(walls=(), furniture=(), **changes):
    """100 pixels are 1 metre."""
    return TracedReading(**{**reading(**changes).model_dump(), "walls": list(walls), "furniture": list(furniture)})


BED = ReadPiece(kind="doubleBed", x=90, y=200, width=160, depth=200, turn=270)


def test_drawn_walls_keep_their_place_and_thickness():
    rooms = [room("Bed", 0, 0, 300, 400, "3.0", "4.0"), room("Living", 320, 0, 620, 400, "3.0", "4.0")]
    # A wall between the rooms, one below them, and one of the next home.
    walls = [line(300, 0, 320, 250), line(0, 400, 620, 420), line(0, 700, 620, 720)]
    home = build_home(traced(walls, [BED], rooms=rooms, openings=[]))
    between, below = home.wallBlocks
    assert (between.x2 - between.x1, between.y2) == (pytest.approx(0.2, abs=0.01), pytest.approx(2.5, abs=0.01))
    assert below.y1 == pytest.approx(4, abs=0.01) and below.y2 == pytest.approx(4.2, abs=0.01)
    bed = home.furniture[0]
    assert (bed.kind, bed.turn, bed.y) == ("doubleBed", 270, 2) and bed.width == pytest.approx(1.6)


def test_a_cut_in_the_outline_is_not_a_passage():
    rooms = [
        room("Bed", 0, 0, 300, 600, "3.0", "6.0"),
        room("Bath", 300, 300, 500, 600, "2.0", "3.0"),
        room("Kitchen", 500, 0, 800, 600, "3.0", "6.0"),
    ]
    cut = traced([line(300, 290, 500, 300)], rooms=rooms, openings=[])
    assert len(build_home(cut).rooms) == 3
    # The same space with a wall in front of it is inside the home.
    closed = traced([line(300, 0, 500, 15)], rooms=rooms, openings=[])
    assert len(build_home(closed).rooms) == 4


def test_a_new_size_moves_the_drawn_walls_and_the_furniture():
    rooms = [room("Bed", 0, 0, 300, 400, "3.0", "4.0"), room("Living", 300, 0, 600, 400, "3.0", "4.0")]
    sofa = ReadPiece(kind="sofa", x=550, y=200, width=200, depth=90, turn=90)
    home = build_home(traced([line(600, 0, 620, 400)], [sofa], rooms=rooms, openings=[]))
    wider = resize_room(home, "room-1", 4.0, None)
    assert wider.wallBlocks[0].x1 == pytest.approx(7, abs=0.01) and wider.furniture[0].x == pytest.approx(6.5, abs=0.01)
    double = set_known_size(home, "room-1", 0, 6.0)
    assert double.wallBlocks[0].x2 == pytest.approx(12.4, abs=0.02) and double.furniture[0].width == pytest.approx(4)


# The reader traced a strip, thinner than a wall, from the living room down to the balcony, and
# stopped the room too high.
def tail_reading(depth):
    living = room("Living", 0, 0, 360, 300, "3.6", depth)
    strip = [(0, 0), (360, 0), (360, 300), (18, 300), (18, 420), (0, 420)]
    living = living.model_copy(update={"corners": [living.corners[0].model_copy(update={"x": x, "y": y}) for x, y in strip]})
    return reading(rooms=[living, room("Balcony", 0, 420, 360, 540, "3.6", "1.2")], openings=[], dimensions=[])


def test_a_thin_tail_is_removed_and_the_room_gets_the_nameless_space():
    home = build_home(tail_reading("4.2"))
    assert [r.name for r in home.rooms] == ["Living", "Balcony"]
    assert size(home, "room-1") == (3.6, 4.2)
    assert not [n for n in needs_of(home) if n.code == "closedRoom"]


def test_a_nameless_space_stays_when_it_is_not_the_missing_part():
    home = build_home(tail_reading("2.0"))
    assert [r.name for r in home.rooms] == ["Living", "Balcony", "Shaft"]  # no door, so not "Passage"
    assert not [n for n in needs_of(home) if n.code == "closedRoom"]


def test_a_new_size_removes_the_tail_of_a_saved_room():
    home = build_home(reading())
    first, *others = home.rooms
    (left, top), (right, _), (_, bottom), _ = first.corners
    tail = [(left, top), (right, top), (right, bottom), (left, bottom), (left, bottom + 1)]
    saved = home.model_copy(update={"rooms": [first.model_copy(update={"corners": tail}), *others]})
    assert [n for n in needs_of(saved) if n.code == "closedRoom"]
    after = resize_room(saved, first.id, None, 4.5)
    assert size(after, first.id) == (3.6, 4.5)
    assert not [n for n in needs_of(after) if n.code == "closedRoom"]
