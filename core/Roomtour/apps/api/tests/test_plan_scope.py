"""Unit or floor: the texts of a plan decide it."""

import pytest

from app.plan_geometry import _closed, _valid, as_floor, build_home
from app.plan_rules import Word
from app.plan_scope import fits, kind_of, texts_in
from app.plan_workflow import Choice, _of_scope, _without_pictures
from tests.plan_samples import reading


@pytest.mark.parametrize(
    "texts, label, kind",
    [
        (["LIVING ROOM", "KITCHEN", "BEDROOM 1", "BEDROOM 2", "TOILET", "3000 X 1200"], "Unit Plan", "unit"),
        (["BEDROOM", "LIFT", "KITCHEN"], "Penthouse", "unit"),
        (["101", "102", "103", "104", "LIFT", "UP", "DN"], "Floor Plan", "floor"),
        (["1201", "1202", "1303", "1304", "LIFT"], "", "floor"),
        (["LIVING", "KITCHEN", "BED", "LIVING", "KITCHEN", "BED"], "", "floor"),
        (["Shop 1", "Shop 2"], "", "floor"),
        # Sizes in millimetres are not the numbers of units.
        (["BEDROOM", "3600", "3000", "1200", "900"], "", "unit"),
        # The sentences beside the plan are no second kitchen and no second living room.
        (["LIVING / DINING", "KITCHEN", "BEDROOM 1", "FOYER", "living area secluded.", "Smartly designed kitchen with"], "Type D1", "unit"),
        (["Living", "Kitchen", "Bedroom", "dining and living with", "kitchen for your family"], "", "unit"),
        ([], "Typical 1st to 11th floor plan", "floor"),
        ([], "Block C Type A Unit Plan", "unit"),
        ([], "Plan on page 3", None),
    ],
)
def test_kind(texts, label, kind):
    assert kind_of(texts, label) == kind


def test_texts_of_one_box():
    words = [Word(text=t, x1=x, y1=10, x2=x + 20, y2=20) for t, x in (("LIFT", 10), ("KITCHEN", 200))]
    assert texts_in(words, (0, 0, 100, 100)) == ["LIFT"]


def choice(kind, label="Plan", texts=5) -> Choice:
    item = Choice(page=1, label=label, box=(0, 0, 1, 1), kind=kind)
    item._texts = texts
    return item


def test_scope_selects_the_plans():
    plans = [{"kind": kind} for kind in ("floor", "unit", None)]
    assert _of_scope(plans, "unit") == [{"kind": "unit"}, {"kind": None}]
    assert _of_scope(plans, "floor") == _of_scope(plans, "building") == [{"kind": "floor"}, {"kind": None}]
    assert _of_scope(plans, None) == plans
    assert _of_scope(plans[:1], "unit") == plans[:1]
    assert fits(None, "unit") and not fits("floor", "unit")


def test_a_picture_is_not_a_plan():
    plans = [choice("unit"), choice("unit"), choice(None, "Plan on page 3", 0)]
    assert _without_pictures(plans) == plans[:2]
    # A file with names drawn as shapes has no texts at all.
    scans = [choice(None, f"Plan on page {n}", 0) for n in (1, 2)]
    assert _without_pictures(scans) == scans


def test_a_spike_in_a_wall_closes():
    corners = [(0, 0), (4, 0), (4, 2), (4, 1), (6, 1), (6, 5), (0, 5)]
    assert len(_closed(corners)) >= 4 and _closed([(0, 0), (4, 0), (4, 4), (0, 4)]) == [(0, 0), (4, 0), (4, 4), (0, 4)]
    home = build_home(reading())
    spiked = home.rooms[0].model_copy(update={"corners": corners})
    assert not _valid(spiked) and _valid(spiked.model_copy(update={"corners": _closed(corners)}))
    assert len(as_floor(home.model_copy(update={"rooms": [spiked, *home.rooms]})).rooms) == len(home.rooms)
