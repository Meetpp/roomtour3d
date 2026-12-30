"""A plan that somebody drew with a pen, in a photo. We draw one here: thin walls that lean, on brown paper."""

import numpy as np
import pytest
from PIL import Image, ImageDraw

from app import plan_drawing, plan_ocr, plan_sketch, plan_workflow
from app.models import Plan
from app.plan_geometry import build_home
from app.plan_rules import Word

PAPER, PEN = (178, 168, 150), (35, 32, 60)


def _word(text: str, x: float, y: float, turn: int = 0) -> Word:
    return Word(text=text, x1=x - 9 * len(text), y1=y - 14, x2=x + 9 * len(text), y2=y + 14, turn=turn)


def _sketch() -> tuple[Image.Image, list[Word]]:
    """Bedroom and bath above, a space without a name below. The bath is drawn much wider than its written size."""
    image = Image.new("RGB", (1400, 1200), PAPER)
    shade = np.asarray(image).astype(float) * np.linspace(1, 0.75, 1400)[None, :, None]  # a shadow on the right
    noise = np.random.default_rng(1).normal(0, 4, (1200, 1400, 1))
    image = Image.fromarray(np.clip(shade + noise, 0, 255).astype(np.uint8))
    draw = ImageDraw.Draw(image)

    def pen(*points: tuple[int, int]) -> None:
        draw.line(points, PEN, 5)

    pen((200, 212), (420, 206))  # the wall above leans, with a window
    draw.rectangle((420, 180, 560, 232), outline=PEN, width=4)
    pen((420, 206), (560, 206))
    pen((560, 206), (1200, 192))
    pen((200, 212), (208, 560), (196, 1000))
    pen((1200, 192), (1206, 1010))
    pen((196, 1000), (560, 1006))
    pen((690, 1008), (1206, 1010))  # after the entrance
    pen((720, 202), (728, 560))
    pen((206, 562), (480, 560))
    pen((600, 556), (860, 560))
    pen((980, 562), (1204, 556))
    for x, y in ((600, 556), (980, 562), (690, 1008)):  # the leaves of the doors, and their arcs
        pen((x, y), (x, y - 118))
        draw.arc((x - 120, y - 120, x + 120, y + 120), 180, 270, PEN, 4)
    pen((210, 100), (1190, 90))  # a dimension line
    words = [
        _word("Bedroom", 440, 300), _word("4.0m x 3.0m", 440, 350),
        _word("Bath", 950, 300), _word("2.0m x 3.0m", 950, 350), _word("Entrance", 620, 1060),
    ]  # fmt: skip
    return image, words


def test_a_sketch_is_only_found_as_a_sketch():
    image, words = _sketch()
    assert not plan_drawing.find_on_page(image, words, 1).plans
    assert len(plan_drawing.find_sketch(image, words, 1).plans) == 1


def test_the_rooms_have_their_written_sizes_and_not_the_drawn_ones():
    home = build_home(plan_drawing.read_photo(*_sketch()))
    assert home.sizesKnown
    rooms = {room.name: room for room in home.rooms}
    assert set(rooms) == {"Bedroom", "Bath", "Living room"}
    for name, wide, deep in (("Bedroom", 4, 3), ("Bath", 2, 3)):
        (x1, y1), (x2, y2) = np.min(rooms[name].corners, axis=0), np.max(rooms[name].corners, axis=0)
        assert (x2 - x1, y2 - y1) == pytest.approx((wide, deep), abs=0.25)
    kinds = [opening.kind for opening in home.openings]
    assert (kinds.count("door"), kinds.count("window")) == (3, 1)
    assert sum(opening.main for opening in home.openings) == 1


def test_a_photo_without_room_names_is_no_sketch():
    image, _ = _sketch()
    assert not plan_drawing.find_sketch(image, [], 1).plans
    noise = np.random.default_rng(2).integers(0, 255, (900, 1200, 3), np.uint8)
    words = [_word("Bedroom", 300, 300), _word("Kitchen", 800, 600)]
    assert not plan_drawing.find_sketch(Image.fromarray(noise), words, 1).plans
    assert not plan_drawing.find_sketch(Image.new("RGB", (900, 900), PAPER), words, 1).plans


def test_two_sizes_in_one_text_and_a_lost_point():
    texts = [word.text for word in plan_sketch.written([_word("1.8m×3.5m3.9m×35m", 500, 100)])]
    assert texts == ["1.8m×3.5m", "3.9m×3.5m"]
    # A real size of two digits stays.
    assert plan_sketch.written([_word("12m x 15m", 500, 100)])[0].text == "12m x 15m"


def test_which_side_of_a_photo_is_up():
    names = ["Bedroom", "Bath", "Kitchen", "3.8m x 3.5m"]
    for turn in (1, -1, 0):
        assert plan_ocr.sideways([_word(name, 100, 100, turn) for name in names]) == turn
    # Only one narrow room has a turned name.
    assert plan_ocr.sideways([_word("Balcony", 100, 100, 1), *(_word(name, 100, 100) for name in names)]) == 0


def test_a_second_upload_of_a_sideways_photo_is_turned_too(monkeypatch):
    """The texts are saved for each file. The saved ones must belong to the turned picture, and never to the original."""
    saved = {}
    monkeypatch.setattr(plan_workflow, "_saved", lambda key, answer: saved.get(key))
    monkeypatch.setattr(plan_workflow, "_save", saved.__setitem__)

    def read(page):
        turn = 1 if page.width > page.height else 0
        return [_word(name, 100, 100, turn) for name in ("Bedroom", "Bath", "Kitchen")]

    monkeypatch.setattr(plan_ocr, "read_words", read)
    plan, photo = Plan(id="p", file_hash="h"), Image.new("RGB", (400, 200))
    for _ in range(2):
        page = plan_workflow._upright(plan, photo)
        assert page.size == (200, 400)
        assert {word.turn for word in plan_workflow._seen(plan, 1, page)} == {0}
