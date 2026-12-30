"""The page "Plan reading": the Room Tour 3D admin selects who reads the plans, and adds the AI keys.

Nobody else may know that an AI or an engine reads a plan, so no other endpoint gives these names.
A key goes in here and never comes out.
"""

import time
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Request
from pydantic import BaseModel, ConfigDict, Field, SecretStr, StringConstraints, field_validator
from sqlalchemy.orm import Session

from app import plan_ai
from app.ai_client import COMPANIES, MODEL_ID, AiError, ChosenAi, ModelList, list_models
from app.ai_models import AiProvider
from app.ai_settings import can_save_keys, choice_of, is_ready, lock, provider_of, unlock
from app.db import get_db
from app.models import User, now
from app.routers.auth import platform_admin
from app.security import costly_limit

# The role comes first. Then the answer for an unknown company tells nobody else which companies we know.
router = APIRouter(prefix="/admin/plan-reading", tags=["plan reading"], dependencies=[Depends(platform_admin)])

TEST_SECONDS = 60

Db = Annotated[Session, Depends(get_db)]
Admin = Annotated[User, Depends(platform_admin)]
ModelId = Annotated[str, StringConstraints(pattern=MODEL_ID, max_length=120)]
CompanyId = Literal[tuple(COMPANIES)]
Slot = Literal["key", "spare-key"]


def known_company(company: Annotated[str, Path(max_length=20)]) -> str:
    if company not in COMPANIES:
        raise HTTPException(404, "We do not know this company.")
    return company


Company = Annotated[str, Depends(known_company)]


class CompanyOut(BaseModel):
    id: str
    name: str
    maker: str
    hasKey: bool
    hasSpareKey: bool
    keyLost: bool  # A key is saved, but AI_KEYS_SECRET cannot open it any more.
    model: str | None
    label: str | None
    shown: bool
    ready: bool
    testedModel: str | None
    lastOkAt: datetime | None
    lastError: str | None
    lastErrorAt: datetime | None


class PlanReadingOut(BaseModel):
    canSaveKeys: bool
    mode: Literal["engine", "ai"]
    company: str | None
    companies: list[CompanyOut]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CompanyIn(Strict):
    id: CompanyId
    model: ModelId | None
    label: Annotated[str, StringConstraints(strip_whitespace=True, max_length=60)] | None
    shown: bool


class PlanReadingIn(Strict):
    mode: Literal["engine", "ai"]
    company: CompanyId | None
    companies: list[CompanyIn] = Field(max_length=len(COMPANIES))

    @field_validator("companies")
    @classmethod
    def each_one_time(cls, companies: list[CompanyIn]) -> list[CompanyIn]:
        if len({row.id for row in companies}) != len(companies):
            raise ValueError("a company is there two times")
        return companies


class KeyIn(Strict):
    key: SecretStr = Field(min_length=10, max_length=400)

    @field_validator("key")
    @classmethod
    def plain(cls, key: SecretStr) -> SecretStr:
        # It goes into a header, and a header takes only these characters.
        if not all("!" <= letter <= "~" for letter in key.get_secret_value()):
            raise ValueError("not a key")
        return key


class TestIn(Strict):
    model: ModelId


class TestOut(BaseModel):
    ok: bool
    reason: str | None
    settings: PlanReadingOut


def _out(db: Session) -> PlanReadingOut:
    choice = choice_of(db)
    companies = []
    for id, company in COMPANIES.items():
        row = provider_of(db, id)
        opens = unlock(row.key_locked) is not None
        companies.append(
            CompanyOut(
                id=id, name=company.name, maker=company.maker,
                hasKey=opens, hasSpareKey=unlock(row.spare_key_locked) is not None, keyLost=bool(row.key_locked) and not opens,
                model=row.model, label=row.label, shown=row.shown, ready=is_ready(row), testedModel=row.tested_model,
                lastOkAt=row.last_ok_at, lastError=row.last_error, lastErrorAt=row.last_error_at,
            )
        )  # fmt: skip
    out = PlanReadingOut(canSaveKeys=can_save_keys(), mode=choice.mode, company=choice.company, companies=companies)
    db.commit()  # The first visit makes the rows.
    return out


def _saved_key(row: AiProvider) -> SecretStr:
    key = unlock(row.key_locked)
    if key is None:
        raise HTTPException(400, "Add a key first.")
    return key


@router.get("")
def plan_reading(db: Db, _: Admin) -> PlanReadingOut:
    return _out(db)


@router.put("")
def save_plan_reading(body: PlanReadingIn, db: Db, admin: Admin) -> PlanReadingOut:
    for change in body.companies:
        row = provider_of(db, change.id)
        if change.model != row.model:
            row.model = change.model
            row.model_ok = change.model is not None and change.model == row.tested_model
        row.label, row.shown = change.label or None, change.shown
    if body.mode == "ai":
        selected = provider_of(db, body.company) if body.company else None
        if selected is None or not selected.shown or not is_ready(selected):
            db.rollback()
            raise HTTPException(400, "Select an AI that has a key and a tested model.")
    choice = choice_of(db)
    choice.mode, choice.company = body.mode, body.company
    choice.changed_by, choice.changed_at = admin.id, now()
    return _out(db)


@router.put("/{company}/{slot}")
@costly_limit
def save_key(request: Request, company: Company, slot: Slot, body: KeyIn, db: Db, _: Admin) -> PlanReadingOut:
    if not can_save_keys():
        raise HTTPException(503, "This server cannot save keys yet. Set AI_KEYS_SECRET in .env.")
    if slot == "spare-key":
        _saved_key(provider_of(db, company))
    db.commit()  # Do not keep a database connection while the company answers.
    try:
        list_models(company, body.key)
    except AiError as error:
        raise HTTPException(400, str(error)) from None
    row = provider_of(db, company)
    locked = lock(body.key.get_secret_value())
    if slot == "spare-key":
        row.spare_key_locked = locked
    else:
        row.key_locked, row.tested_model, row.model_ok = locked, None, False
    return _out(db)


@router.delete("/{company}/{slot}")
def delete_key(company: Company, slot: Slot, db: Db, admin: Admin) -> PlanReadingOut:
    row, choice = provider_of(db, company), choice_of(db)
    if slot == "spare-key":
        row.spare_key_locked = None
        return _out(db)
    # The spare key takes the place of the first one, and its model needs a new test.
    row.key_locked, row.spare_key_locked = row.spare_key_locked, None
    row.tested_model, row.model_ok = None, False
    if choice.company == company:
        choice.mode, choice.company = "engine", None
        choice.changed_by, choice.changed_at = admin.id, now()
    return _out(db)


@router.get("/{company}/models")
@costly_limit
def models(request: Request, company: Company, db: Db, _: Admin) -> ModelList:
    row = provider_of(db, company)
    key, spare = _saved_key(row), unlock(row.spare_key_locked)
    db.commit()  # Do not keep a database connection while the company answers.
    try:
        try:
            return list_models(company, key)
        except AiError:
            if spare is None:
                raise
            return list_models(company, spare)
    except AiError as error:
        raise HTTPException(400, str(error)) from None


@router.post("/{company}/test")
@costly_limit
def test_model(request: Request, company: Company, body: TestIn, db: Db, _: Admin) -> TestOut:
    row = provider_of(db, company)
    key, spare, locked = _saved_key(row), unlock(row.spare_key_locked), row.key_locked
    db.commit()  # Do not keep a database connection while the AI answers.
    reason = None
    try:
        plan_ai.check_model(ChosenAi(company, body.model, key, spare), time.monotonic() + TEST_SECONDS)
    except AiError as error:
        reason = str(error)
    db.refresh(row, with_for_update=True)
    if reason is None and row.key_locked != locked:
        reason = "The key changed. Test the model again"
    if reason is None:
        row.tested_model, row.last_ok_at = body.model, now()
        row.model_ok = row.model_ok or row.model == body.model
    return TestOut(ok=reason is None, reason=reason, settings=_out(db))
