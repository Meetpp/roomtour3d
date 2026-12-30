"""Reads the printed text of a picture, for photos and scanned plans. It runs on our own server."""

import re
import threading
from difflib import SequenceMatcher
from functools import lru_cache
from typing import Any

import numpy as np
from PIL import Image

from app.plan_rules import Word, type_of

# One picture at a time: the text models need about 1 GB of memory.
_lock = threading.Lock()
TILE, OVERLAP = 1600, 200
ENLARGE = 2000  # pixels of the longer side: the letters of a smaller picture are too small to read

# Names that plans print often. The letters of a small picture are often wrong, for example "TOALET".
_NAMES = """
BEDROOM, BED ROOM, BEDRM, MASTER BEDROOM, MASTER BED ROOM, M. BEDROOM, GUEST BEDROOM, GUEST ROOM, KIDS ROOM, CHILDREN BEDROOM,
TOILET, TOILETS, ATT. TOILET, ATT. BATH, ATT. TOI., C. TOILET, CO. TOILET, COMMON TOILET, G. TOILET, POWDER ROOM, BATHROOM, BATH ROOM,
ATT. DRESS & TOILET, DRESS & TOILET, DRESSING ROOM, DRESSING, WARDROBE, WALK IN CLOSET, WASH, WASH AREA, WASHYARD, WASH YARD, UTILITY, UTILITY AREA, LAUNDRY,
STORE, STORE ROOM, STORAGE, PANTRY, KITCHEN, KITCHEN / DINING, KITCHEN & DINING, KITCHEN & STORE, OPEN KITCHEN, DINING, DINING ROOM, DINING AREA,
LIVING, LIVING ROOM, LIVING / DINING, LIVING & DINING, LIVING AND DINING, DRAWING, DRAWING ROOM, DRAWING / DINING, FAMILY ROOM, FAMILY LOUNGE, LOUNGE, LOUNGE AREA,
BALCONY, STANDING BALCONY, WIDE STANDING BALCONY, BALCONY BELOW, TERRACE, OPEN TERRACE, DECK, SIT OUT, PLANTER, SPACE FOR PLANTER, PLUNGE POOL,
FOYER, PERSONAL FOYER, PRIVATE FOYER, COMMON FOYER, ENTRANCE FOYER, ENTRANCE, ENTRY, VESTIBULE, OPEN VESTIBULE, PASSAGE, WIDE PASSAGE, LOBBY, CORRIDOR,
POOJA, POOJA ROOM, PRAYER ROOM, STUDY, STUDY ROOM, POOJA / STUDY ROOM, WORK SPACE, HOME OFFICE, STAIRCASE, STAIRS, SHOES RACK, GARAGE, PORCH, DOUBLE HEIGHT,
OFFICE, RECEPTION, SHOP, SHOWROOM, MEETING ROOM, CONFERENCE ROOM, WAITING AREA, LIFT, LIFT LOBBY, DUCT, A.C. DUCT, SERVICE AREA, SERVANT ROOM
"""
_LOOKS_LIKE = str.maketrans("0158|$", "OISBIS")


@lru_cache
def _engine() -> Any:
    # Imported here, because most plans are PDFs with text and never need it.
    from rapidocr import RapidOCR

    return RapidOCR(params={"Global.log_level": "warning", "EngineConfig.onnxruntime.intra_op_num_threads": 2})


def _letters(text: str) -> str:
    return re.sub(r"[\W_]", "", text.upper().translate(_LOOKS_LIKE))


# BEDROOM and BED ROOM have the same letters: the first one stays.
_KNOWN = {_letters(name): name.strip() for name in reversed(_NAMES.replace("\n", " ").split(","))}

_WORDS = {word for name in _KNOWN.values() for word in re.findall(r"[A-Z]{3,}", name)} | {"HALL", "WORK", "ATT", "TOI", "TERRACE"}


def _nearest(text: str) -> tuple[float, str]:
    """How much the text looks like the nearest usual name, from 0 to 1, and that name."""
    letters = _letters(text)
    return max((SequenceMatcher(None, letters, known, autojunk=False).ratio(), known) for known in _KNOWN)


def repaired(text: str) -> str:
    """The usual name that this text almost is. Any other text stays as it is."""
    text = text.strip()
    # The number of a bedroom can follow. A small 1 looks like a T: "BEDROOMT" is BEDROOM 1.
    match = re.fullmatch(r"(.*?[^\W\d_].*?)([\s-]*(?:\d|I{1,3})|[Tl|])?", text)
    if not match or len(_letters(match[1])) < 4 or re.search(r"\d\s*['\"°]", text):
        return text
    parts = re.findall(r"[^\W_]{3,}", text)
    if parts and all(part.upper() in _WORDS for part in parts):
        return text
    name, number = match[1], match[2] or ""
    if number and "BED" not in _nearest(name)[1]:
        name, number = text, ""
    likeness, near = _nearest(name)
    # A text that names a room of a different kind can be another language, or a name that is not in the list.
    kind = type_of(name)
    if likeness < (0.72 if kind == "other" else 0.7 if kind == type_of(_KNOWN[near]) else 0.85):
        return text
    if likeness == 1 and not re.search(r"\d", name):
        near = name  # As the plan prints it.
    else:
        near = _KNOWN[near]
    return near + (" 1" if number in ("T", "l", "|") else number)


def _starts(length: int) -> list[int]:
    return [0] if length <= TILE else [*range(0, length - TILE, TILE - OVERLAP), length - TILE]


def one_direction(texts: list[tuple[str, float, str, float]]) -> tuple[int, list[str]]:
    """The turned texts of a plan all run down (-1) or all up (1), because one text alone can look right upside down.

    Each item has the text as it runs down, how sure the reader is, and the same two when it runs up.
    """
    is_up = sum(up for _, _, _, up in texts) > sum(down for _, down, _, _ in texts)
    return (1, [text for _, _, text, _ in texts]) if is_up else (-1, [text for text, _, _, _ in texts])


def read_words(image: Image.Image) -> list[Word]:
    """In parts, because the small text of a plan disappears when the picture is made smaller."""
    words: list[Word] = []
    turned: list[tuple[str, float, str, float]] = []  # one for each word that has a turn
    more = max(ENLARGE / max(image.size), 1)
    image = image.convert("RGB").resize((round(image.width * more), round(image.height * more)), Image.Resampling.LANCZOS)
    pixels = np.asarray(image)[:, :, ::-1]
    for top in _starts(image.height):
        for left in _starts(image.width):
            part = np.ascontiguousarray(pixels[top : top + TILE, left : left + TILE])
            with _lock:
                found = _engine()(part, use_det=True, use_cls=False, use_rec=True)
            if found.boxes is None or found.txts is None:
                continue
            for box, text, score in zip(found.boxes, found.txts, found.scores, strict=True):
                if text.strip() in ("O", "o", "0", "〇"):
                    continue  # A round table or a lamp.
                (x1, y1), (x2, y2) = box.min(axis=0), box.max(axis=0)
                turn = 0
                if len(text) > 2 and y2 - y1 > 1.6 * (x2 - x1):
                    # The reader takes high and narrow text as text that runs down. It can also run up.
                    turn = len(turned) + 1
                    high = part[max(int(y1) - 2, 0) : int(y2) + 3, max(int(x1) - 2, 0) : int(x2) + 3]
                    with _lock:
                        up = _engine()(np.ascontiguousarray(np.rot90(high, -1)), use_det=False, use_cls=False, use_rec=True)
                    turned.append((text, score, up.txts[0] if up.txts else "", up.scores[0] if up.txts else 0))
                word = Word(text=text, x1=x1 + left, y1=y1 + top, x2=x2 + left, y2=y2 + top, turn=turn)
                # Two parts share a strip, so they can both find the same text. Keep the longer one.
                same = next((w for w in words if _overlap(w, word) > 0.5), None)
                if same is None:
                    words.append(word)
                elif word.x2 - word.x1 > same.x2 - same.x1:
                    words[words.index(same)] = word
    way, texts = one_direction(turned)
    result = []
    for word in words:
        text, turn = (texts[word.turn - 1], way) if word.turn else (word.text, 0)
        places = {side: getattr(word, side) / more for side in ("x1", "y1", "x2", "y2")}
        result.append(Word(text=repaired(text), turn=turn, **places))
    return result


def sideways(words: list[Word]) -> int:
    """1: the full picture reads up. -1: it reads down. 0: it is upright, also when a narrow room has a turned name."""
    texts = [word for word in words if len(re.sub(r"[\W_]", "", word.text)) > 2]
    for turn in (1, -1):
        if sum(word.turn == turn for word in texts) >= max(3, 0.7 * len(texts)):
            return turn
    return 0


def _overlap(a: Word, b: Word) -> float:
    wide, high = min(a.x2, b.x2) - max(a.x1, b.x1), min(a.y2, b.y2) - max(a.y1, b.y1)
    if wide <= 0 or high <= 0:
        return 0
    return wide * high / min((a.x2 - a.x1) * a.height, (b.x2 - b.x1) * b.height)
