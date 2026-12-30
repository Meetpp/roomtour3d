"""The saved AI keys, encrypted, and which reader works first: our engine or the selected AI.

An API key comes only from the admin page. AI_KEYS_SECRET locks the keys, and it is not in the database.
"""

import base64
import hashlib
from typing import Literal

from cryptography.fernet import Fernet, InvalidToken
from pydantic import SecretStr
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.ai_client import ChosenAi
from app.ai_models import AiProvider, PlanReaderChoice
from app.config import settings
from app.db import SessionLocal
from app.models import now


def _fernet() -> Fernet | None:
    secret = settings.ai_keys_secret and settings.ai_keys_secret.get_secret_value()
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(secret.encode()).digest())) if secret else None


def can_save_keys() -> bool:
    return _fernet() is not None


def lock(key: str) -> str:
    fernet = _fernet()
    if fernet is None:
        raise RuntimeError("AI_KEYS_SECRET is not set")
    return fernet.encrypt(key.encode()).decode()


def unlock(locked: str | None) -> SecretStr | None:
    """None: there is no key, or AI_KEYS_SECRET is a different one now."""
    fernet = _fernet()
    if not locked or fernet is None:
        return None
    try:
        return SecretStr(fernet.decrypt(locked.encode()).decode())
    except InvalidToken:
        return None


def provider_of(db: Session, company: str) -> AiProvider:
    # Two requests can make the same row at once, so the database decides.
    db.execute(insert(AiProvider).values(company=company).on_conflict_do_nothing())
    return db.get_one(AiProvider, company)


def choice_of(db: Session) -> PlanReaderChoice:
    db.execute(insert(PlanReaderChoice).values(id=1).on_conflict_do_nothing())
    return db.get_one(PlanReaderChoice, 1)


def is_ready(row: AiProvider) -> bool:
    return bool(row.model and row.model_ok and unlock(row.key_locked))


def readers(db: Session) -> tuple[Literal["engine", "ai"], ChosenAi | None]:
    """Who reads first, and the selected AI if it is ready."""
    choice = choice_of(db)
    row = provider_of(db, choice.company) if choice.company else None
    key = unlock(row.key_locked) if row else None
    ready = row and row.model and row.model_ok and key
    ai = ChosenAi(row.company, row.model, key, unlock(row.spare_key_locked)) if ready else None
    return ("ai" if choice.mode == "ai" else "engine"), ai


def record(company: str, error: str | None) -> None:
    """Save the last answer or the last error of a company, also when the reading itself fails."""
    with SessionLocal() as db:
        row = provider_of(db, company)
        if error is None:
            row.last_ok_at = now()
        else:
            row.last_error, row.last_error_at = error[:200], now()
        db.commit()


def needs_attention(db: Session) -> bool:
    """True: the overview of the admin shows a notice."""
    mode, ai = readers(db)
    if mode == "ai" and ai is None:
        return True
    company = choice_of(db).company
    if not company:
        return False
    row = provider_of(db, company)
    return row.last_error_at is not None and (row.last_ok_at is None or row.last_error_at > row.last_ok_at)
