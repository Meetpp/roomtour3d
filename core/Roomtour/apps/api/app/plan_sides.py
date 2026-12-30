"""Corrects the openings with what the rooms on both sides tell. A plan can draw a door only as a gap."""

import re

import cv2
import numpy as np

from app.plan_reading import ReadOpening, ReadRoom

_WASH = re.compile("wash|utility|yard|laundry", re.I)
FAR = (0.35, 0.8, 1.4, 2, 2.6)  # metres. Behind a corridor with no name there is another room
PIECE = 0.6  # metres of wall between two windows. A real pier is wider
CORNER = 1.5  # metres between a door and the end of its corner


def is_wash(room: ReadRoom) -> bool:
    return room.type == "store" and bool(_WASH.search(room.name))


def is_closed(room: ReadRoom) -> bool:
    """Each of these rooms has a door. A store is often open."""
    return room.type in ("bedroom", "mainBedroom", "toilet") or is_wash(room)


class Sides:
    """Finds the rooms on both sides of an opening."""

    def __init__(self, rooms: list[ReadRoom], scale: float):
        self.rooms, self.scale = rooms, scale
        self.shapes = [np.array([(corner.x, corner.y) for corner in room.corners], np.float32) for room in rooms]

    def at(self, x: float, y: float) -> int | None:
        return next((n for n, shape in enumerate(self.shapes) if cv2.pointPolygonTest(shape, (x, y), False) >= 0), None)

    def of(self, one: ReadOpening, metres: float = FAR[0]) -> list[int | None]:
        x, y, off = (one.x1 + one.x2) / 2, (one.y1 + one.y2) / 2, metres * self.scale
        vertical = abs(one.y2 - one.y1) > abs(one.x2 - one.x1)
        return [self.at(x + way, y) if vertical else self.at(x, y + way) for way in (-off, off)]

    def outdoors(self, one: ReadOpening) -> bool:
        """No room on one side, also not behind a corridor."""
        return any(side == (None,) * len(FAR) for side in zip(*(self.of(one, metres) for metres in FAR), strict=True))


def _size(one: ReadOpening) -> float:
    return abs(one.x2 - one.x1) + abs(one.y2 - one.y1)


def entered(openings: list[ReadOpening], sides: Sides) -> set[int]:
    """The rooms that a door leads into. The door to its own bath or balcony does not lead into a bedroom."""
    found = set()
    for one in openings:
        if one.kind == "door":
            places = sides.of(one)
            for n, other in (places, places[::-1]):
                kind = None if other is None else sides.rooms[other].type
                if n is not None and (sides.rooms[n].type == "toilet" or kind not in ("toilet", "balcony")):
                    found.add(n)
    return found


def with_known_sides(openings: list[ReadOpening], rooms: list[ReadRoom], scale: float) -> list[ReadOpening]:
    sides, result = Sides(rooms, scale), list(openings)
    known = entered(result, sides)

    for n, one in enumerate(result):
        places = [None if m is None else rooms[m] for m in sides.of(one)]
        toilets = [m for m in sides.of(one) if m is not None and rooms[m].type == "toilet"]
        if one.kind == "door" and not one.main_entrance and len(toilets) == 1 and any(room is None or is_wash(room) for room in places):
            others = entered([*result[:n], *result[n + 1 :]], sides)
            if toilets[0] in others:
                result[n] = one.model_copy(update={"kind": "window"})
    known = entered(result, sides)

    def narrow(n: int) -> bool:
        return result[n].kind == "passage" and 0.55 <= _size(result[n]) / scale <= 1.35 and not sides.outdoors(result[n])

    def close(n: int, other: int) -> bool:
        a, b = result[n], result[other]
        return n != other and abs(a.x1 + a.x2 - b.x1 - b.x2) + abs(a.y1 + a.y2 - b.y1 - b.y2) < 2 * CORNER * scale

    for number, room in enumerate(rooms):
        if not is_closed(room) or number in known:
            continue
        gaps = [n for n in range(len(result)) if narrow(n) and number in sides.of(result[n])]
        if not gaps:
            continue
        best = min(gaps, key=lambda n: abs(_size(result[n]) / scale - 0.85))
        # The corner behind the door can have no name. Then the door is at the other side of it.
        near = [n for n in range(len(result)) if close(best, n) and number not in sides.of(result[n])]
        if any(result[n].kind == "door" and not any(m is not None and rooms[m].type == "toilet" for m in sides.of(result[n])) for n in near):
            continue
        vertical = result[best].x1 == result[best].x2
        across = [n for n in near if narrow(n) and (result[n].x1 == result[n].x2) == vertical]
        best = across[0] if across else best
        result[best] = result[best].model_copy(update={"kind": "door"})
    return _joined(result, sides)


def _joined(openings: list[ReadOpening], sides: Sides) -> list[ReadOpening]:
    """Plants or a cupboard in front of a wide window look like pieces of wall in it."""
    result: list[ReadOpening] = []
    for one in openings:
        for n, other in enumerate(result):
            if one.kind == other.kind == "window" and set(sides.of(one)) == set(sides.of(other)) and (whole := _one_line(one, other, sides.scale)):
                result[n] = whole
                break
        else:
            result.append(one)
    return result


def _one_line(one: ReadOpening, two: ReadOpening, scale: float) -> ReadOpening | None:
    vertical = abs(one.y2 - one.y1) > abs(one.x2 - one.x1)
    if vertical != (abs(two.y2 - two.y1) > abs(two.x2 - two.x1)):
        return None
    lines = [(o.x1, *sorted((o.y1, o.y2))) if vertical else (o.y1, *sorted((o.x1, o.x2))) for o in (one, two)]
    (at, a, b), (other, c, d) = sorted(lines, key=lambda line: line[1])
    if abs(at - other) > 0.15 * scale or c - b > PIECE * scale:
        return None
    start, end = a, max(b, d)
    return two.model_copy(update=dict(x1=at, y1=start, x2=at, y2=end) if vertical else dict(x1=start, y1=at, x2=end, y2=at))
