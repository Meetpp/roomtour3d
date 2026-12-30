"""Separates a page into its drawings by the empty space between them.

A building is never crossed by an empty band, but two versions of one flat, a plan and its table, or
four floors on one page are. No AI, only measuring. All values are in pixels of the picture that comes in.
"""

import cv2
import numpy as np
from PIL import Image

Box = tuple[int, int, int, int]
SPACE = 0.011  # of the page: ink that is closer is one drawing
SMALLEST = 0.1  # of the longer side of the page


def drawings(image: Image.Image, texts: list[tuple[float, float, float, float]]) -> list[Box]:
    """The drawings of a page, the largest first. `texts` are the places of its printed words."""
    light = np.asarray(image.convert("L"))
    side = max(light.shape)
    # Lines and walls are darker than what is beside them. The edge of a coloured page is not.
    size = max(int(0.012 * side), 5) | 1
    ink = (cv2.morphologyEx(light, cv2.MORPH_BLACKHAT, np.ones((size, size), np.uint8)) > 30).astype(np.uint8)
    for x1, y1, x2, y2 in texts:
        ink[max(int(y1) - 1, 0) : int(y2) + 2, max(int(x1) - 1, 0) : int(x2) + 2] = 0
    reach = max(int(SPACE * side), 3)
    joined = cv2.dilate(ink, np.ones((reach, reach), np.uint8))
    count, _, stats, _ = cv2.connectedComponentsWithStats(joined, connectivity=8)
    half = reach // 2
    boxes: list[Box] = []
    for x, y, w, h, _ in stats[1:count]:
        # A single line is a rule of the page. A frame around the full page is no drawing.
        if min(w, h) > 3 * reach and not (w > 0.95 * light.shape[1] and h > 0.95 * light.shape[0]):
            boxes.append((int(x) + half, int(y) + half, int(x + w) - half, int(y + h) - half))
    boxes = _merged(boxes)
    found = [
        box for box in boxes
        if max(box[2] - box[0], box[3] - box[1]) > SMALLEST * side and min(box[2] - box[0], box[3] - box[1]) > 0.4 * SMALLEST * side
        and _drawn(ink[box[1] : box[3], box[0] : box[2]])
    ]  # fmt: skip
    return sorted(found, key=lambda box: -(box[2] - box[0]) * (box[3] - box[1]))


def _merged(boxes: list[Box]) -> list[Box]:
    """The core of an office stands free inside its outer wall, and it is a part of the same drawing."""
    boxes = sorted(boxes, key=lambda box: -(box[2] - box[0]) * (box[3] - box[1]))
    merged: list[Box] = []
    for box in boxes:
        for n, other in enumerate(merged):
            if inside(box, other) > 0.3:
                merged[n] = min(box[0], other[0]), min(box[1], other[1]), max(box[2], other[2]), max(box[3], other[3])
                break
        else:
            merged.append(box)
    return merged if len(merged) == len(boxes) else _merged(merged)


def inside(box: Box, other: Box) -> float:
    """How much of `box` is in `other`."""
    wide, deep = min(box[2], other[2]) - max(box[0], other[0]), min(box[3], other[3]) - max(box[1], other[1])
    return max(wide, 0) * max(deep, 0) / max((box[2] - box[0]) * (box[3] - box[1]), 1)


def apart(image: Image.Image, box: Box, other: Box) -> bool:
    """True when nothing is drawn between two drawings, also no pale wall."""
    x1, x2 = min(box[2], other[2]), max(box[0], other[0])
    y1, y2 = min(box[3], other[3]), max(box[1], other[1])
    if x2 > x1 and y2 > y1:
        return True  # One is above and beside the other.
    if x2 > x1:
        strip = x1, max(box[1], other[1]), x2, min(box[3], other[3])
    elif y2 > y1:
        strip = max(box[0], other[0]), y1, min(box[2], other[2]), y2
    else:
        return False
    part = np.asarray(image.crop(strip).convert("L"))
    if min(part.shape) < 3:
        return False
    change = cv2.morphologyEx(part, cv2.MORPH_GRADIENT, np.ones((3, 3), np.uint8))
    return float((change > 10).mean()) < 0.06


def _drawn(ink: np.ndarray) -> bool:
    """A plan has long straight lines in both directions. A photo and a logo do not."""
    total = cv2.countNonZero(ink)
    if not total:
        return False
    long = max(int(0.06 * max(ink.shape)), 12)
    across = cv2.countNonZero(cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((1, long), np.uint8)))
    down = cv2.countNonZero(cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((long, 1), np.uint8)))
    return min(across, down) > 0.04 * total and across + down > 0.2 * total
