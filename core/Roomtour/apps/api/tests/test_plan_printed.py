"""The sizes that a plan prints decide, also with advertising beside the plan and with the reading of an AI."""

import pytest

from app import plan_ai, plan_workflow
from app.plan_drawing import prints_sizes
from app.plan_geometry import build_home
from app.plan_reading import TracedReading
from app.plan_rules import Word, labels_of, names_alone, room_names, with_printed_sizes
from app.plan_workflow import Choice
from tests.plan_samples import opening, reading, room

ROOMS = [("UTILITY ROOM", 200, 150, "2400 x 3100", "7'-10\" x 10'-2\""), ("BALCONY", 500, 150, "2650 x 1600", "8'-8\" x 5'-3\""),
         ("KITCHEN", 200, 450, "2500 x 3700", "8'-2\" x 12'-2\""), ("BALCONY", 500, 450, "3600 x 1100", "11'-10\" x 3'-7\"")]  # fmt: skip
SENTENCES = ["Smartly designed kitchen with", "an integrated multi-utility balcony", "living area secluded.", "Well-planned bathrooms",
             "and sliding doors for entryway privacy.", "access to the powder room."]  # fmt: skip


def word(text: str, x: float, y: float) -> Word:
    return Word(text=text, x1=x - 4 * len(text), y1=y - 7, x2=x + 4 * len(text), y2=y + 7, turn=0)


def words(sentences=()) -> list[Word]:
    rows = [word(text, x, y + 16 * n) for name, x, y, *sizes in ROOMS for n, text in enumerate((name, *sizes))]
    return rows + [word(text, 900, 100 + 90 * n) for n, text in enumerate(sentences)]


def side(home, name) -> tuple[float, float]:
    xs, ys = zip(*next(r for r in home.rooms if r.name == name).corners, strict=True)
    return pytest.approx((max(xs) - min(xs), max(ys) - min(ys)), abs=0.06)


def of_ai(*texts) -> TracedReading:
    """The rooms of an AI. The door gives a wrong scale when no size is clear."""
    places = [("Utility Room", 100, 100, 340, 410), ("BALCONY", 360, 100, 625, 260), ("KITCHEN", 100, 430, 350, 800), ("BALCONY", 370, 430, 730, 540)]
    rooms = [room(*place, *(texts or (None, None))) for place in places]
    return TracedReading(**reading(rooms=rooms, openings=[opening("door", 200, 420, 245, 420)], unit=None).model_dump())


def test_sentences_beside_the_plan_are_not_rooms():
    names = [name for name, *_ in ROOMS]
    assert room_names(names + SENTENCES) == names
    assert room_names(["Living room", "Master Bedroom", "BED RM.", "Kitchen"]) == ["Living room", "Master Bedroom", "BED RM.", "Kitchen"]


def test_sentences_do_not_hide_the_printed_sizes():
    assert prints_sizes(words()) and prints_sizes(words(SENTENCES))
    # A sentence is also no room of its own.
    assert names_alone(words(SENTENCES), labels_of(words())) == []
    assert [one.name for one in names_alone(words([*SENTENCES, "FOYER"]), labels_of(words()))] == ["FOYER"]
    # Real rooms without a size still count: then the walls tell more.
    assert not prints_sizes(words(["BEDROOM 1", "BEDROOM 2", "TOILET 1", "TOILET 2", "FOYER", "STORE"]))


@pytest.mark.parametrize("texts", [(), ("?", "?"), ("4.80", "4.00")])
def test_the_file_corrects_the_sizes_of_an_ai(texts):
    got = of_ai(*texts)
    assert side(build_home(got), "Utility Room") != (2.4, 3.1)
    with_printed_sizes(got, words())
    home = build_home(got)
    assert home.sizesKnown and side(home, "Utility Room") == (2.39, 3.1) and side(home, "KITCHEN") == (2.49, 3.71)
    # Two rooms with one name: each gets the size that is printed in it.
    assert [r.width_text for r in got.rooms if r.name == "BALCONY"] == ["8'8\"", "11'10\""]


def test_a_name_that_the_ai_wrote_in_its_own_way():
    got = of_ai()
    got.rooms[0].name = "Utility"
    with_printed_sizes(got, words())
    assert (got.rooms[0].width_text, got.rooms[0].depth_text) == ("7'10\"", "10'2\"")


def test_no_text_in_the_file_changes_nothing():
    got = of_ai("2400", "3100")
    with_printed_sizes(got, [])
    assert got == of_ai("2400", "3100")


@pytest.mark.parametrize(("printed", "slow"), [(True, False), (False, True)])
def test_a_picture_is_searched_for_sizes_only_when_the_file_has_no_text(monkeypatch, printed, slow):
    from PIL import Image

    page, seen = Image.new("RGB", (1000, 1000)), []
    monkeypatch.setattr(plan_ai, "read_plan", lambda *_: of_ai())
    monkeypatch.setattr(plan_workflow, "_printed", lambda *_: words() if printed else [])
    monkeypatch.setattr(plan_workflow, "_seen", lambda *_: seen.append(1) or words())
    got = plan_workflow._read_with_ai(None, None, Choice(page=1, label="A", box=(0, 0, 1, 1)), page, page, 0)
    assert build_home(got).sizesKnown and bool(seen) == slow
