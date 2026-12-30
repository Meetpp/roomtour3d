"""The reader without AI. The plan is a small PDF that we draw here: 1 metre is 40 points."""

import io
import tracemalloc

import numpy as np
import pypdfium2 as pdfium
import pytest
from PIL import Image

from app.config import settings
from app.plan_files import pdf_words
from app.plan_rules import Box, Gaps, Label, Space, Word, labels_of, read_plan, room_around, size_in, type_of
from tests.test_plans import added, asha, picture  # noqa: F401

M = 40
HIGH = 600
# Name, left, top, width, depth in metres. The walls are between them.
ROOMS = [
    ("LIVING", 0, 0, 5, 4), ("KITCHEN", 5.1, 0, 3, 4), ("BEDROOM", 0, 4.1, 4, 3.5),
    ("TOILET", 4.1, 4.1, 2, 3.5), ("STORE", 6.2, 4.1, 1.9, 3.5),
]  # fmt: skip
# On the wall between two rooms: left, top, right, bottom in metres.
DOORS = [(5, 1, 5.1, 1.9), (1, 4, 1.9, 4.1), (4.4, 4, 5.2, 4.1)]


def plan_page(*lefts: float) -> str:
    """One home for each left side, in points."""
    out = []

    def box(colour, x1, y1, x2, y2):
        out.append(f"{colour} rg {x1:.1f} {HIGH - y2:.1f} {x2 - x1:.1f} {y2 - y1:.1f} re f")

    for number, left in enumerate(lefts):
        top = 60
        box("0.35 0.25 0.2", left - 4, top - 4, left + 8.1 * M + 4, top + 7.6 * M + 4)
        for name, x, y, w, d in ROOMS:
            box("1 1 1", left + x * M, top + y * M, left + (x + w) * M, top + (y + d) * M)
            text_x, text_y = left + (x + w / 2) * M - 20, HIGH - top - (y + d / 2) * M
            out.append(f"0 g BT /F 7 Tf {text_x} {text_y + 4} Td ({name}) Tj 0 -8 Td ({w:.2f} x {d:.2f} m) Tj ET")
        for x1, y1, x2, y2 in DOORS:
            box("1 1 1", left + x1 * M, top + y1 * M, left + x2 * M, top + y2 * M)
        out.append(f"0 g BT /F 18 Tf {left + 60} {HIGH - 420} Td (Type {'AB'[number]} Home) Tj ET")
    return "\n".join(out)


def pdf_of(*pages: str) -> bytes:
    kids = " ".join(f"{4 + 2 * n} 0 R" for n in range(len(pages)))
    parts = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    for n, page in enumerate(pages):
        parts.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 900 {HIGH}] /Contents {5 + 2 * n} 0 R "
            "/Resources << /Font << /F 3 0 R >> >> >>"
        )
        parts.append(f"<< /Length {len(page)} >>\nstream\n{page}\nendstream")
    body = "%PDF-1.4\n" + "".join(f"{n} 0 obj\n{part}\nendobj\n" for n, part in enumerate(parts, start=1))
    return (body + "trailer << /Root 1 0 R >>\n%%EOF").encode()


@pytest.fixture(autouse=True)
def rules(monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "files_dir", str(tmp_path))
    monkeypatch.setattr(settings, "s3_bucket_name", None)


def sizes(plan) -> dict:
    result = {}
    for room in plan["home"]["rooms"]:
        xs, ys = zip(*room["corners"], strict=True)
        result[room["name"]] = (round(max(xs) - min(xs), 1), round(max(ys) - min(ys), 1))
    return result


EXPECTED = {name: (w, d) for name, _, _, w, d in ROOMS}


def near(found: dict) -> bool:
    return found.keys() == EXPECTED.keys() and all(
        abs(found[name][side] - EXPECTED[name][side]) <= 0.15 for name in EXPECTED for side in (0, 1)
    )


def test_reads_a_pdf_without_ai(asha):  # noqa: F811
    plan = added(asha, pdf_of("", plan_page(200)))
    assert plan["status"] == "check", plan["message"]
    assert [(c["page"], c["label"]) for c in plan["choices"]] == [(2, "Type A Home")]
    assert near(sizes(plan)), sizes(plan)
    assert [o["kind"] for o in plan["home"]["openings"]] == ["door"] * 3
    assert plan["home"]["unit"] == "m" and plan["home"]["sizesKnown"]
    assert {r["name"]: r["type"] for r in plan["home"]["rooms"]}["TOILET"] == "toilet"
    assert not [need for need in plan["needs"] if need["blocks"]]


def test_two_homes_on_a_page(asha):  # noqa: F811
    plan = added(asha, pdf_of(plan_page(60, 500)))
    assert [c["label"] for c in plan["choices"]] == ["Type A Home", "Type B Home"] and plan["home"] is None
    assert asha.post(f"/plans/{plan['id']}/read", json={"choice": 1}).status_code == 202
    plan = asha.get(f"/plans/{plan['id']}").json()
    assert plan["choice"] == 1 and near(sizes(plan)), sizes(plan)


def test_reads_a_picture_with_ocr(asha):  # noqa: F811
    page = pdfium.PdfDocument(pdf_of(plan_page(200)))[0].render(scale=3).to_pil()
    out = io.BytesIO()
    page.save(out, "JPEG", quality=80)
    plan = added(asha, out.getvalue())
    assert plan["status"] == "check" and plan["isPhoto"], plan["message"]
    assert near(sizes(plan)), sizes(plan)


def test_a_file_without_a_plan_says_why(asha):  # noqa: F811
    plan = added(asha, picture())
    assert plan["status"] == "failed" and "no floor plan" in plan["message"]


@pytest.mark.parametrize(
    ("text", "feet_plan", "width", "depth"),
    [
        ("12'0\" X 16'0''", False, 3.66, 4.88), ("11’-10” x 13’-1”", False, 3.61, 3.99), ("12' x 10'", False, 3.66, 3.05),
        ("3.60 x 4.20", False, 3.6, 4.2), ("3,60 m x 4,20 m", False, 3.6, 4.2), ("3600 x 4200", False, 3.6, 4.2),
        ("360 × 420 cm", False, 3.6, 4.2), ("110°X180°", True, 3.35, 5.49), ("5'5\"X80\"", True, 1.65, 2.44),
        ("510 x 66", True, 1.78, 1.98), ("6'10* X 5'0\"", True, 2.08, 1.52), ("110*X4'6\"", True, 3.35, 1.37),
        ("310°X410", True, 1.17, 1.47), ("9'0\" X 210", True, 2.74, 6.4),
    ],
)  # fmt: skip
def test_printed_sizes(text, feet_plan, width, depth):
    found = size_in(text, feet_plan)
    assert found and (round(found[2], 2), round(found[3], 2)) == (width, depth)


@pytest.mark.parametrize("text", ["BEDROOM", "102 101", "10 x 12", "2 x 4", "A4 210", "12'99\" x 10'0\"", "0 x 0", "x"])
def test_texts_that_are_not_a_size(text):
    found = size_in(text, False)
    assert found is None or text == "2 x 4"


def test_the_name_is_above_the_size():
    def word(text, y):
        return Word(text=text, x1=0, y1=y, x2=60, y2=y + 10)

    labels = labels_of([word("KITCHEN &", 0), word("DINING", 13), word("11'0\" X 18'0\"", 26), word("Block A", 200)])
    assert [(label.name, label.unsure) for label in labels] == [("KITCHEN & DINING", False)]
    assert type_of("Kitchen & Dining") == "kitchen" and type_of("Master Bedroom") == "mainBedroom" and type_of("X") == "other"


def test_a_size_that_cannot_be_right_is_no_size():
    rooms = [("BEDROOM", "11'0\" X 12'0\""), ("KITCHEN", "8'0\" X 10'0\""), ("STORE", "31'0\" X 4'10\""), ("STORE", "21'0\" X 4'10\""),
             ("UTILITY", "60'0\" X 56'0\"")]
    words = [
        Word(text=text, x1=200 * n, y1=14 * line, x2=200 * n + 80, y2=14 * line + 10)
        for n, room in enumerate(rooms) for line, text in enumerate(room)
    ]  # fmt: skip
    assert [label.name for label in labels_of(words)] == ["BEDROOM", "KITCHEN"]


def test_a_side_longer_than_the_home_lost_its_marks():
    """The reader takes 6'6" for 66'. One such side stretches the full home, because it sets the scale."""

    def sizes(*pairs):
        words = []
        for n, (name, size) in enumerate(pairs):
            words += [Word(text=name, x1=300 * n, y1=0, x2=300 * n + 60, y2=10), Word(text=size, x1=300 * n, y1=12, x2=300 * n + 60, y2=22)]
        return {label.name: (label.width_text, label.depth_text) for label in labels_of(words)}

    home = [("BEDROOM", "12'0\" X 18'0\""), ("KITCHEN", "10'0\" X 9'0\""), ("LIVING", "19'0\" X 14'0\"")]
    assert sizes(*home, ("LIFT", "66' X 6'6\""), ("ENTRANCE", "5'3\" X 77'"))["LIFT"] == ("6'6\"", "6'6\"")
    assert sizes(*home, ("LIFT", "66' X 6'6\""), ("ENTRANCE", "5'3\" X 77'"))["ENTRANCE"] == ("5'3\"", "7'7\"")
    # A size that cannot be right does not make the other one look usual.
    assert sizes(*home, ("LIFT", "66' X 6'6\""), ("FOYER", "99' X 60'"))["LIFT"] == ("6'6\"", "6'6\"")
    assert sizes(*home, ("BALCONY", "40'0\" X 4'0\""))["BALCONY"] == ("40'0\"", "4'0\"")


def test_a_room_without_a_size_gets_the_space_between_its_walls(asha):  # noqa: F811
    page = plan_page(200).replace("(1.90 x 3.50 m)", "( )").replace("(3.00 x 4.00 m)", "(unreadable)")
    plan = added(asha, pdf_of(page))
    assert plan["status"] == "check", plan["message"]
    assert near(sizes(plan)), sizes(plan)
    assert [o["kind"] for o in plan["home"]["openings"]] == ["door"] * 3


def test_a_size_in_metres_and_in_feet_is_one_room():
    lines = ["BEDROOM", "3700 x 3355", "12'2\" x 11'0\""]
    words = [Word(text=text, x1=0, y1=15 * n, x2=80, y2=15 * n + 10) for n, text in enumerate(lines)]
    assert [(label.name, label.width_text) for label in labels_of(words)] == [("BEDROOM", "12'2\"")]


@pytest.mark.parametrize(("matrix", "turn"), [("0 1 -1 0 300 200", 1), ("0 -1 1 0 300 400", -1)])
def test_vertical_text(matrix, turn):
    page = f"0 g BT /F 7 Tf {matrix} Tm (UTILITY) Tj 0 -8 Td (1.65 x 2.05 m) Tj ET"
    words = [
        Word(text=text, x1=a * 900, y1=b * HIGH, x2=c * 900, y2=d * HIGH, turn=way)
        for text, a, b, c, d, way in pdf_words(pdf_of(page))[0]
    ]
    assert {word.turn for word in words} == {turn}
    (label,) = labels_of(words)
    assert (label.name, label.width, label.depth) == ("UTILITY", 1.65, 2.05)
    assert abs(label.x - 300) < 12 and abs(label.y - 300) < 110


def test_a_floor_with_many_homes_shares_its_title(asha):  # noqa: F811
    page = plan_page(60, 500).replace("(Type A Home)", "(Typical floor plan)").replace("(Type B Home)", "( )")
    plan = added(asha, pdf_of(page))
    assert [c["label"] for c in plan["choices"]] == ["Typical floor plan, plan 1", "Typical floor plan, plan 2"]


def test_pages_full_of_text_need_no_ocr(asha, monkeypatch):  # noqa: F811
    monkeypatch.setattr("app.plan_ocr.read_words", lambda image: pytest.fail("OCR is slow"))
    rows = " ".join(f"1 0 0 1 40 {560 - 12 * n} Tm (The wall tiles of the bath and the floor) Tj" for n in range(20))
    plan = added(asha, pdf_of(f"0 g BT /F 7 Tf {rows} ET"))
    assert plan["status"] == "failed" and "no floor plan" in plan["message"]


@pytest.mark.parametrize(("lines", "window"), [((-14, 7, 14), True), ((-14, 14), False), ((), False)])
def test_a_window_in_a_thick_wall(lines, window):
    """1 pixel is 1 cm. The lines are the distances from the middle of the wall."""
    light = np.full((300, 200), 255, np.uint8)
    for line in lines:
        light[:, 100 + line] = 0
    gaps = Gaps(np.zeros(light.shape, bool), Image.fromarray(light), scale=100)
    assert gaps.is_window(True, 100, (50, 250)) is window


def test_a_damaged_page_gives_no_words():
    assert pdf_words(pdf_of("")) == [[]]


def test_the_sizes_of_a_turned_plan_are_turned_too():
    """All text runs down, so what the plan calls the width goes from top to bottom in the picture."""
    rooms = [("BEDROOM", 100), ("KITCHEN", 300)]
    words = [Word(text=name, x1=x, y1=100, x2=x + 10, y2=160, turn=-1) for name, x in rooms]
    words += [Word(text="3.00 x 5.00 m", x1=x - 13, y1=90, x2=x - 3, y2=170, turn=-1) for _, x in rooms]
    assert [(label.name, label.width, label.depth, label.width_text) for label in labels_of(words)] == [
        (name, 5, 3, "5.00 m") for name, _ in rooms
    ]


def test_a_gap_in_an_outer_wall_is_a_window():
    """Many plans draw a window only as a light line, so the wall has a gap there. Only the entrance is a door."""
    page = plan_page(100).replace("0 g BT /F 18", "1 1 1 rg {} re f 1 1 1 rg {} re f 1 1 1 rg {} re f 0 g BT /F 18".format(
        f"{100 + 1.5 * M} {HIGH - 60 - 7.6 * M - 5} {1.8 * M} {0.1 * M + 5}",  # the bedroom, 1.8 m
        f"{100 + 4.8 * M} {HIGH - 60 - 7.6 * M - 5} {0.7 * M} {0.1 * M + 5}",  # the toilet, 0.7 m
        f"{100 - 5} {HIGH - 60 - 2 * M} 5.5 {1 * M}",  # the living room, 1 m
    ))
    image = pdfium.PdfDocument(pdf_of(page))[0].render(scale=2).to_pil()
    words = [
        Word(text=text, x1=a * image.width, y1=b * image.height, x2=c * image.width, y2=d * image.height, turn=turn)
        for text, a, b, c, d, turn in pdf_words(pdf_of(page))[0]
    ]
    reading = read_plan(image, words)
    bottom = 2 * (60 + 7.6 * M)
    low = sorted((min(o.x1, o.x2), o.kind) for o in reading.openings if min(o.y1, o.y2) > bottom - 20)
    assert [kind for _, kind in low] == ["window", "window"]
    assert [o.kind for o in reading.openings if max(o.x1, o.x2) < 2 * 100 + 10] == ["door"]


def test_a_bedroom_with_no_outer_wall_has_a_window_there():
    """The glass goes over the full width of the room, and the plan draws only a light line."""
    page = plan_page(100).replace(
        "0 g BT /F 18", f"1 1 1 rg {100 - 6} {HIGH - 60 - 7.6 * M - 6} {4 * M + 6} {0.1 * M + 6} re f 0 g BT /F 18"
    )
    image = pdfium.PdfDocument(pdf_of(page))[0].render(scale=2).to_pil()
    words = [
        Word(text=text, x1=a * image.width, y1=b * image.height, x2=c * image.width, y2=d * image.height, turn=turn)
        for text, a, b, c, d, turn in pdf_words(pdf_of(page))[0]
    ]
    bottom = 2 * (60 + 7.6 * M)
    low = [o for o in read_plan(image, words).openings if min(o.y1, o.y2) > bottom - 20]
    assert [o.kind for o in low] == ["window"] and abs(low[0].x2 - low[0].x1) > 2 * 3 * M


def test_light_grey_walls_beside_a_dark_green_strip():
    """Some plans draw the walls in a light grey, and only the planting around the home is dark."""
    page = plan_page(100).replace("0.35 0.25 0.2 rg", "0.75 0.75 0.76 rg")
    page = f"0.45 0.57 0.47 rg 90 {HIGH - 50} 350 20 re f\n" + page
    image = pdfium.PdfDocument(pdf_of(page))[0].render(scale=2).to_pil()
    words = [
        Word(text=text, x1=a * image.width, y1=b * image.height, x2=c * image.width, y2=d * image.height, turn=turn)
        for text, a, b, c, d, turn in pdf_words(pdf_of(page))[0]
    ]
    reading = read_plan(image, words)
    assert sorted(o.kind for o in reading.openings) == ["door", "door", "door"]


def test_many_small_rooms_around_a_name_need_little_memory():
    """A file can hold a table that looks like 150 small rooms. Each one adds lines to try."""
    boxes = [
        Box(400 + 13 * column + row, 400 + 17 * row + column, 410 + 13 * column + row, 414 + 17 * row + column)
        for row in range(12) for column in range(14) if not (4 < row < 7 and 5 < column < 8)
    ]  # fmt: skip
    name = Label("PASSAGE", "", "", 0, 0, "m", 495, 505, 10, True)
    walls = np.zeros((1000, 1000), bool)
    space = Space(walls, walls, 40)
    tracemalloc.start()
    try:
        room_around(name, boxes, [name], space)
        most = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    assert most < 20_000_000
