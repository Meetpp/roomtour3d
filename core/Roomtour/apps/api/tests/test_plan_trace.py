"""Invented drawings. 50 pixels are 1 metre."""

import numpy as np
import pytest
from PIL import Image, ImageDraw

from app.plan_trace import trace_home, trace_walls

ROOM = (110.0, 110.0, 310.0, 310.0)  # 4 m x 4 m


def draw(*shapes):
    """A room with walls of 20 cm, and thin lines for the furniture."""
    image = Image.new("RGB", (420, 420), "white")
    pen = ImageDraw.Draw(image)
    pen.rectangle((100, 100, 319, 319), outline="black", width=10)
    walls = np.asarray(image.convert("L")) < 128
    for shape in shapes:
        pen.rectangle(shape, outline="black", width=1)
    return image, walls


def test_each_wall_is_one_block_with_its_thickness():
    blocks = trace_walls(draw()[1], 50)
    assert len(blocks) == 4
    assert all(min(b.x2 - b.x1, b.y2 - b.y1) == pytest.approx(10, abs=1) for b in blocks)


def test_a_door_gap_stays_open():
    _, walls = draw()
    walls = walls.copy()
    walls[95:115, 200:245] = False
    # The corners belong to the walls on the left and on the right.
    top = [b for b in trace_walls(walls, 50) if b.y2 < 120 and b.x2 - b.x1 > 20]
    assert sorted((round(b.x1), round(b.x2)) for b in top) == [(110, 200), (245, 310)]


def test_a_bed_is_furniture_and_not_a_wall():
    # 1.8 m wide and 2 m deep, with its back at the left wall. A thick line in it stands free.
    image, walls = draw((112, 160, 212, 250))
    walls = walls.copy()
    walls[180:187, 150:200] = True
    blocks, pieces = trace_home(image, walls, 1, 50, [(ROOM, "bedroom")], [])
    assert len(blocks) == 4
    bed = next(p for p in pieces if p.kind == "doubleBed")
    assert bed.turn == 270 and (bed.x, bed.y) == (pytest.approx(162, abs=6), pytest.approx(205, abs=6))


def test_an_empty_room_gets_no_furniture():
    image, walls = draw()
    assert trace_home(image, walls, 1, 50, [(ROOM, "bedroom"), (ROOM, "living"), (ROOM, "toilet")], [])[1] == []
