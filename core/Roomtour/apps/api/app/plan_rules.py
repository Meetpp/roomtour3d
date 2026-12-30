"""Reads a plan with rules and without AI: the printed text, and the lines of the walls.

A plan prints the size of each room at its place, for example BEDROOM 12'0" x 16'0". So for each
label we know the size of a rectangle, and that the label is inside it. We find the one scale
where the most rectangles have walls on their sides, and then the best place for each room.
"""

import math
import re
from dataclasses import dataclass, replace
from itertools import combinations, permutations

import cv2
import numpy as np
from PIL import Image
from pydantic import BaseModel

from app.home_format import RoomType, Unit
from app.plan_doors import find_swings, with_swings
from app.plan_files import turned
from app.plan_geometry import FOOT, MIN_PASSAGE, THICK_WALL, TO_METRES, WALL_GAP, spaces_between, wall_lines
from app.plan_glass import with_glass
from app.plan_reading import Found, FoundPlan, Reading, ReadLine, ReadOpening, ReadPiece, ReadPoint, ReadRoom, TracedReading
from app.plan_sides import Sides, with_known_sides
from app.plan_trace import Piece, trace_home

# Change this when a rule changes. Saved answers of the old version are then not used.
VERSION = "12"
# Pixels of the longer side during the calculation: to find the plans, and to read one.
FIND_SIDE, READ_SIDE = 900, 1200
MIN_ROOMS = 3  # fewer sizes than this is a photo or a table, not a plan
HOME = 40  # rooms at most. More is a floor of offices or shops, and gets no furniture
MAX_NAMES = 120  # with the sizes. More names without a size are not placed, because each one takes time
MAX_LINES = 12  # on each side of a name. We try all of them together, so 12 is 20,736 rooms
MUCH_BETTER = 1.2  # how much better the rooms must fit before we call a picture stretched
MAX_LABELS = 300  # one floor of a tower with ten homes prints about 170


class Word(BaseModel):
    """One piece of printed text, in pixels of the page picture."""

    text: str
    x1: float
    y1: float
    x2: float
    y2: float
    turn: int = 0  # 1 reads up, -1 reads down

    @property
    def x(self) -> float:
        return (self.x1 + self.x2) / 2

    @property
    def y(self) -> float:
        return (self.y1 + self.y2) / 2

    @property
    def height(self) -> float:
        return self.y2 - self.y1


@dataclass
class Label:
    name: str
    width_text: str
    depth_text: str
    width: float  # metres
    depth: float
    unit: Unit
    x: float
    y: float
    height: float
    unsure: bool


@dataclass
class Box:
    x1: float
    y1: float
    x2: float
    y2: float
    score: float = 0


# --- The printed text ---

_FEET = r"\d{1,3}\s*(?:'\s*-?\s*(?:\d{1,2}\s*(?:''|\"|')?)?|ft\.?\s*(?:\d{1,2}\s*(?:in\.?)?)?)"
_PLAIN = r"\d{1,5}(?:[.,]\d{1,3})?"
_FEET_SIZE = re.compile(rf"({_FEET})\s*[x×*]\s*({_FEET})", re.I)
_PLAIN_SIZE = re.compile(rf"(?<![\d.,])({_PLAIN})\s*(mm|cm|m)?\s*[x×*]\s*({_PLAIN})\s*(mm|cm|m)?(?![\d.,'\"])", re.I)
# OCR loses the marks of feet and inches: 11'0" x 18'0" becomes 110°X180".
_LOST_SIZE = re.compile(r"(?<!\d)(\d[\d'\"°.\s-]{0,7})\s*[x×*]\s*(\d[\d'\"°.\s-]{0,7})", re.I)

_QUOTES = str.maketrans({"’": "'", "‘": "'", "′": "'", "`": "'", "´": "'", "”": '"', "“": '"', "″": '"', "–": "-"})

# The first match wins, so "Master bath" is a bath and "Living balcony" is a balcony.
ROOM_TYPES: list[tuple[str, RoomType]] = [
    (r"balcon|terra[scz]|deck\b|sit ?out|patio|veranda|varanda|loggia|balkon|alfresco|porch|バルコニー|テラス|阳台|陽台", "balcony"),
    (r"toilet|\btoi\b|bath|w\.? ?c\b|powder|shower|\bens\b|ensuite|washroom|restroom|ba[ñn]o|aseo|banheir|lavabo|bagno|salle d|\bs\.?d\.?[be]\b|"
     r"\bbad\b|dusch|badkamer|浴室|トイレ|洗面|卫生间|衛生間|\bub\b", "toilet"),
    (r"^(?!.*kitchen).*(store|storage|utility|laundry|l'?dry|wash|dress|wardrobe|closet|\bw\.?i\.?[crp]\b|pantry|abst|hwr|hauswirt|berging|kast\b|placard|"
     r"cellier|lavadero|trastero|despensa|ripostiglio|[áa]rea de servi|garage|収納|納戸|押入|储)", "store"),
    (r"living|lounge|drawing|\bdrg\b|family|sitting|great room|sal[oóa]n?\b|s[eé]jour|wohn|woonkamer|soggiorno|リビング|\d?ldk\b|客厅|客廳|居間", "living"),
    (r"master|m\.? ?bed|owner'?s? suite|primary (bed|suite)|principal|主卧|主人房", "mainBedroom"),
    (r"bed|guest|dormit[oó]ri?o|habitaci[oó]n|quarto|su[ií]te(?! *[\w-]*\d)|chambre|schlaf|kind|zimmer|slaapkamer|camera|洋室|和室|寝室|卧室|睡房", "bedroom"),
    (r"kitchen|kit\b|cocina|cuisine|k[üu]che|kochen|cozinha|keuken|cucina|キッチン|台所|厨房", "kitchen"),
    (r"dinn?ing|dinette|meals|breakfast|comedor|jantar|\bessen\b|esszimmer|eetkamer|pranzo|ダイニング|餐厅|飯廳", "dining"),
    (r"pooja|puja|prayer|mandir", "prayer"),
    (r"stair|escalera|escada|treppe|escalier|scala|\btrap\b|階段|楼梯", "stairs"),
    (r"foyer|vestib|passage|lobby|entr|hall|corridor|pasillo|recibidor|diele|flur|garderobe|\bdgt\b|d[ée]gagement|couloir|ingresso|ホール|玄関|廊下|走廊", "hall"),
]


def lines_of(words: list[Word]) -> list[Word]:
    """Join the pieces that a PDF makes of one printed line."""
    lines: list[Word] = []
    # The places as plain numbers, because a page can have thousands of words.
    spots: list[tuple[float, float, float]] = []
    for word in sorted(words, key=lambda w: w.x1):
        text = " ".join(word.text.split())
        x1, x2, y1, y2 = word.x1, word.x2, word.y1, word.y2
        high = y2 - y1
        if not text or high <= 0:
            continue
        for n in range(len(spots) - 1, -1, -1):
            end, top, low = spots[n]
            tall = max(low - top, high)
            if not -0.5 * tall < x1 - end < 0.45 * tall:
                continue
            if abs(low - y2) < 0.4 * tall or abs((top + low) / 2 - (y1 + y2) / 2) < 0.35 * tall:
                line = lines[n]
                line.text += (" " if word.text[:1].isspace() or x1 - end > 0.1 * tall else "") + text
                spots[n] = line.x2, line.y1, line.y2 = max(end, x2), min(top, y1), max(low, y2)
                break
        else:
            lines.append(word.model_copy(update={"text": text}))
            spots.append((x2, y1, y2))
    return lines


def _feet(text: str) -> float | None:
    numbers = [int(n) for n in re.findall(r"\d+", text)]
    if not numbers or len(numbers) > 2 or (len(numbers) == 2 and numbers[1] > 11):
        return None
    return numbers[0] + (numbers[1] / 12 if len(numbers) == 2 else 0)


def _lost_feet(text: str) -> tuple[int, int] | None:
    """The feet and inches in a text that lost its marks: 110 is 11'0", 510 is 5'10"."""
    digits = re.sub(r"\D", "", text)
    for inches in (1, 2):
        if len(digits) > inches:
            feet, rest = int(digits[:-inches]), digits[-inches:]
            if feet > 30 and feet % 10 == 1 and rest in "01":
                return feet // 10, 10 + int(rest)  # 310 is 3'10", and not 31'0".
            if 3 <= feet <= 40 and int(rest) <= 11 and (inches == 1 or rest[0] != "0"):
                return feet, int(rest)
    return None


def size_in(text: str, feet_plan: bool) -> tuple[str, str, float, float, Unit, bool, int] | None:
    """The two sizes in a line: texts, metres, unit, "unsure" and where they start."""
    # In a small picture the marks of the inches look like a star: 6'10* X 5'0".
    text = re.sub(r"(?<=\d)\*(?=\s*(?:[x×]|$))", "°", text.translate(_QUOTES), flags=re.I)
    if match := _FEET_SIZE.search(text):
        sides = _feet(match[1]), _feet(match[2])
        if all(side and 2 <= side <= 100 for side in sides):
            return (*_feet_texts(sides), sides[0] * FOOT, sides[1] * FOOT, "ft", False, match.start())
    if feet_plan:
        # Two large numbers without a mark are the same size in millimetres, on its own line.
        match = _LOST_SIZE.search(text)
        if match and not re.fullmatch(r"\s*\d{4,}\s*[x×*]\s*\d{4,}\s*", match[0], re.I):
            lost = _lost_feet(match[1]), _lost_feet(match[2])
            if lost[0] and lost[1]:
                sides = tuple(feet + inches / 12 for feet, inches in lost)
                return (*_feet_texts(sides), sides[0] * FOOT, sides[1] * FOOT, "ft", True, match.start())
        return None
    if match := _PLAIN_SIZE.search(text):
        first, second = (float(match[n].replace(",", ".")) for n in (1, 3))
        printed = (match[4] or match[2] or "").lower()
        small, large = sorted((first, second))
        unit: Unit = printed or ("mm" if small >= 700 else "cm" if small >= 70 else "m")  # type: ignore[assignment]
        # "10 x 12" with no unit can be feet or metres, so we do not guess.
        if small * TO_METRES[unit] >= 0.6 and large * TO_METRES[unit] <= 30 and (printed or large >= 70 or large < 10):
            factor = TO_METRES[unit]
            return f"{match[1]} {unit}", f"{match[3]} {unit}", first * factor, second * factor, unit, False, match.start()
    return None


def _feet_texts(sides) -> list[str]:
    whole = [divmod(round(side * 12), 12) for side in sides]
    return [f"{feet}'{inches}\"" for feet, inches in whole]


def labels_of(words: list[Word]) -> list[Label]:
    ways = []
    for turn in (0, 1, -1):
        some = [word for word in words if word.turn == turn]
        ways.append((turn, lines_of([_turn(word, turn) for word in some] if turn else some)))
    texts = [line.text.translate(_QUOTES) for _, lines in ways for line in lines]
    feet_plan = sum(bool(_FEET_SIZE.search(text)) for text in texts) >= 1 or (
        sum(bool(re.search(r"\d\s*['\"°]", text) and re.search(r"\d.*[x×]", text, re.I)) for text in texts) >= 2
    )
    labels = []
    for turn, lines in ways:
        for label in _labels_in(lines, feet_plan):
            if turn:
                label.x, label.y, _, _ = turned((label.x, label.y, label.x, label.y), -turn)
            labels.append(label)
    if not labels:
        return []
    long = [word for word in words if len(word.text) > 2]
    if 2 * sum(bool(word.turn) for word in long) > len(long) and len(labels) > 1:
        # The full plan is turned, and not only the text of a narrow room.
        for label in labels:
            label.width, label.depth = label.depth, label.width
            label.width_text, label.depth_text = label.depth_text, label.width_text
    usual = float(np.median([label.width * label.depth for label in labels]))
    _repair_long(labels, [label for label in labels if _can_be(label, usual)])
    return [label for label in labels if _can_be(label, usual)][:MAX_LABELS]


def _repair_long(labels: list[Label], good: list[Label]) -> None:
    """66' beside a home of 19' is 6'6" without its marks. One such side makes the scale of the full home wrong."""
    usual = [max(one.width, one.depth) for one in good if max(one.width, one.depth) <= 4 * min(one.width, one.depth)]
    if len(usual) < MIN_ROOMS:
        return
    for label in labels:
        for side in ("width", "depth"):
            match = re.fullmatch(r"(\d)(\d)'0\"", getattr(label, f"{side}_text"))
            if match and getattr(label, side) > 2.5 * max(usual):
                feet, inches = int(match[1]), int(match[2])
                setattr(label, side, (feet + inches / 12) * FOOT)
                setattr(label, f"{side}_text", f"{feet}'{inches}\"")
                label.unsure = True


def _can_be(label: Label, usual: float) -> bool:
    """False when the text reader got the size wrong, for example 31'0" for a store of 3'10"."""
    small = type_of(label.name) in ("store", "toilet", "prayer") and "/" not in label.name
    square, longer = label.width * label.depth, max(label.width, label.depth)
    ratio = longer / min(label.width, label.depth)
    return not (square > 8 * max(usual, 8) or small and (longer > 8 and ratio > 3 or longer > 5 and ratio > 4))


def _turn(word: Word, turn: int) -> Word:
    x1, y1, x2, y2 = turned((word.x1, word.y1, word.x2, word.y2), turn)
    return word.model_copy(update={"x1": x1, "y1": y1, "x2": x2, "y2": y2})


def _whole_sizes(lines: list[Word]) -> list[Word]:
    """In a small room the size takes two lines: "1.37 X" above "2.29"."""
    joined, used = [], set()
    for line in lines:
        if id(line) in used:
            continue
        if re.search(r"\d\s*(mm|cm|m|['\"])?\s*[x×*]\s*$", line.text, re.I):
            below = [
                o for o in lines
                if re.match(r"\s*\d", o.text) and 0 < o.y - line.y < 2 * line.height and abs(o.x - line.x) < 2.5 * line.height
            ]  # fmt: skip
            if below:
                o = min(below, key=lambda one: one.y)
                used.add(id(o))
                joined = [one for one in joined if one is not o]
                x1, x2 = min(line.x1, o.x1), max(line.x2, o.x2)
                line = line.model_copy(update={"text": f"{line.text} {o.text}", "x1": x1, "x2": x2})
        joined.append(line)
    return joined


def _labels_in(lines: list[Word], feet_plan: bool) -> list[Label]:
    lines = _whole_sizes(lines)
    sized = [(line, size) for line in lines if (size := size_in(line.text, feet_plan))]
    # Many plans print each size two times: in metres, and below it in feet.
    again = [line for line in lines if feet_plan and not size_in(line.text, True) and _PLAIN_SIZE.search(line.text)]
    others = [
        line for line in lines
        if line not in again and not size_in(line.text, feet_plan) and re.search(r"[^\W\d_]{2}", line.text)
    ]  # fmt: skip
    labels = []
    for line, (w_text, d_text, width, depth, unit, unsure, start) in sized:
        parts = [line.text[:start].strip(" :-(,")] if start > 2 else []
        top, reach = line.y1, line.height
        for same in again:
            if -0.4 * reach < top - same.y2 < 1.1 * reach and same.y < top and abs(same.x - line.x) < 2 * reach:
                top = same.y1
                break
        # The name is above the size, in one to three lines.
        while len(parts) < 3:
            above = [
                o for o in others
                if -0.4 * reach < top - o.y2 < 1.1 * reach and o.y < top
                and 0.5 < o.height / reach < 1.8 and min(o.x2, line.x2) - max(o.x1, line.x1) > 0
            ]  # fmt: skip
            if not above:
                break
            nearest = max(above, key=lambda o: o.y2)
            # POOJA above KITCHEN is a second room. MASTER above BEDROOM is one name.
            kinds = type_of(nearest.text), type_of(" ".join(parts))
            if parts and "other" not in kinds and {*kinds} & {"prayer", "store"} and kinds[0] != kinds[1] and nearest.text[-1] != "/":
                break
            others.remove(nearest)
            parts.insert(0, nearest.text)
            top = nearest.y1
        name = " ".join(parts)[:80]
        y = (top + line.y2) / 2
        labels.append(Label(name, w_text, d_text, width, depth, unit, line.x, y, line.height, unsure or not name))
    return labels


def type_of(name: str) -> RoomType:
    return next((kind for pattern, kind in ROOM_TYPES if re.search(pattern, name, re.I)), "other")


_IN_SENTENCE = re.compile(r"\b(with|the|to|for|from|across|your|leading|keeping|featuring|provision)\b|\w{5}[.,]$", re.I)


def room_names(texts: list[str]) -> list[str]:
    """The texts that name a room. "Smartly designed kitchen with" beside the plan is advertising, and no second kitchen."""
    names = [text for text in texts if type_of(text) != "other"]
    capitals = sum(text == text.upper() != text.lower() for text in names)
    if capitals >= max(MIN_ROOMS, 0.4 * len(names)):
        # The rooms of this plan are in capitals, so small letters are a sentence.
        names = [text for text in names if not re.search(r"(?<![^\W\d_])[^\W\d_A-Z][^\W\d_]{3}", text) or text == text.upper()]
    return [text for text in names if len(text.split()) == 1 or not _IN_SENTENCE.search(text)]


def with_printed_sizes(reading: Reading, words: list[Word]) -> None:
    """Give the rooms of an AI the sizes that the file prints. An AI can copy a size wrong, the text of a PDF cannot be wrong.

    `words` in pixels of the picture of the reading.
    """
    labels = [label for label in labels_of(words) if not label.unsure]
    places = [_box_of(room) for room in reading.rooms]
    free = set(range(len(places)))

    def key(name: str) -> str:
        return "".join(filter(str.isalnum, name.casefold()))

    def give(pairs: list[tuple[float, int, int]]) -> None:
        for _, one, number in sorted(pairs):
            if number in free and one in left:
                free.remove(number)
                left.remove(one)
                room, label = reading.rooms[number], labels[one]
                room.width_text, room.depth_text = label.width_text, label.depth_text

    left = set(range(len(labels)))
    # Two rooms can have the same name. The nearest one is the right one.
    give([
        (math.hypot(label.x - (x1 + x2) / 2, label.y - (y1 + y2) / 2), one, number)
        for one, label in enumerate(labels) for number, (x1, y1, x2, y2) in enumerate(places)
        if key(label.name) and key(label.name) == key(reading.rooms[number].name)
    ])  # fmt: skip
    # The AI can write a name in its own way. Then the size inside the room counts, the smallest room first.
    give([
        ((x2 - x1) * (y2 - y1), one, number)
        for one, label in enumerate(labels) for number, (x1, y1, x2, y2) in enumerate(places)
        if x1 < label.x < x2 and y1 < label.y < y2 and type_of(label.name) == type_of(reading.rooms[number].name)
    ])  # fmt: skip


def _box_of(room: ReadRoom) -> tuple[float, float, float, float]:
    xs, ys = [corner.x for corner in room.corners], [corner.y for corner in room.corners]
    return (min(xs), min(ys), max(xs), max(ys)) if xs else (0, 0, 0, 0)


# --- The walls ---


def area_of(room: ReadRoom) -> float:
    points = np.array([(corner.x, corner.y) for corner in room.corners], np.float32)
    return float(cv2.contourArea(points)) if len(points) > 2 else 0.0


def _spread(mask: np.ndarray, reach: int, axis: int, all_of: bool = False) -> np.ndarray:
    """Along one axis: true if any (or all) of the pixels within `reach` are true."""
    size = 2 * reach + 1
    pad = [(0, 0), (0, 0)]
    pad[axis] = (reach + 1, reach)
    total = np.cumsum(np.pad(mask, pad), axis=axis, dtype=np.int32)
    length = mask.shape[axis]
    count = np.take(total, range(size, size + length), axis) - np.take(total, range(length), axis)
    return count == size if all_of else count > 0


def _keep_long(mask: np.ndarray, reach: int) -> np.ndarray:
    """Only the lines that are long in one direction. Text and small furniture go away."""
    kept = np.zeros_like(mask)
    for axis in (0, 1):
        kept |= _spread(_spread(mask, reach, axis, all_of=True), reach, axis)
    return kept


def _filled_core(mask: np.ndarray) -> np.ndarray:
    return _spread(_spread(mask, 1, 0, all_of=True), 1, 1, all_of=True)


def _filled(mask: np.ndarray) -> np.ndarray:
    return _spread(_spread(_filled_core(mask), 1, 0), 1, 1)


def wall_masks(image: Image.Image) -> list[np.ndarray]:
    """Pictures of where the walls can be. The labels decide later which one is right.

    Walls are one dark colour, but that colour is different in each plan. The last mask holds all
    dark lines, for plans that draw a wall as two thin lines.
    """
    pixels = np.asarray(image.convert("RGB")).astype(np.int16)
    light = pixels @ np.array([0.299, 0.587, 0.114])
    paper = np.percentile(light, 75)
    dark = light < paper - 70
    reach = max(max(image.size) // 150, 3)
    masks = []
    codes = (pixels // 24) @ np.array([1, 16, 256], dtype=np.int16)
    # Thick areas show the colour of the walls. Thin lines are furniture and text.
    thick = _filled_core(dark)
    found, counts = np.unique(codes[thick], return_counts=True)
    wanted = list(found[np.argsort(-counts)][:3])
    # Light walls are grey. A light colour is a floor.
    grey = _filled_core((light < paper - 45) & ~dark & (np.ptp(pixels, axis=2) < 16))
    if grey.any():
        found, counts = np.unique(codes[grey], return_counts=True)
        wanted.append(found[counts.argmax()])
        thick |= grey
    for code in wanted:
        colour = np.median(pixels[thick & (codes == code)], axis=0)
        # Only the filled walls: a thin line of the same colour is a door, a window or furniture.
        near = 40 if colour @ np.array([0.299, 0.587, 0.114]) < paper - 70 else 25  # the floors are nearly as light
        mask = _keep_long(_filled(np.abs(pixels - colour).max(axis=2) < near), reach)
        if not any((mask == other).mean() > 0.995 for other in masks):
            masks.append(mask)
    masks.append(_keep_long(dark, reach))
    return [mask for mask in masks if mask.any()]


class Walls:
    """Answers quickly how much of a line lies on a wall."""

    def __init__(self, mask: np.ndarray, reach: int):
        self.height, self.width = mask.shape
        self.reach = reach
        near_x, near_y = _spread(mask, reach, 1), _spread(mask, reach, 0)
        # One extra row and column, so that a sum is one subtraction.
        self.along_x = np.cumsum(np.pad(near_y, ((0, 0), (1, 0))), axis=1, dtype=np.int32)
        self.along_y = np.cumsum(np.pad(near_x, ((1, 0), (0, 0))), axis=0, dtype=np.int32)

    def places(self, x: float, y: float, w: float, h: float, step: int):
        """Each place of a w x h rectangle that has the label inside, and how much wall its 4 sides have."""
        w, h = int(round(w)), int(round(h))
        edge_x, edge_y = max(int(0.12 * w), 1), max(int(0.12 * h), 1)
        xs = np.arange(max(int(x) - w + edge_x, 0), min(int(x) - edge_x, self.width - w - 1) + 1, step)
        ys = np.arange(max(int(y) - h + edge_y, 0), min(int(y) - edge_y, self.height - h - 1) + 1, step)
        if w < 4 or h < 4 or not len(xs) or not len(ys):
            return None
        gx, gy = np.meshgrid(xs, ys)
        top = self.along_x[gy, gx + w] - self.along_x[gy, gx]
        bottom = self.along_x[gy + h, gx + w] - self.along_x[gy + h, gx]
        left = self.along_y[gy + h, gx] - self.along_y[gy, gx]
        right = self.along_y[gy + h, gx + w] - self.along_y[gy, gx + w]
        # The label is normally near the middle of its room.
        off = np.abs(gx + w / 2 - x) / w + np.abs(gy + h / 2 - y) / h
        return gx, gy, w, h, np.stack([top / w, bottom / w, left / h, right / h]), off


def _scores(walls: list[Walls], labels: list[Label], scale: float) -> list[float]:
    """How well the rooms fit on each picture of the walls, if one metre has this many pixels."""
    totals = [0.0] * len(walls)
    for label in labels:
        foreign = None
        for number, wall in enumerate(walls):
            places = wall.places(label.x, label.y, label.width * scale, label.depth * scale, 2)
            if places is None:
                break
            gx, gy, w, h, sides, off = places
            if foreign is None:
                # With a wrong scale, a room is so large that it lies over the names of its neighbours.
                foreign = np.zeros(gx.shape)
                for other in labels:
                    if other is not label and abs(other.x - label.x) < w and abs(other.y - label.y) < h:
                        foreign += (gx < other.x) & (other.x < gx + w) & (gy < other.y) & (other.y < gy + h)
            sides = sides.mean(axis=0)
            # Many dark pixels fit everywhere. Only a place that is better than the others counts.
            # Squared, because some rooms that fit well prove more than many rooms that fit a little.
            totals[number] += max(float((sides - 0.25 * off - 0.3 * foreign).max() - sides.mean()), 0) ** 2
    return [total / len(labels) for total in totals]


def fit_scale(masks: list[np.ndarray], labels: list[Label]) -> tuple[np.ndarray, float]:
    """The right wall mask and the scale. The labels must be in pixels of the masks."""
    long_side = max(masks[0].shape)
    largest = max(max(label.width, label.depth) for label in labels)
    some = sorted(labels, key=lambda label: -label.width * label.depth)[:14]
    walls = [Walls(mask, 2) for mask in masks]

    def best(of: list[Label], low: float, high: float, step: float) -> tuple[float, float, list[float]]:
        # All pictures together: furniture makes one of them fit at a wrong scale, but not the others.
        scales = [low * step**n for n in range(int(math.log(high / low) / math.log(step)) + 1)]
        tries = [(sum(scores), scale, scores) for scale in scales if (scores := _scores(walls, of, scale))]
        return max(tries, key=lambda one: one[0])

    total, scale, _ = best(some, 0.04 * long_side / largest, 0.9 * long_side / largest, 1.03)
    if total <= 0:
        return masks[0], 0
    _, scale, scores = best(labels, scale * 0.97, scale * 1.03, 1.006)
    return masks[int(np.argmax(scores))], scale


def stretch_of(image: Image.Image, words: list[Word]) -> float:
    """Pixels of one metre down, for each pixel of one metre across. 1 for a plan that is drawn to scale.

    A picture from an AI, or one that somebody pulled wider, has two scales. Then no room fits on its walls.
    """
    labels = labels_of(words)
    if len(labels) < MIN_ROOMS:
        return 1
    small, moved, _ = _work(image, labels, FIND_SIDE)
    masks = wall_masks(small)
    if not masks:
        return 1
    _, usual = fit_scale(masks, moved)
    if not usual:
        return 1
    walls = [Walls(mask, 2) for mask in masks]
    some = sorted(moved, key=lambda label: -label.width * label.depth)[:14]

    def fit(stretch: float) -> float:
        longer = [replace(label, depth=label.depth * stretch) for label in some]
        return max(sum(_scores(walls, longer, usual * 1.03**n)) for n in range(-5, 6))

    fits = {stretch: fit(stretch) for stretch in (1.04**n for n in range(-7, 8))}
    best = max(fits, key=lambda stretch: fits[stretch])
    # Only a clear answer counts, because most plans are drawn to scale.
    return best if fits[best] > MUCH_BETTER * fits[1] and abs(math.log(best)) > 0.06 else 1


def place_rooms(mask: np.ndarray, scale: float, labels: list[Label], filled: np.ndarray | None = None) -> list[Box]:
    """The best place for each room. Rooms do not lie over each other, and they share sides.

    `filled` has only the filled walls. The front of a wardrobe and the edge of a planter are thin
    lines, so a side on a filled wall is better than a side on a line.
    """
    walls = Walls(mask, max(2, int(0.07 * scale)))
    thick = Walls(filled, walls.reach) if filled is not None else None
    boxes: list[Box | None] = [None] * len(labels)

    def best(number: int) -> Box | None:
        label, result = labels[number], None
        # Only what this room can touch. A floor of a tower has more than 150 rooms.
        reach = (max(label.width, label.depth) + 0.5) * scale
        others = [
            box for box in boxes
            if box is not None and box is not boxes[number]
            and box.x1 - reach < label.x < box.x2 + reach and box.y1 - reach < label.y < box.y2 + reach
        ]  # fmt: skip
        near_labels = [
            other for other in labels
            if other is not label and abs(other.x - label.x) < reach and abs(other.y - label.y) < reach
        ]  # fmt: skip
        swapped = [False] if abs(label.width - label.depth) < 0.3 else [False, True]
        for swap in swapped:
            width, depth = (label.depth, label.width) if swap else (label.width, label.depth)
            places = walls.places(label.x, label.y, width * scale, depth * scale, 1)
            if places is None:
                continue
            gx, gy, w, h, sides, off = places
            real = sides.mean(axis=0)
            near = 0.3 * scale
            sides, covered = sides.copy(), np.zeros(gx.shape)
            for box in others:
                wide = np.minimum(gx + w, box.x2) - np.maximum(gx, box.x1)
                deep = np.minimum(gy + h, box.y2) - np.maximum(gy, box.y1)
                covered += np.clip(wide, 0, None) * np.clip(deep, 0, None) / (w * h)
                # An open side, for example of a balcony, has no wall. The side of its neighbour helps.
                for side, gap, shared in (
                    (0, np.abs(gy - box.y2), wide / w), (1, np.abs(gy + h - box.y1), wide / w),
                    (2, np.abs(gx - box.x2), deep / h), (3, np.abs(gx + w - box.x1), deep / h),
                ):  # fmt: skip
                    sides[side] = np.maximum(sides[side], np.where(gap < near, 0.8 * np.clip(shared, 0, 1), 0))
            foreign = np.zeros(gx.shape)
            for other in near_labels:
                foreign += (gx < other.x) & (other.x < gx + w) & (gy < other.y) & (other.y < gy + h)
            total = sides.mean(axis=0) - 0.3 * off - 0.8 * covered - 0.5 * foreign - (0.12 if swap else 0)
            if thick is not None:
                total += 0.3 * thick.places(label.x, label.y, width * scale, depth * scale, 1)[4].mean(axis=0)
            at = np.unravel_index(total.argmax(), total.shape)
            if result is None or total[at] > result[0]:
                x, y = float(gx[at]), float(gy[at])
                result = float(total[at]), Box(x, y, x + w, y + h, float(real[at]))
        return result[1] if result else None

    # First the rooms with clear walls. Then all again, because now the neighbours are known.
    first = [best(number) for number in range(len(labels))]
    order = sorted(range(len(labels)), key=lambda n: -(first[n].score if first[n] else 0))
    for _ in range(3):
        for number in order:
            boxes[number] = best(number)
    return [box or Box(0, 0, 0, 0) for box in boxes]


# --- Rooms that have a name, but no size that we can read ---


def names_alone(words: list[Word], labels: list[Label]) -> list[Label]:
    """The printed names of rooms that are not in `labels`. Their width and depth are 0."""
    known = labels or [word for word in words if type_of(word.text) != "other"]
    if not known:
        return []
    usual = float(np.median([one.height if isinstance(one, Label) or not one.turn else one.x2 - one.x1 for one in known]))
    unit: Unit = labels[0].unit if labels else "m"
    found: list[Label] = []
    ways = []
    for turn in (0, 1, -1):
        some = [word for word in words if word.turn == turn]
        ways.append((turn, lines_of([_turn(word, turn) for word in some] if turn else some)))
    names = set(room_names([line.text for _, lines in ways for line in lines]))
    for turn, lines in ways:
        for line in lines:
            if line.text not in names:
                continue
            if len(found) + len(labels) >= MAX_NAMES:
                return found
            text = line.text.translate(_QUOTES).strip(" :-,.(")
            if type_of(text) == "other" or len(text) > 40 or not 0.5 < line.height / usual < 1.7 or re.search(r"\d\s*['\"]", text):
                continue
            x, y = line.x, line.y
            if turn:
                x, y, _, _ = turned((x, y, x, y), -turn)
            if any(text in label.name and abs(label.x - x) + abs(label.y - y) < 5 * line.height for label in labels):
                continue
            above = next((o for o in found if 0 < y - o.y < 1.6 * line.height and abs(o.x - x) < 2 * line.height), None)
            if above and not turn:
                above.name, above.y = f"{above.name} {text}", y
            else:
                found.append(Label(text, "", "", 0, 0, unit, x, y, line.height, True))
    return found


class Space:
    """The two pictures of the walls: only the filled walls, and all dark lines. Finds the space around a name."""

    def __init__(self, filled: np.ndarray, dark: np.ndarray, scale: float):
        self.filled, self.dark, self.scale = filled, dark, scale
        reach = max(2, int(0.1 * scale))
        # A thin line can be furniture, so it counts less than a filled wall.
        self.walls = [(Walls(filled, reach), 1.0), (Walls(dark, reach), 0.7)]
        self.total = np.cumsum(np.cumsum(np.pad(filled, ((1, 0), (1, 0))), axis=0, dtype=np.int32), axis=1)


def _wall_places(covered: np.ndarray, at: int, reach: int) -> tuple[list[int], list[int]]:
    """The nearest walls before and after a place, from how much wall each line has. The faces that look at the place."""
    runs, begin = [], None
    for position, wall in enumerate([*(covered > 0.4).tolist(), False]):
        if wall and begin is None:
            begin = position
        elif not wall and begin is not None:
            runs.append((begin, position - 1))
            begin = None
    before = [end for _, end in runs if at - reach < end < at][-6:]
    return before, [start for start, _ in runs if at < start < at + reach][:6]


def room_around(name: Label, others: list[Box], names: list[Label], space: Space) -> Box | None:
    """The space between the walls around a printed name, or None."""
    filled, dark, scale = space.filled, space.dark, space.scale
    x, y = int(name.x), int(name.y)
    if not (0 <= x < filled.shape[1] and 0 <= y < filled.shape[0]):
        return None
    if any(box.x1 < x < box.x2 and box.y1 < y < box.y2 for box in others):
        return None
    band, reach = max(int(0.8 * scale), 1), int(7 * scale)
    sides: list[set[int]] = [set(), set(), set(), set()]
    for mask in (filled, dark):
        across = mask[max(y - band, 0) : y + band + 1].mean(axis=0)
        down = mask[:, max(x - band, 0) : x + band + 1].mean(axis=1)
        for side, places in zip(sides, (*_wall_places(across, x, reach), *_wall_places(down, y, reach)), strict=True):
            side.update(places)
    near = [box for box in others if box.x1 - reach < x < box.x2 + reach and box.y1 - reach < y < box.y2 + reach]
    for box in near:
        sides[0 if box.x2 <= x else 1].add(int(box.x2 if box.x2 <= x else box.x1))
        sides[2 if box.y2 <= y else 3].add(int(box.y2 if box.y2 <= y else box.y1))

    def nearest(side: set[int], at: int, before: bool) -> list[int]:
        return sorted((p for p in side if abs(p - at) < reach and (p < at) == before), key=lambda p: abs(p - at))[:MAX_LINES]

    lefts, rights = nearest(sides[0], x, True), nearest(sides[1], x, False)
    tops, bottoms = nearest(sides[2], y, True), nearest(sides[3], y, False)
    if not (lefts and rights and tops and bottoms):
        return None
    x1, x2, y1, y2 = (side.ravel() for side in np.meshgrid(lefts, rights, tops, bottoms))
    big = (x2 - x1 > 0.7 * scale) & (y2 - y1 > 0.7 * scale) & ((x2 - x1) * (y2 - y1) < 60 * scale**2)
    x1, x2, y1, y2 = x1[big], x2[big], y1[big], y2[big]
    if not len(x1):
        return None
    wide, deep = x2 - x1, y2 - y1
    covered = np.zeros((4, len(x1)))
    for walls, worth in space.walls:
        for side, part in enumerate((
            (walls.along_y[y2, x1] - walls.along_y[y1, x1]) / deep, (walls.along_y[y2, x2] - walls.along_y[y1, x2]) / deep,
            (walls.along_x[y1, x2] - walls.along_x[y1, x1]) / wide, (walls.along_x[y2, x2] - walls.along_x[y2, x1]) / wide,
        )):  # fmt: skip
            covered[side] = np.maximum(covered[side], worth * part)
    lies_over = np.zeros(len(x1))
    for box in near:
        w = np.minimum(x2, box.x2) - np.maximum(x1, box.x1)
        d = np.minimum(y2, box.y2) - np.maximum(y1, box.y1)
        lies_over += np.clip(w, 0, None) * np.clip(d, 0, None) / (wide * deep)
        close = 0.3 * scale
        for side, gap, shared in (
            (0, np.abs(x1 - box.x2), d / deep), (1, np.abs(x2 - box.x1), d / deep),
            (2, np.abs(y1 - box.y2), w / wide), (3, np.abs(y2 - box.y1), w / wide),
        ):  # fmt: skip
            covered[side] = np.maximum(covered[side], np.where(gap < close, 0.8 * np.clip(shared, 0, 1), 0))
    total = space.total
    edge = np.minimum(np.minimum(wide, deep) // 5, int(0.2 * scale) + 1)
    a, b, c, d = x1 + edge, x2 - edge, y1 + edge, y2 - edge
    inside = (total[d, b] - total[c, b] - total[d, a] + total[c, a]) / np.maximum((b - a) * (d - c), 1)
    foreign = np.zeros(len(x1))
    for other in names:
        if other is not name:
            foreign += (x1 < other.x) & (other.x < x2) & (y1 < other.y) & (other.y < y2)
    score = covered.mean(axis=0) + 0.3 * covered.min(axis=0) - 1.5 * lies_over - 3 * inside - 0.4 * foreign
    best = int(score.argmax())
    if score[best] < 0.55:
        return None
    return Box(float(x1[best]), float(y1[best]), float(x2[best]), float(y2[best]), float(covered[:, best].mean()))


def add_rooms(labels: list[Label], boxes: list[Box], names: list[Label], filled: np.ndarray, dark: np.ndarray, scale: float) -> None:
    """Puts the rooms without a size into both lists. The clearest room comes first."""
    if not names:
        return
    space, all_names = Space(filled, dark, scale), [*labels, *names]
    tries = [(name, room_around(name, boxes, all_names, space)) for name in names]
    while found := [(name, box) for name, box in tries if box]:
        name, new = max(found, key=lambda one: one[1].score)
        name.width, name.depth = (new.x2 - new.x1) / scale, (new.y2 - new.y1) / scale
        labels.append(name)
        boxes.append(new)
        # Only a room that touches the new one can change.
        tries = [
            (one, room_around(one, boxes, all_names, space) if min(box.x2, new.x2) > max(box.x1, new.x1) and min(box.y2, new.y2) > max(box.y1, new.y1) else box)
            for one, box in found if one is not name
        ]  # fmt: skip


# --- Doors and windows: the gaps in the walls ---


def _run_around(on: np.ndarray, at: int) -> tuple[int, int] | None:
    """Start and end of the part without a break that holds this place."""
    if not on[at]:
        return None
    off = np.flatnonzero(~on)
    before, after = off[off < at], off[off > at]
    return (int(before[-1]) + 1 if len(before) else 0), (int(after[0]) if len(after) else len(on))


class Gaps:
    """Finds the gaps of one wall, and tells if a gap holds a window."""

    def __init__(self, mask: np.ndarray, picture: Image.Image, scale: float):
        self.mask, self.scale = mask, scale
        # The thin lines of a window need the sharp picture, not the small one.
        self.light = np.asarray(picture.convert("L")).astype(np.int16)
        self.zoom = self.light.shape[1] / mask.shape[1]

    def of(self, vertical: bool, around: tuple[float, float], start: float, end: float):
        """(where the wall is, how much of it is wall, its gaps). `around` is the strip to search."""
        mask = self.mask if vertical else self.mask.T
        low, high = max(int(around[0]), 0), min(int(around[1]) + 1, mask.shape[1])
        first, last = max(int(start), 0), min(int(end), mask.shape[0])
        if high <= low or last <= first:
            return None
        covered = mask[first:last, low:high].mean(axis=0)
        best = covered.max()
        # The middle of the wall, not its face.
        full = covered > best - 0.05
        line = low + int(np.median(np.flatnonzero(full)))
        solid = mask[first:last, line]
        # A thick line of glass goes through a window from wall to wall. Only the full thickness then shows the gap.
        band = _run_around(covered > 0.3, line - low)
        if band and band[1] - band[0] > max(0.1 * self.scale, 2 * full[slice(*band)].sum()):
            line = low + sum(band) // 2
            solid = mask[first:last, low + band[0] : low + band[1]].mean(axis=1) > 0.6
        gaps, begin = [], None
        for position, wall in enumerate([*solid.tolist(), True]):
            if not wall and begin is None:
                begin = position
            elif wall and begin is not None:
                gaps.append((first + begin, first + position))
                begin = None
        return line, float(best), gaps

    def is_window(self, vertical: bool, line: float, gap: tuple[int, int]) -> bool:
        """A window has three or more lines along the wall: its two faces and the glass. A door has fewer."""
        light = self.light if vertical else self.light.T
        # The two faces of a thick outside wall are 0.3 m apart.
        reach = 0.16 * self.scale
        low, high = (int(max(side, 0) * self.zoom) for side in (line - reach, line + reach))
        edge = 0.2 * (gap[1] - gap[0])
        part = light[int((gap[0] + edge) * self.zoom) : int((gap[1] - edge) * self.zoom), low : high + 1]
        if part.size == 0 or part.shape[1] < 5:
            return False
        across = np.median(part, axis=0)
        lines, inside = 0, False
        for value in across < np.percentile(across, 80) - 40:
            lines += bool(value) and not inside
            inside = bool(value)
        return lines >= 3


def filled_walls(masks: list[np.ndarray], used: np.ndarray, scale: float, boxes: list[Box]) -> np.ndarray:
    """The mask with only the filled walls, where a door is a gap. Not each plan has one."""
    best = used, 0.35
    for mask in masks[:-1]:
        height, width = mask.shape
        walls = Walls(mask, max(2, int(0.15 * scale)))
        sides = []
        for box in boxes:
            x1, x2 = (int(np.clip(x, 0, width - 1)) for x in (box.x1, box.x2))
            y1, y2 = (int(np.clip(y, 0, height - 1)) for y in (box.y1, box.y2))
            if x2 > x1 and y2 > y1:
                sides += [(walls.along_x[y, x2] - walls.along_x[y, x1]) / (x2 - x1) for y in (y1, y2)]
                sides += [(walls.along_y[y2, x] - walls.along_y[y1, x]) / (y2 - y1) for x in (x1, x2)]
        # Dark furniture and floors also cover the inside of the rooms. Walls do not.
        covered = float(np.mean(sides)) - 2 * float(mask.mean()) if sides else 0
        if covered > best[1]:
            best = mask, covered
    return best[0]


# These rooms have no door to the outdoors, so a gap in their outer wall is a window.
_NO_WAY_OUT = ("bedroom", "mainBedroom", "toilet", "kitchen")


def find_openings(
    gaps: Gaps, boxes: list[Box], labels: list[Label], types: list[RoomType]
) -> list[ReadOpening]:
    scale = gaps.scale
    openings: list[ReadOpening] = []
    entrances = []

    def add(kind, vertical: bool, line: float, gap: tuple[float, float], unsure: bool) -> None:
        a, b = gap
        ends = dict(x1=line, y1=a, x2=line, y2=b) if vertical else dict(x1=a, y1=line, x2=b, y2=line)
        openings.append(ReadOpening(kind=kind, **ends, main_entrance=False, unsure=unsure))

    # The parts of each side that another room covers.
    inner: dict[tuple[int, str, bool], list[tuple[float, float]]] = {}
    for a, b in combinations(range(len(boxes)), 2):
        for vertical in (True, False):
            one, two = (a, b) if _start(boxes[a], vertical) < _start(boxes[b], vertical) else (b, a)
            face1, face2 = _end(boxes[one], vertical), _start(boxes[two], vertical)
            start = max(_start(boxes[one], not vertical), _start(boxes[two], not vertical))
            end = min(_end(boxes[one], not vertical), _end(boxes[two], not vertical))
            if abs(face2 - face1) > 0.45 * scale or end - start < 0.55 * scale:
                continue
            inner.setdefault((one, "end", vertical), []).append((start, end))
            inner.setdefault((two, "start", vertical), []).append((start, end))
            around = min(face1, face2) - 0.2 * scale, max(face1, face2) + 0.2 * scale
            wall = gaps.of(vertical, around, start, end)
            if wall is None:
                continue
            line, covered, found = wall
            if covered < 0.1:
                line, found = (face1 + face2) / 2, [(start, end)]
            to_balcony = "balcony" in (types[one], types[two])
            for gap in found:
                size = (gap[1] - gap[0]) / scale
                if size < 0.55:
                    continue
                if size <= 1.6 or to_balcony:
                    window = not to_balcony and gaps.is_window(vertical, line, gap)
                    entrance = not window and any(re.search("foyer|entr", labels[n].name, re.I) for n in (one, two))
                    # A living room has no door to its lobby or its dining place, only an open side.
                    shared = not entrance and {types[one], types[two]} <= {"living", "dining", "hall"}
                    kind = "window" if window else "passage" if shared else "door"
                    add(kind, vertical, line, gap, kind != "passage" and not 0.6 <= size <= 1.3)
                    if entrance:
                        entrances.append(openings[-1])
                else:
                    add("passage", vertical, line, gap, False)
    spaces = _spaces(boxes, scale)

    def is_outdoors(vertical: bool, side: str, at: float, gap: tuple[float, float]) -> bool:
        """True when no room and no space with no name is behind this gap."""
        behind, middle = at + (-0.5 if side == "start" else 0.5) * scale, (gap[0] + gap[1]) / 2
        x, y = (behind, middle) if vertical else (middle, behind)
        return not any(a < x < c and b < y < d for a, b, c, d in [*spaces, *((o.x1, o.y1, o.x2, o.y2) for o in boxes)])

    for number, box in enumerate(boxes):
        if types[number] == "balcony" or box.x2 <= box.x1:
            continue
        for vertical in (True, False):
            for side, line in (("start", _start(box, vertical)), ("end", _end(box, vertical))):
                taken = inner.get((number, side, vertical), [])
                for start, end in _free(_start(box, not vertical), _end(box, not vertical), taken):
                    wall = gaps.of(vertical, (line - 0.4 * scale, line + 0.4 * scale), start, end)
                    if wall is None:
                        continue
                    if wall[1] < 0.15:
                        # No wall here. `build_home` keeps a passage only if there is a space on the other side.
                        glass = types[number] in _NO_WAY_OUT and end - start > 0.6 * scale
                        glass = glass and is_outdoors(vertical, side, line, (start, end))
                        add("window" if glass else "passage", vertical, line, (start, end), glass)
                        continue
                    for gap in wall[2]:
                        size = (gap[1] - gap[0]) / scale
                        # Only the light line of the window can be there, or nothing.
                        glass = is_outdoors(vertical, side, line, gap) and (size > 1.3 or types[number] in _NO_WAY_OUT)
                        if 0.4 <= size <= 4 and (glass or gaps.is_window(vertical, wall[0], gap)):
                            add("window", vertical, wall[0], gap, False)
                        elif 0.6 <= size <= 1.3:
                            add("door", vertical, wall[0], gap, True)
                        elif size > 1.3:
                            add("passage", vertical, wall[0], gap, False)
    for vertical, at, start, end in _sides_of_spaces(spaces, scale):
        wall = gaps.of(vertical, (at - 0.25 * scale, at + 0.25 * scale), start, end)
        for gap in [(start, end)] if wall is None or wall[1] < 0.15 else wall[2]:
            if gap[1] - gap[0] >= 0.6 * scale:
                add("passage", vertical, at, gap, False)
    if entrances:
        main = max(entrances, key=lambda o: abs(o.x2 - o.x1) + abs(o.y2 - o.y1))
        openings[openings.index(main)] = main.model_copy(update={"main_entrance": True})
    return openings


def _spaces(boxes: list[Box], scale: float) -> list[tuple[float, float, float, float]]:
    """The spaces with no name between the rooms: left, top, right and bottom."""
    real = [box for box in boxes if box.x2 > box.x1]
    if not real:
        return []
    gap = min(WALL_GAP * scale, 0.4 * min(min(box.x2 - box.x1, box.y2 - box.y1) for box in real))

    corners = [(box.x1, box.y1, box.x2, box.y2) for box in real]

    def middle(axis: int) -> dict[float, float]:
        values = [value for box in corners for value in (box[axis], box[axis + 2])]
        groups = wall_lines(values, corners, axis, gap, gap * THICK_WALL / WALL_GAP)
        return {value: sum(group) / len(group) for group in groups for value in group}

    # The two faces of a wall become one line, as in `build_home`.
    xs, ys = middle(0), middle(1)
    rooms = [(xs[box.x1], ys[box.y1], xs[box.x2], ys[box.y2]) for box in real]
    return spaces_between([[(a, b), (c, b), (c, d), (a, d)] for a, b, c, d in rooms], MIN_PASSAGE * scale)


def _sides_of_spaces(spaces: list[tuple[float, float, float, float]], scale: float) -> list[tuple[bool, float, float, float]]:
    """(vertical, where, from, to) of each line where two spaces with no name touch."""
    sides = []
    for one, two in permutations(spaces, 2):
        for vertical, axis in ((True, 0), (False, 1)):
            start, end = max(one[1 - axis], two[1 - axis]), min(one[3 - axis], two[3 - axis])
            if abs(one[axis + 2] - two[axis]) < 1 and end - start >= 0.4 * scale:
                sides.append((vertical, two[axis], start, end))
    return sides


def _start(box: Box, vertical: bool) -> float:
    return box.x1 if vertical else box.y1


def _end(box: Box, vertical: bool) -> float:
    return box.x2 if vertical else box.y2


def _free(start: float, end: float, taken: list[tuple[float, float]]) -> list[tuple[float, float]]:
    free = []
    for a, b in sorted(taken):
        if a > start:
            free.append((start, a))
        start = max(start, b)
    if end > start:
        free.append((start, end))
    return free


# --- The two questions of the workflow ---


def _work(image: Image.Image, labels: list[Label], side: int) -> tuple[Image.Image, list[Label], float]:
    """A smaller picture is faster, and 1 pixel is still only some centimetres."""
    factor = min(side / max(image.size), 1)
    small = image.resize((max(int(image.width * factor), 1), max(int(image.height * factor), 1)))
    moved = [Label(**{**vars(label), "x": label.x * factor, "y": label.y * factor}) for label in labels]
    return small, moved, factor


def find_plans(image: Image.Image, words: list[Word], number: int) -> Found:
    """The homes on one page. `number` is only for the title. Two homes are two groups of rooms with space between them."""
    labels = labels_of(words)
    nothing = Found(is_floor_plan=False, what_it_shows="", plans=[])
    if len(labels) < MIN_ROOMS:
        return nothing
    small, moved, factor = _work(image, labels, FIND_SIDE)
    masks = wall_masks(small)
    if not masks:
        return nothing
    mask, scale = fit_scale(masks, moved)
    if not scale:
        return nothing
    boxes = place_rooms(mask, scale, moved)
    _, names, _ = _work(image, names_alone(words, labels), FIND_SIDE)
    add_rooms(moved, boxes, names, filled_walls(masks, mask, scale, boxes), masks[-1], scale)
    groups = [{n} for n in range(len(boxes)) if boxes[n].x2 > boxes[n].x1]
    for a, b in combinations(range(len(boxes)), 2):
        one, two = boxes[a], boxes[b]
        apart = max(one.x1 - two.x2, two.x1 - one.x2, one.y1 - two.y2, two.y1 - one.y2)
        if apart < 1.0 * scale:
            joined = [group for group in groups if a in group or b in group]
            if len(joined) == 2:
                groups.remove(joined[1])
                joined[0] |= joined[1]
    plans = []
    lines = lines_of(words)
    text_height = float(np.median([label.height for label in labels]))
    for group in groups:
        if len(group) < MIN_ROOMS:
            continue
        inside = [boxes[n] for n in group]
        room = 1.2 * scale
        edges = [min(b.x1 for b in inside) - room, min(b.y1 for b in inside) - room,
                 max(b.x2 for b in inside) + room, max(b.y2 for b in inside) + room]  # fmt: skip
        left, top, right, bottom = (int(edge / factor) for edge in edges)
        plans.append(
            FoundPlan(page=1, label="", left=max(left, 0), top=max(top, 0),
                      right=min(right, image.width), bottom=min(bottom, image.height))
        )  # fmt: skip
    name_plans(plans, lines, image.height, number, text_height)
    return Found(is_floor_plan=bool(plans), what_it_shows="", plans=plans)


def name_plans(plans: list[FoundPlan], lines: list[Word], height: int, number: int, text_height: float | None) -> None:
    """Sort the plans of a page, and give each one its title."""
    if not plans:
        return
    if text_height is None:
        text_height = float(np.median([line.height for line in lines])) if lines else 1
    plans.sort(key=lambda plan: (plan.top // max(height // 3, 1), plan.left))
    titles = [_title(lines, plan, plans, text_height) for plan in plans]
    shared = "" if all(titles) else max(titles, key=len)
    for count, (plan, title) in enumerate(zip(plans, titles, strict=True), start=1):
        # One title for a whole floor of homes is not the name of one home.
        plan.label = title if title and not shared else f"{shared or 'Page ' + str(number)}, plan {count}"
        if len(plans) == 1 and not title:
            plan.label = f"Plan on page {number}"


_TITLE = re.compile(r"^\d+(st|nd|rd|th)$|\b(typical|type|unit|\d(\.\d)? ?(bhk|bed)|plan|block|tower|villa|penthouse|apartment|flat|floor|level|house|home)\b", re.I)
_NO_TITLE = re.compile(r"\barea\b|sq\.? ?(m|f)|key ?plan|floor no|\blift\b|lobby|note", re.I)


def _title(lines: list[Word], plan: FoundPlan, plans: list[FoundPlan], text_height: float) -> str:
    """The large text above, below or beside a plan, for example "Block A Unit Plan"."""

    def far(line: Word, box: FoundPlan) -> float:
        return max(box.left - line.x, line.x - box.right, 0) + max(box.top - line.y, line.y - box.bottom, 0)

    large = [
        line for line in lines
        if line.height > 1.6 * text_height and _TITLE.search(line.text) and not _NO_TITLE.search(line.text)
        and min(plans, key=lambda other: far(line, other)) is plan
    ]  # fmt: skip
    if not large:
        return ""
    # The nearest line, and the lines that start below each other with it, or have the same middle.
    title = [min(large, key=lambda line: far(line, plan))]
    for line in sorted(large, key=lambda line: abs(line.y - title[0].y)):
        near = min(abs(line.y - other.y) for other in title)
        in_line = min(abs(line.x1 - title[0].x1), abs(line.x - title[0].x)) < line.height
        if line not in title and in_line and near < 2.2 * line.height:
            title.append(line)
    return " ".join(line.text for line in sorted(title, key=lambda line: line.y)[:4])[:120]


def _at_an_opening(piece: Piece, openings: list[ReadOpening], scale: float) -> bool:
    """A window also is a long thin box at a wall, but it is not a TV."""
    wide, deep = (piece.depth, piece.width) if piece.turn % 180 else (piece.width, piece.depth)
    reach = 0.3 * scale
    return any(
        min(o.x1, o.x2) < piece.x + wide / 2 + reach and max(o.x1, o.x2) > piece.x - wide / 2 - reach
        and min(o.y1, o.y2) < piece.y + deep / 2 + reach and max(o.y1, o.y2) > piece.y - deep / 2 - reach
        for o in openings
        if o.kind != "passage"
    )  # fmt: skip


def _with_main_door(openings: list[ReadOpening], sides: Sides) -> list[ReadOpening]:
    """Many homes have no foyer. Then the door from outdoors into the hall or the living room is the entrance."""
    if any(one.main_entrance for one in openings):
        return openings
    ways = []
    for number, one in enumerate(openings):
        if one.kind == "door" and sides.outdoors(one):
            types = {sides.rooms[n].type for n in sides.of(one) if n is not None}
            if types & {"hall", "living"}:
                ways.append(("hall" not in types, number))
    if not ways:
        return openings
    main = min(ways)[1]
    return [one.model_copy(update={"main_entrance": True}) if n == main else one for n, one in enumerate(openings)]


def read_plan(image: Image.Image, words: list[Word]) -> TracedReading:
    """`words` must be in pixels of this picture."""
    labels = labels_of(words)
    empty = TracedReading(unit=None, rooms=[], openings=[], dimensions=[], north_arrow=None,
                    wall_height_text=None, address=None, floors=None, unit_floor=None)  # fmt: skip
    if not labels:
        return empty
    small, moved, factor = _work(image, labels, READ_SIDE)
    masks = wall_masks(small)
    if not masks:
        return empty
    mask, scale = fit_scale(masks, moved)
    if not scale:
        return empty
    boxes = place_rooms(mask, scale, moved)
    filled = filled_walls(masks, mask, scale, boxes)
    if filled is not mask:
        boxes = place_rooms(mask, scale, moved, filled)
    _, names, _ = _work(image, names_alone(words, labels), READ_SIDE)
    add_rooms(moved, boxes, names, filled, masks[-1], scale)
    labels = moved
    types = [type_of(label.name) for label in labels]
    rooms = []
    for number, (label, box, kind) in enumerate(zip(labels, boxes, types, strict=True), start=1):
        corners = [(box.x1, box.y1), (box.x2, box.y1), (box.x2, box.y2), (box.x1, box.y2)]
        rooms.append(
            ReadRoom(
                name=label.name or f"Room {number}", type=kind,
                corners=[ReadPoint(x=x / factor, y=y / factor) for x, y in corners],
                width_text=label.width_text or None, depth_text=label.depth_text or None,
                # With few walls on its sides, the place of the room is a guess.
                unsure=label.unsure or box.score < 0.5,
            )  # fmt: skip
        )
    units = [label.unit for label in labels]
    openings = [
        opening.model_copy(update={side: getattr(opening, side) / factor for side in ("x1", "y1", "x2", "y2")})
        for opening in find_openings(Gaps(filled, image, scale), boxes, labels, types)
    ]
    light = cv2.resize(np.asarray(image.convert("L")), filled.shape[::-1], interpolation=cv2.INTER_AREA if factor < 1 else cv2.INTER_CUBIC)
    swings = [swing.larger(1 / factor) for swing in find_swings(light, filled, scale)]
    openings = with_swings(openings, rooms, swings, scale / factor)
    openings = with_glass(openings, rooms, np.asarray(image.convert("L")), scale / factor)
    openings = _with_main_door(with_known_sides(openings, rooms, scale / factor), Sides(rooms, scale / factor))
    printed = [(word.x1, word.y1, word.x2, word.y2) for word in words]
    areas = [((box.x1 / factor, box.y1 / factor, box.x2 / factor, box.y2 / factor), kind if len(boxes) <= HOME else None)
             for box, kind in zip(boxes, types, strict=True)]  # fmt: skip
    blocks, pieces = trace_home(image, filled, factor, scale, areas, printed)
    pieces = [piece for piece in pieces if piece.kind != "tvUnit" or not _at_an_opening(piece, openings, scale / factor)]
    return empty.model_copy(
        update={
            "unit": max(set(units), key=units.count), "rooms": rooms, "openings": openings,
            "walls": [ReadLine(x1=b.x1, y1=b.y1, x2=b.x2, y2=b.y2) for b in blocks],
            "furniture": [
                ReadPiece(kind=p.kind, x=p.x, y=p.y, width=p.width, depth=p.depth, turn=p.turn) for p in pieces
            ],
        }  # fmt: skip
    )
