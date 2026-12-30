"""Finds the glass in openings that look open: a thin line goes from one end to the other."""

import re

import cv2
import numpy as np

from app.plan_reading import ReadOpening, ReadRoom
from app.plan_sides import Sides, is_wash

FINE = 40  # pixels of one metre during the search
_PLANTS = re.compile("plant|garden|green", re.I)


def _place(room: ReadRoom | None) -> str:
    if room is None:
        return "outside"
    if _PLANTS.search(room.name):
        return "plants"
    return "wash" if is_wash(room) else "bedroom" if room.type == "mainBedroom" else room.type


# A line between two other rooms is a step, a beam or the edge of the floor.
_GLASS = {
    frozenset(pair) for pair in (
        ("bedroom", "outside"), ("toilet", "outside"), ("kitchen", "wash"),
        ("living", "plants"), ("dining", "plants"), ("bedroom", "plants"), ("kitchen", "plants"),
    )
}  # fmt: skip


def with_glass(openings: list[ReadOpening], rooms: list[ReadRoom], light: np.ndarray, scale: float) -> list[ReadOpening]:
    """`light` is the grey picture, in the same pixels as the openings and the rooms."""
    sides = Sides(rooms, scale)
    result = []
    for one in openings:
        vertical = abs(one.y2 - one.y1) > abs(one.x2 - one.x1)
        places = frozenset(_place(None if n is None else rooms[n]) for n in sides.of(one))
        if one.kind != "window" and places in ({"kitchen", "wash"}, {"wash"}) and 1.4 * scale <= abs(one.x2 - one.x1) + abs(one.y2 - one.y1) <= 2.6 * scale:
            halves = _halves(one)
            lines = [_lines_across(half, vertical, light, scale) for half in halves]
            if lines[0] != lines[1]:
                result += [half.model_copy(update={"kind": kind}) for half, kind in zip(halves, ("window", "door") if lines[0] > lines[1] else ("door", "window"), strict=True)]
                continue
        if one.kind == "passage":
            if places == {"bedroom", "outside"} and not sides.outdoors(one):
                places = frozenset()
            if places in _GLASS and _lines_across(one, vertical, light, scale):
                one = one.model_copy(update={"kind": "window"})
        result.append(one)
    return result


def _halves(one: ReadOpening) -> list[ReadOpening]:
    x, y = (one.x1 + one.x2) / 2, (one.y1 + one.y2) / 2
    return [one.model_copy(update={"x2": x, "y2": y}), one.model_copy(update={"x1": x, "y1": y})]


def _lines_across(one: ReadOpening, vertical: bool, light: np.ndarray, scale: float) -> int:
    """How many thin lines go from one end of the opening to the other."""
    at, start, end = ((one.x1 + one.x2) / 2, *sorted((one.y1, one.y2))) if vertical else ((one.y1 + one.y2) / 2, *sorted((one.x1, one.x2)))
    grey = light if vertical else light.T
    edge, reach = 0.08 * (end - start), 0.5 * scale
    part = grey[max(int(start + edge), 0) : max(int(end - edge), 0) + 1, max(int(at - reach), 0) : max(int(at + reach), 0) + 1]
    if min(part.shape) < 5:
        return 0
    zoom = FINE / scale
    part = cv2.resize(part, None, fx=zoom, fy=zoom, interpolation=cv2.INTER_AREA if zoom < 1 else cv2.INTER_CUBIC)
    lines = cv2.morphologyEx(part, cv2.MORPH_BLACKHAT, np.ones((5, 5), np.uint8)) > 5
    # The outer part of the strip was only there for the search of thin lines.
    on = lines.mean(axis=0)[4:-4] > 0.7
    return int((np.diff(np.concatenate([[False], on]).astype(int)) == 1).sum())
