"""What a plan shows: one unit, or a floor with several units. The user selects this before the reading.

Plain rules on the texts of the plan. "None" means that the texts do not tell it: such a plan fits every selection.
"""

import re
from collections import Counter
from typing import Literal

from app.home_format import Scope
from app.plan_rules import Word, lines_of, room_names, type_of

Kind = Literal["unit", "floor"]

UNIT_TITLE = re.compile(r"\bunit plan|\bapartment floor plan|\bpent ?house\b|\b(flat|apartment|villa|duplex|home|house) (type|plan|no)|\btype [a-z0-9]{1,3}\b|\b\d ?(bhk|bed)", re.I)
FLOOR_TITLE = re.compile(r"\btypical\b.*\bfloor|\b(cluster|tower|block|core|podium|key|master|site|layout) plan|\bfloor ?plate", re.I)
UNIT_NAME = re.compile(r"(?:unit|flat|apt\.?|apartment|shop|office|suite|type|villa|plot)[ -]*(?:no\.? *)?([a-z]?-?\d{1,4}[a-z]?|[a-z]\d?)", re.I)
LIFT = re.compile(r"\b(lift|elevator|ascensor|ascenseur|aufzug|elevador)s?\b", re.I)
MANY_NAMES = 25


def _unit_numbers(texts: list[str]) -> int:
    """Numbers such as 101, 102 and 103 stand in a row. Sizes such as 900, 1200 and 3000 do not."""
    floors: dict[int, set[int]] = {}
    for text in texts:
        if match := re.fullmatch(r"(?:[A-Z]{1,2}[- ]?)?(\d{3,4})", text.strip()):
            floor, unit = divmod(int(match[1]), 100)
            if 1 <= unit <= 40:
                floors.setdefault(floor, set()).add(unit)
    rows = [sum(unit - 1 in units or unit + 1 in units for unit in units) for units in floors.values()]
    return max(rows, default=0)


def kind_of(texts: list[str], label: str = "") -> Kind | None:
    # A sentence below the plan is not the name of a room.
    texts = [text for text in texts if len(text.split()) <= 4]
    names = Counter(type_of(text) for text in room_names(texts))
    beds = names["bedroom"] + names["mainBedroom"]
    if _unit_numbers(texts) >= 3 or len({m[1].lower() for text in texts if (m := UNIT_NAME.fullmatch(text.strip()))}) >= 2:
        return "floor"
    # Each home has one kitchen and one living room. Some homes have two of one of them.
    if min(names["kitchen"], names["living"]) >= 2 or max(names["kitchen"], names["living"]) >= 4:
        return "floor"
    if beds or names["kitchen"]:
        return "unit"
    lift = any(LIFT.search(text) for text in texts)
    if lift and _unit_numbers(texts) >= 2 or FLOOR_TITLE.search(label):
        return "floor"
    if UNIT_TITLE.search(label):
        return "unit"
    # An office floor or a mall: many names and no home.
    if lift or sum(any(c.isalpha() for c in text) for text in texts) >= MANY_NAMES:
        return "floor"
    return None


def fits(kind: Kind | None, scope: Scope | None) -> bool:
    return scope is None or kind is None or kind == ("unit" if scope == "unit" else "floor")


def texts_in(words: list[Word], box: tuple[float, float, float, float]) -> list[str]:
    """The printed lines inside a box, in pixels."""
    left, top, right, bottom = box
    inside = [w for w in words if left < (w.x1 + w.x2) / 2 < right and top < (w.y1 + w.y2) / 2 < bottom]
    return [line.text for turn in (0, 1, -1) for line in lines_of([w for w in inside if w.turn == turn])]
