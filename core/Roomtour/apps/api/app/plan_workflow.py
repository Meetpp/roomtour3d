"""The master workflow of F1: from the file to a plan that the user can check.

The steps always run in this order, so code runs them and not an AI agent:
file -> pages -> find the plans -> (the user selects one) -> read -> calculate -> check.
Each run saves its result only if no newer run started.

Two readers can find and read a plan: our engine, and the AI that the Room Tour 3D admin selected.
`Run` asks the first one, and the other one when the first one fails. No text for a user tells which one it was.
"""

import io
import logging
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from typing import Literal, TypeVar

from PIL import Image
from pydantic import BaseModel, PrivateAttr, ValidationError
from sqlalchemy import or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app import plan_ai, plan_drawing, plan_ocr, plan_rules
from app.ai_client import COMPANIES, AiError, ChosenAi
from app.ai_settings import readers, record
from app.credits import refund
from app.db import SessionLocal
from app.home_format import Home, Scope
from app.models import Plan, PlanStatus, ServiceAnswer, now
from app.plan_files import (
    CONTENT_TYPES,
    PlanError,
    PrintedWord,
    StorageError,
    load_file,
    page_images,
    page_sizes,
    pdf_words,
    save_file,
    to_jpeg,
)
from app.plan_geometry import as_floor, build_home
from app.plan_reading import Found, TracedReading
from app.plan_rules import Word
from app.plan_scope import Kind, fits, kind_of, texts_in
from app.prices import Action

logger = logging.getLogger("uvicorn.error")

# Seconds: for all steps of the engine, for one step of the AI, and for one run with both. A brochure with
# 76 pages needs about 100 in the engine. An AI that thinks needs about 100 to read a sketch of one home.
ENGINE_TIME, AI_TIME, TOTAL_TIME = 240, 180, 330
MAX_CHOICES = 100
SCAN_WORDS = 80  # a page of a PDF with fewer words can be a scan
NO_PLAN = "We found no floor plan in this file. Add a different file, or a clearer picture."
NOT_NOW = "We could not read this plan now. Your file is saved. Try again in some minutes."
STOPPED = "The reading stopped. Try again."
TOO_SLOW = "The reading took more than 4 minutes, so we stopped it. Try again, or add a clearer plan."
Answer = TypeVar("Answer", bound=BaseModel)
Reader = Literal["engine", "ai"]


class Run:
    """One reading of a plan: the order of the readers, their time, and which one broke."""

    def __init__(self, mode: str, ai: ChosenAi | None) -> None:
        self.ai = ai
        self.order: list[Reader] = ["ai", "engine"] if mode == "ai" else ["engine", "ai"]
        self.end = time.monotonic() + TOTAL_TIME
        self.engine_end: float | None = None
        self.broken: dict[Reader, Exception] = {}
        if ai is None:
            self.order = ["engine"]
            if mode == "ai":
                logger.warning(
                    "The selected AI cannot read: AI_KEYS_SECRET does not open its key, or its model is not tested. "
                    "Only the engine reads."
                )

    def deadline(self, reader: Reader) -> float:
        """The engine has one time for all its steps, from the first one. Each step of the AI has its own time,
        because a slow search must not cut off the reading."""
        if reader == "ai":
            return min(time.monotonic() + AI_TIME, self.end)
        if self.engine_end is None:
            self.engine_end = min(time.monotonic() + ENGINE_TIME, self.end)
        return self.engine_end

    def step(
        self,
        key: str,
        answer: type[Answer],
        engine: Callable[[float], Answer],
        ai: Callable[[ChosenAi, float], Answer],
        good: Callable[[Answer], bool],
    ) -> Answer:
        """The first good answer. If there is none, the answer or the error of the engine."""
        of_engine: Answer | None = None
        for reader in self.order:
            if reader in self.broken:
                continue
            saved_as = f"{key}:{self._name(reader)}"
            if saved := _saved(saved_as, answer):
                return saved
            try:
                if reader == "ai":
                    result, is_good = self._ask_ai(ai, good)
                else:
                    result = engine(self.deadline("engine"))
                    is_good = good(result)
            except StorageError:
                raise
            except Exception as error:
                self.broken[reader] = error
                if reader == "engine" and not isinstance(error, PlanError):
                    logger.exception("The engine failed")
                else:
                    # The text of an unknown error of an AI can hold the key.
                    logger.warning("Reader %s failed: %s", self._name(reader), type(error).__name__)
                continue
            if is_good:
                _save(saved_as, result)
                return result
            if reader == "engine":
                of_engine = result
        if of_engine is None:
            raise self.broken["engine"]
        return of_engine

    def _name(self, reader: Reader) -> str:
        """A new version, company or model reads again. The answers of two readers never mix."""
        if reader == "ai" and self.ai:
            return f"ai:{self.ai.company}:{self.ai.model}:{plan_ai.VERSION}"
        return f"engine:{plan_drawing.VERSION}"

    def _ask_ai(
        self, ai: Callable[[ChosenAi, float], Answer], good: Callable[[Answer], bool]
    ) -> tuple[Answer, bool]:
        """Also saves for the admin page if the AI did answer."""
        assert self.ai
        try:
            result = ai(self.ai, self.deadline("ai"))
            is_good = good(result)
        except StorageError:
            raise
        except Exception as error:
            record(self.ai.company, str(error) if isinstance(error, AiError) else "Unexpected error")
            raise
        record(self.ai.company, None)
        return result, is_good


def original_name(plan: Plan) -> str:
    return f"plans/{plan.id}/original.{plan.file_kind}"


def page_name(plan_id: str, number: int) -> str:
    return f"plans/{plan_id}/page-{number}.jpg"


def start(db: Session, plan_id: str, choice: int | None, scope: Scope | None = None) -> int | None:
    """Set the state to Reading. Returns the number of this run, or None if a run is busy. The caller commits.

    A new scope selects from the plans of the file again.
    """
    again = {"scope": scope, "choices": [], "home": None} if scope else {}
    return db.scalar(
        update(Plan)
        .where(Plan.id == plan_id, or_(Plan.status != PlanStatus.READING.value, Plan.attempt == 0))
        .values(status=PlanStatus.READING.value, message=None, choice=choice, attempt=Plan.attempt + 1, updated_at=now(), **again)
        .returning(Plan.attempt)
    )


def _finish(db: Session, plan_id: str, attempt: int, result: dict) -> None:
    """Save the result of this run, if it is still the last one. Commits.

    A reading that gave no rooms gives its credits back.
    """
    plan = db.execute(
        update(Plan)
        .where(Plan.id == plan_id, Plan.attempt == attempt, Plan.status == PlanStatus.READING.value)
        .values(**result, updated_at=now())
        .returning(Plan.status, Plan.choice, Plan.home)
    ).one_or_none()
    # With no choice, the user must still select one of the plans, and the same credits pay for that reading.
    if plan and (plan.status == PlanStatus.FAILED.value or plan.choice is not None):
        if not (plan.home and plan.home.get("rooms")):
            refund(db, Action.READ_PLAN, plan_id)
    db.commit()


def stop_lost_runs(db: Session) -> None:
    """A restart of the server loses a run. Without this, the plan shows Reading forever."""
    limit = now() - timedelta(seconds=TOTAL_TIME + 60)
    lost = select(Plan.id, Plan.attempt).where(Plan.status == PlanStatus.READING.value, Plan.updated_at < limit)
    for plan_id, attempt in db.execute(lost).all():
        _finish(db, plan_id, attempt, {"status": PlanStatus.FAILED.value, "message": STOPPED})


def run(plan_id: str, attempt: int) -> None:
    """Runs in the background, after the answer to the browser."""
    try:
        result = _read(plan_id)
    except PlanError as error:
        result = {"status": PlanStatus.FAILED.value, "message": str(error)}
    except StorageError:
        logger.exception("Plan %s: the file store failed", plan_id)
        result = {"status": PlanStatus.FAILED.value, "message": "We could not open the saved file. Try again."}
    except Exception:
        logger.exception("Plan %s: the reading failed", plan_id)
        result = {"status": PlanStatus.FAILED.value, "message": "Something went wrong during the reading. Try again."}
    with SessionLocal() as db:
        _finish(db, plan_id, attempt, result)


def _read(plan_id: str) -> dict:
    with SessionLocal() as db:
        plan = db.get_one(Plan, plan_id)
        turn = Run(*readers(db))
        db.commit()

    count = plan.pages
    if count == 0:
        for count, page in enumerate(page_images(load_file(original_name(plan)), plan.file_kind), start=1):
            _in_time(turn.end)
            if plan.file_kind != "pdf":
                page = _upright(plan, page)
            save_file(page_name(plan_id, count), to_jpeg(page), CONTENT_TYPES["jpg"])
    result: dict = {"pages": count, "pages_in_file": count, "status": PlanStatus.CHECK.value}

    choices = plan.choices or _of_scope(_find(plan, count, turn), plan.scope)
    result["choices"] = choices
    choice = plan.choice
    if choice is None and len(choices) == 1:
        choice = 0
    if choice is None:
        # Two or more plans. The user selects one, and then a new run reads it.
        return {**result, "home": None, "choice": None}

    chosen = Choice.model_validate(choices[choice])
    page = _page(plan_id, chosen.page)
    left, top, right, bottom = chosen.box
    crop = page.crop(
        (int(left * page.width), int(top * page.height), int(right * page.width), int(bottom * page.height))
    )
    # The box is in the key, because two readers can find different plans in one file.
    box = ",".join(f"{side:.4f}" for side in chosen.box)
    reading = turn.step(
        f"plan-read:{plan.file_hash}:{chosen.page}:{box}",
        TracedReading,
        engine=lambda _: _read_with_rules(plan, chosen, crop, page),
        ai=lambda ai, deadline: _read_with_ai(ai, plan, chosen, crop, page, deadline),
        good=lambda reading: bool(build_home(reading).rooms),
    )
    home = build_home(reading)
    if not home.rooms and "ai" in turn.broken:
        # The better reader did not look at it, so "this plan has no rooms" would be wrong.
        raise PlanError(NOT_NOW)
    if plan.scope in ("floor", "building") and chosen.kind != "unit":
        home = as_floor(home)
    home = _keep_typed(home, plan.home)
    return {**result, "choice": choice, "home": home.model_dump(mode="json")}


def _keep_typed(home: Home, before: dict | None) -> Home:
    """After a reading with no rooms, the user can only type facts of the home. The next reading keeps them."""
    if not before or before.get("rooms"):
        return home
    old = Home.model_validate(before)
    typed = {name: getattr(old, name) for name in ("floors", "unitFloor", "northDeg", "address")}
    return home.model_copy(update={name: value for name, value in typed.items() if value is not None})


def _of_scope(choices: list[dict], scope: Scope | None) -> list[dict]:
    """Only the plans that the user asked for. A file without them shows all, and `kind` tells the screen."""
    if not any(choice["kind"] for choice in choices if fits(choice["kind"], scope)):
        return [choice for choice in choices if choice["kind"] is None] or choices
    return [choice for choice in choices if fits(choice["kind"], scope)]


def _near(words: list[Word], chosen: "Choice", crop: Image.Image, page: Image.Image) -> list[Word]:
    """The texts on the selected plan and beside it, in pixels of `crop`."""
    left, top = int(chosen.box[0] * page.width), int(chosen.box[1] * page.height)
    return plan_drawing.words_near(words, (left, top, left + crop.width, top + crop.height))


def _inside(words: list[Word], crop: Image.Image) -> list[Word]:
    return [w for w in words if 0 <= w.x < crop.width and 0 <= w.y < crop.height]


def _read_with_ai(
    ai: ChosenAi, plan: Plan, chosen: "Choice", crop: Image.Image, page: Image.Image, deadline: float
) -> TracedReading:
    """The AI finds the rooms. The sizes come from the text of the file, when it has them."""
    reading = TracedReading(**plan_ai.read_plan(ai, crop, page, deadline).model_dump())
    plan_rules.with_printed_sizes(reading, _inside(_near(_printed(plan, chosen.page, page), chosen, crop, page), crop))
    if reading.rooms and not build_home(reading).sizesKnown:
        # The AI copied no size. Look for one in the picture, before all sizes become a guess.
        plan_rules.with_printed_sizes(reading, _inside(_near(_seen(plan, chosen.page, page), chosen, crop, page), crop))
    return reading


def _read_with_rules(plan: Plan, chosen: "Choice", crop: Image.Image, page: Image.Image) -> TracedReading:
    words = _near(_printed(plan, chosen.page, page), chosen, crop, page)
    # Many files hold the names of the rooms only as drawn shapes.
    if len(plan_drawing.useful(_inside(words, crop))) < plan_rules.MIN_ROOMS:
        words = _near(_seen(plan, chosen.page, page), chosen, crop, page)
    points = max(page.size) / _points(plan, chosen.page) if plan.file_kind == "pdf" else None
    if plan.file_kind != "pdf":
        return plan_drawing.read_photo(crop, words)
    return plan_drawing.read_plan(crop, words, points)


def _points(plan: Plan, number: int) -> float:
    """The longer side of a page of the PDF. It tells what a printed scale such as 1:100 means."""
    return page_sizes(load_file(original_name(plan)))[number - 1]


class Words(BaseModel):
    items: list[Word]


def _printed(plan: Plan, number: int, page: Image.Image) -> list[Word]:
    """The text inside the PDF. A photo or a scan has none."""
    if plan.file_kind != "pdf":
        return []
    return _in_pixels(pdf_words(load_file(original_name(plan)))[number - 1], page)


def _in_pixels(words: list[PrintedWord], page: Image.Image) -> list[Word]:
    wide, high = page.size
    return [
        Word(text=text, x1=a * wide, y1=b * high, x2=c * wide, y2=d * high, turn=turn)
        for text, a, b, c, d, turn in words
    ]


def _seen(plan: Plan, number: int, page: Image.Image) -> list[Word]:
    """The text in the picture of the page. This takes some seconds, so we save it."""
    key = f"plan-words:{plan.file_hash}:{number}:{plan_drawing.VERSION}"
    words = _saved(key, Words)
    if words is None:
        words = Words(items=plan_ocr.read_words(page))
        _save(key, words)
    return words.items


def _upright(plan: Plan, page: Image.Image) -> Image.Image:
    """A photo from the side is turned, so that its texts read to the right. The original file does not change."""
    # Not the key of `_seen`: that one holds the texts of the turned picture, also for the next plan with this file.
    key = f"plan-side:{plan.file_hash}:{plan_drawing.VERSION}"
    try:
        words = _saved(key, Words)
        if words is None:
            words = Words(items=plan_ocr.read_words(page))
            _save(key, words)
        if turn := plan_ocr.sideways(words.items):
            return page.rotate(-90 * turn, expand=True)
        _save(f"plan-words:{plan.file_hash}:1:{plan_drawing.VERSION}", words)
    except Exception:
        logger.exception("Plan %s: we could not see which side is up", plan.id)
    return page


class Choice(BaseModel):
    page: int
    label: str
    # Left, top, right and bottom, as parts of the page from 0 to 1.
    box: tuple[float, float, float, float]
    # One unit, or a floor with several units. None: the texts of the plan do not tell it.
    kind: Kind | None = None
    # How many texts are inside the box. Only for _without_pictures.
    _texts: int = PrivateAttr(0)


class Choices(BaseModel):
    items: list[Choice]


def _page(plan_id: str, number: int) -> Image.Image:
    return Image.open(io.BytesIO(load_file(page_name(plan_id, number))))  # Our own JPG, always RGB.


def _find(plan: Plan, count: int, turn: Run) -> list[dict]:
    found = turn.step(
        f"plan-kinds:{plan.file_hash}",
        Choices,
        engine=lambda deadline: _first_ones(plan.id, _find_with_rules(plan, count, deadline)),
        ai=lambda ai, deadline: _first_ones(plan.id, _find_with_ai(ai, plan, count, deadline)),
        good=lambda choices: bool(choices.items),
    )
    if not found.items:
        raise PlanError(NO_PLAN)
    return found.model_dump()["items"]


def _first_ones(plan_id: str, items: list["Choice"]) -> Choices:
    if len(items) > MAX_CHOICES:
        logger.warning("Plan %s: %s plans found, the first %s are shown", plan_id, len(items), MAX_CHOICES)
    return Choices(items=items[:MAX_CHOICES])


def _find_with_rules(plan: Plan, count: int, deadline: float) -> list["Choice"]:
    """All plans of the file. First the quick ways, and the slow text reader only when they find nothing."""
    printed = pdf_words(load_file(original_name(plan))) if plan.file_kind == "pdf" else [[] for _ in range(count)]
    # Reading the selected plan also needs time. A long file shows what we found until here.
    enough = time.monotonic() + 0.6 * (deadline - time.monotonic())

    def look(number: int, from_picture: bool) -> list[Choice]:
        if from_picture:
            _in_time(deadline)
        elif time.monotonic() > enough:
            return []
        # Pillow opens the picture completely only when a rule looks at it.
        page = _page(plan.id, number)
        words = _seen(plan, number, page) if from_picture else _in_pixels(printed[number - 1], page)
        found = plan_drawing.find_on_page(page, words, number)
        if from_picture and not found.plans and plan.file_kind != "pdf":
            found = plan_drawing.find_sketch(page, words, number)
        return _choices(found, [page.size], number, margin=0, words=[words])

    def look_at(numbers: list[int], from_picture: bool) -> list[Choice]:
        with ThreadPoolExecutor(2 if from_picture else 4) as pool:
            return [item for items in pool.map(lambda n: look(n, from_picture), numbers) for item in items]

    def likely(number: int) -> bool:
        page = _page(plan.id, number)
        return plan_drawing.may_hold_plan(page, _in_pixels(printed[number - 1], page))

    # A brochure has many pages of photos. The pages that look like a plan come first, so a long file finds them in time.
    pages = list(range(1, count + 1))
    with ThreadPoolExecutor(4) as pool:
        first = [number for number, yes in zip(pages, pool.map(likely, pages), strict=True) if yes]
    for numbers in (first, [number for number in pages if number not in first]):
        if found := _without_pictures(look_at(numbers, False)):
            return found
    # A page full of text is not a scan, and the text reader is slow.
    return look_at([n for n, words in enumerate(printed, start=1) if len(words) < SCAN_WORDS], True)


def _in_time(deadline: float) -> None:
    if time.monotonic() > deadline:
        raise PlanError(TOO_SLOW)


def _find_with_ai(ai: ChosenAi, plan: Plan, count: int, deadline: float) -> list["Choice"]:
    """Looks at all pages, in groups, because one question can hold only some pictures."""
    items: list[Choice] = []
    printed = pdf_words(load_file(original_name(plan))) if plan.file_kind == "pdf" else [[] for _ in range(count)]
    at_once = COMPANIES[ai.company].pictures
    for first in range(1, count + 1, at_once):
        pages = []
        for number in range(first, min(first + at_once, count + 1)):
            page = _page(plan.id, number)
            page.thumbnail((plan_ai.FIND_EDGE, plan_ai.FIND_EDGE))  # The full pages need too much memory.
            pages.append(page)
        found, sizes = plan_ai.find_plans(ai, pages, deadline)
        # A small margin, because the box can cut a wall or a printed size.
        words = [[Word(text=t, x1=a * w, y1=b * h, x2=c * w, y2=d * h, turn=turn) for t, a, b, c, d, turn in page_words]
                 for (w, h), page_words in zip(sizes, printed[first - 1 :], strict=False)]
        items += _choices(found, sizes, first, margin=0.02, words=words)
    return items


def _without_pictures(items: list["Choice"]) -> list["Choice"]:
    """A drawing or a photo of a house can look like a plan. When the plans of a file hold texts, it has none."""
    empty = [item for item in items if item._texts == 0 and " on page " in item.label]
    return [item for item in items if item not in empty] if 2 * len(empty) < len(items) else items


def _choices(
    found: Found, sizes: list[tuple[int, int]], first: int, margin: float, words: list[list[Word]]
) -> list[Choice]:
    """`first` is the number in the file of the first of these pages. `words` are the texts of each page."""
    items: list[Choice] = []
    if not found.is_floor_plan:
        return items
    for plan in found.plans:
        if not 1 <= plan.page <= len(sizes):
            continue
        width, height = sizes[plan.page - 1]
        side, up = margin * width, margin * height
        box = (
            max(0.0, (plan.left - side) / width),
            max(0.0, (plan.top - up) / height),
            min(1.0, (plan.right + side) / width),
            min(1.0, (plan.bottom + up) / height),
        )
        if box[2] - box[0] > 0.05 and box[3] - box[1] > 0.05:
            label = plan.label.strip()[:120] or "Floor plan"
            pixels = box[0] * width, box[1] * height, box[2] * width, box[3] * height
            texts = texts_in(words[plan.page - 1], pixels)
            choice = Choice(page=first + plan.page - 1, label=label, box=box, kind=kind_of(texts, label))
            choice._texts = sum(any(letter.isalnum() for letter in text) for text in texts)
            items.append(choice)
    return items


def _saved(key: str, answer: type[Answer]) -> Answer | None:
    """The same file never costs money or time two times."""
    with SessionLocal() as db:
        row = db.get(ServiceAnswer, key)
    if row:
        try:
            return answer.model_validate(row.answer)
        except ValidationError:
            logger.warning("A saved plan answer has an old format, so we ask again.")
    return None


def _save(key: str, result: BaseModel) -> None:
    values = {"answer": result.model_dump(mode="json"), "saved_at": now()}
    with SessionLocal() as db:
        db.execute(
            insert(ServiceAnswer).values(key=key, **values).on_conflict_do_update(index_elements=["key"], set_=values)
        )
        db.commit()
