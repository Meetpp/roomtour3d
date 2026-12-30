"""The files of a plan: check them, turn them into page images, and keep them private."""

import io
import math
import threading
from collections.abc import Iterator
from functools import lru_cache
from pathlib import Path
from typing import Any

import boto3
import pypdfium2 as pdfium
import pypdfium2.raw as pdfium_c
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from PIL import Image, ImageOps, UnidentifiedImageError
from pillow_heif import register_heif_opener

from app.config import settings

register_heif_opener()

MAX_FILE_BYTES = 50 * 1024 * 1024
# We read all pages. A file with more is refused, because it would keep the server busy for minutes.
MAX_PAGES = 100
MAX_PIXELS = 100_000_000
LONG_SIDE = 3000
PERMITTED = "Add a PDF, JPG, PNG, WebP or HEIC file of 50 MB or less."
CANNOT_OPEN = "We cannot open this file. It can be damaged or have a password. Add a different file."
# The type that Pillow finds in the content -> the ending and the content type of our copy.
IMAGE_TYPES = {
    "JPEG": ("jpg", "image/jpeg"),
    "MPO": ("jpg", "image/jpeg"),  # Some phones save a JPG with a second picture inside.
    "PNG": ("png", "image/png"),
    "WEBP": ("webp", "image/webp"),
    "HEIF": ("heic", "image/heic"),
}
CONTENT_TYPES = dict([("pdf", "application/pdf"), *IMAGE_TYPES.values()])

# PDFium is not safe with two threads at the same time.
_pdf_lock = threading.Lock()


class PlanError(Exception):
    """The plan cannot be read. The text is for the user."""


def kind_of(data: bytes) -> str:
    """The real type, from the content. The file name and the content type can lie."""
    if not data or len(data) > MAX_FILE_BYTES:
        raise PlanError(PERMITTED)
    if data[:1024].lstrip().startswith(b"%PDF-"):
        return "pdf"
    try:
        with Image.open(io.BytesIO(data), formats=["JPEG", "PNG", "WEBP", "HEIF"]) as image:
            if image.width * image.height > MAX_PIXELS:
                raise PlanError("The picture is too large. Use one with less than 100 megapixels.")
            return IMAGE_TYPES[image.format or ""][0]
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError, KeyError, SyntaxError) as error:
        raise PlanError(PERMITTED) from error


def page_images(data: bytes, kind: str) -> Iterator[Image.Image]:
    """All pages as pictures, one at a time: together they can fill the memory of the server."""
    try:
        if kind == "pdf":
            yield from _pdf_pages(data)
            return
        with Image.open(io.BytesIO(data)) as image:
            # A phone saves the rotation as a note. Turn the picture itself.
            page = ImageOps.exif_transpose(image).convert("RGB")
        page.thumbnail((LONG_SIDE, LONG_SIDE))
        yield page
    except (pdfium.PdfiumError, Image.DecompressionBombError, OSError, ValueError, SyntaxError) as error:
        raise PlanError(CANNOT_OPEN) from error


def _pdf_pages(data: bytes) -> Iterator[Image.Image]:
    # The lock is free between two pages, so a long file does not stop the other users.
    with _pdf_lock:
        pdf = pdfium.PdfDocument(data)
        count = len(pdf)
    try:
        if count == 0:
            raise PlanError("This PDF has no pages. Add a different file.")
        if count > MAX_PAGES:
            raise PlanError(f"This PDF has {count} pages. The limit is {MAX_PAGES}. Add a PDF with only the plan pages.")
        for number in range(count):
            with _pdf_lock:
                page = pdf[number]
                scale = LONG_SIDE / max(*page.get_size(), 1)
                picture = page.render(scale=scale).to_pil().convert("RGB")
                page.close()
            yield picture
    finally:
        with _pdf_lock:
            pdf.close()


PrintedWord = tuple[str, float, float, float, float, int]


def turned(box: tuple[float, float, float, float], turn: int) -> tuple[float, float, float, float]:
    """Turn a box so that text which reads up (1) or down (-1) reads to the right. The other turn is the way back."""
    x1, y1, x2, y2 = box
    return {0: box, 1: (-y2, x1, -y1, x2), -1: (y1, -x2, y2, -x1)}[turn]


def pdf_words(data: bytes) -> list[list[PrintedWord]]:
    """The printed text of each page: text, left, top, right, bottom, as parts of the page from 0 to 1.

    The last value is the direction: 0 is normal, 1 reads up, -1 reads down.
    """
    pages = []
    with _pdf_lock:
        try:
            pdf = pdfium.PdfDocument(data)
        except pdfium.PdfiumError as error:
            raise PlanError(CANNOT_OPEN) from error
        try:
            for number in range(min(len(pdf), MAX_PAGES)):
                pages.append(_words_of(pdf[number]))
        finally:
            pdf.close()
    return pages


def page_sizes(data: bytes) -> list[float]:
    """The longer side of each page, in points."""
    with _pdf_lock:
        pdf = pdfium.PdfDocument(data)
        try:
            return [max(pdf.get_page_size(number)) for number in range(min(len(pdf), MAX_PAGES))]
        finally:
            pdf.close()


def _words_of(page: pdfium.PdfPage) -> list[PrintedWord]:
    # Letter by letter, because PDFium repeats letters when it returns the text of an area.
    left, bottom, right, top = page.get_mediabox()
    # The picture of a page shows only this part of it.
    a, b, c, d = page.get_cropbox()
    left, bottom, right, top = max(left, a), max(bottom, b), min(right, c), min(top, d)
    wide, high = right - left, top - bottom
    quarters = page.get_rotation() // 90 % 4
    text = page.get_textpage()
    words: list[list] = []
    fresh = True
    for index in range(min(text.count_chars(), 20_000)):
        letter = text.get_text_range(index, 1)
        if not letter.strip():
            fresh = True
            continue
        x1, y1, x2, y2 = text.get_charbox(index, loose=True)
        quarter = (round(math.degrees(pdfium_c.FPDFText_GetCharAngle(text, index)) / 90) + quarters) % 4
        spot, down = (x1 - left, top - y2, x2 - left, top - y1), high
        for _ in range(quarters):
            # The PDF can turn the full page to the right. Then the top of the page is its right side.
            spot, down = (down - spot[3], spot[0], down - spot[1], spot[2]), wide + high - down
        turn = {3: 1, 1: -1}.get(quarter, 0)
        # All text reads to the right here, also the text of a narrow room that the plan prints vertically.
        box = turned(spot, turn)
        last = words[-1] if words else None
        tall = max(box[3] - box[1], 0.1)
        if (
            fresh or last is None or last[5] != turn
            or abs(last[4] - box[3]) > 0.3 * tall or not -tall < box[0] - last[3] < 0.3 * tall
        ):  # fmt: skip
            words.append([letter, *box, turn])
        else:
            last[0] += letter
            last[2], last[3], last[4] = min(last[2], box[1]), max(last[3], box[2]), max(last[4], box[3])
        fresh = False
    if quarters % 2:
        wide, high = high, wide
    result = []
    for word, *box, turn in words:
        x1, y1, x2, y2 = turned(tuple(box), -turn)
        result.append((word, x1 / wide, y1 / high, x2 / wide, y2 / high, turn))
    return result


def to_jpeg(image: Image.Image) -> bytes:
    out = io.BytesIO()
    image.save(out, "JPEG", quality=88)
    return out.getvalue()


# --- Storage: Amazon S3, or a private folder on a laptop with no AWS keys ---


class StorageError(Exception):
    """The file store does not answer."""


def _uses_s3() -> bool:
    # On the server the keys can be empty, because the machine has a role.
    return bool(settings.s3_bucket_name and (settings.aws_access_key_id or settings.is_production))


@lru_cache
def _s3() -> Any:
    key, secret = settings.aws_access_key_id, settings.aws_secret_access_key
    return boto3.client(
        "s3",
        region_name=settings.aws_region,
        aws_access_key_id=key.get_secret_value() if key else None,
        aws_secret_access_key=secret.get_secret_value() if secret else None,
        config=Config(connect_timeout=5, read_timeout=20, retries={"max_attempts": 2}),
    )


def _path(name: str) -> Path:
    return Path(settings.files_dir) / name


def save_file(name: str, data: bytes, content_type: str) -> None:
    """`name` comes only from our own random ids, never from the user."""
    try:
        if _uses_s3():
            _s3().put_object(Bucket=settings.s3_bucket_name, Key=name, Body=data, ContentType=content_type)
        else:
            path = _path(name)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
    except (BotoCoreError, ClientError, OSError) as error:
        raise StorageError("The file was not saved.") from error


def delete_folder(folder: str) -> None:
    """Deletes every file under `folder`, for example plans/<id>/. Our own ids only."""
    try:
        if _uses_s3():
            pages = _s3().get_paginator("list_objects_v2").paginate(Bucket=settings.s3_bucket_name, Prefix=folder)
            for found in pages:
                keys = [{"Key": item["Key"]} for item in found.get("Contents", [])]
                if keys:
                    _s3().delete_objects(Bucket=settings.s3_bucket_name, Delete={"Objects": keys})
        else:
            path = _path(folder)
            for file in sorted(path.rglob("*"), reverse=True) if path.exists() else []:
                file.unlink() if file.is_file() else file.rmdir()
            if path.exists():
                path.rmdir()
    except (BotoCoreError, ClientError, OSError) as error:
        raise StorageError("The files were not deleted.") from error


def load_file(name: str) -> bytes:
    try:
        if _uses_s3():
            return _s3().get_object(Bucket=settings.s3_bucket_name, Key=name)["Body"].read()
        return _path(name).read_bytes()
    except (BotoCoreError, ClientError, OSError) as error:
        raise StorageError("The file was not loaded.") from error
