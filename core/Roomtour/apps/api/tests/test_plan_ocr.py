"""The text of a picture: small text, text that runs up or down, and names with wrong letters."""

import pytest
from PIL import Image, ImageDraw, ImageFont

from app import plan_ocr, plan_rules
from app.plan_ocr import repaired
from app.plan_rules import Word, labels_of


@pytest.mark.parametrize(
    ("seen", "name"),
    [
        ("TOALET", "TOILET"), ("WESH", "WASH"), ("BALCOSY", "BALCONY"), ("BED BOCM", "BEDROOM"), ("OFFICE", "OFFICE"), ("BEDROOMT", "BEDROOM 1"),
        ("BEDR0OM 2", "BEDROOM 2"), ("VESTIBELE", "VESTIBULE"), ("PERSUNAL FEYER", "PERSONAL FOYER"), ("DRKMANG R30M", "DRAWING ROOM"),
        ("LIVING AND BINDING", "LIVING AND DINING"), ("ITCHEN/DONING", "KITCHEN / DINING"), ("PASSASE", "PASSAGE"),
        # Right already, or a name that we do not have in the list.
        ("Att. Toilet", "Att. Toilet"), ("STORE", "STORE"), ("12'0\" x 10'0\"", "12'0\" x 10'0\""), ("Schlafen", "Schlafen"), ("Salón", "Salón"),
        ("BEDRM-II", "BEDRM-II"), ("302", "302"), ("Cuisine", "Cuisine"), ("BLOCK B | 4BHK", "BLOCK B | 4BHK"), ("LIFT", "LIFT"),
    ],
)  # fmt: skip
def test_a_name_with_wrong_letters(seen, name):
    assert repaired(seen) == name


def picture(turn: int, size: int) -> Image.Image:
    font = ImageFont.load_default(size)
    text = Image.new("RGB", (size * 12, size * 4), "white")
    ImageDraw.Draw(text).text((size, size // 2), "BEDROOM\n12'0\" X 10'0\"", fill="black", font=font)
    page = Image.new("RGB", (700, 700), "white")
    page.paste(text.rotate(90 * turn, expand=True), (200, 200))
    return page


@pytest.mark.parametrize("turn", [0, 1, -1])
def test_text_that_runs_up_or_down(turn):
    labels = labels_of(plan_ocr.read_words(picture(turn, 24)))
    assert [(label.name, label.width_text, label.depth_text) for label in labels] == [("BEDROOM", "12'0\"", "10'0\"")]


def test_a_small_picture_keeps_its_own_pixels():
    words = plan_ocr.read_words(picture(0, 12))
    assert any("BEDROOM" in word.text for word in words)
    assert all(195 < word.x1 < 330 and 195 < word.y1 < 260 for word in words)


def word(text: str, x: float, y: float) -> Word:
    return Word(text=text, x1=x, y1=y, x2=x + 7 * len(text), y2=y + 10)


def test_two_rooms_above_each_other_are_not_one_name():
    labels = plan_rules.labels_of([word("POOJA", 100, 78), word("KITCHEN", 96, 90), word("7'3\" X 13'4\"", 90, 102)])
    assert [label.name for label in labels] == ["KITCHEN"]
    labels = plan_rules.labels_of([word("MASTER", 100, 78), word("BEDROOM", 96, 90), word("12'0\" X 13'4\"", 90, 102)])
    assert [label.name for label in labels] == ["MASTER BEDROOM"]


def test_the_circle_of_a_table_is_no_letter():
    page = picture(0, 24)
    ImageDraw.Draw(page).ellipse((100, 235, 124, 259), outline="black", width=3)
    assert not [word.text for word in plan_ocr.read_words(page) if word.text in ("O", "0", "o")]


def test_all_text_that_runs_up_or_down_has_one_direction(monkeypatch):
    """A size can look right upside down: 4'0" X 5'0" becomes .0.5 X .0.4."""
    up, down = ("STORE", "4'0\" X 5'0\""), ("3HOLS", ".0.5 X .0.4")
    assert plan_ocr.one_direction([(down[0], 0.4, up[0], 0.99), (down[1], 0.8, up[1], 0.7)]) == (1, list(up))
    assert plan_ocr.one_direction([(up[0], 0.99, down[0], 0.4), (up[1], 0.7, down[1], 0.8)]) == (-1, list(up))
