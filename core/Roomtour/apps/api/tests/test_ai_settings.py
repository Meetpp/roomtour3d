"""The saved AI keys and the choice of the Room Tour 3D admin."""

from datetime import datetime, timedelta, timezone

import pytest
from pydantic import SecretStr

from app import ai_settings
from app.ai_client import COMPANIES
from app.config import settings
from app.db import SessionLocal

KEY = "fake-key-of-the-tests-123456"


@pytest.fixture
def db():
    with SessionLocal() as session:
        yield session


def ready(db, company="gemini", mode="ai"):
    row, choice = ai_settings.provider_of(db, company), ai_settings.choice_of(db)
    row.key_locked, row.model, row.model_ok = ai_settings.lock(KEY), "model-1", True
    choice.mode, choice.company = mode, company
    db.commit()
    return row


def test_a_locked_key_opens_again():
    locked = ai_settings.lock(KEY)
    assert KEY not in locked and ai_settings.unlock(locked).get_secret_value() == KEY
    assert ai_settings.unlock(None) is None


def test_a_new_secret_cannot_open_an_old_key(db, monkeypatch):
    row = ready(db)
    monkeypatch.setattr(settings, "ai_keys_secret", SecretStr("another-secret"))
    assert ai_settings.unlock(row.key_locked) is None and not ai_settings.is_ready(row)
    assert ai_settings.readers(db) == ("ai", None)


@pytest.mark.parametrize("secret", [None, SecretStr("")])
def test_no_secret(db, monkeypatch, secret):
    row = ready(db)
    assert ai_settings.can_save_keys()
    monkeypatch.setattr(settings, "ai_keys_secret", secret)
    assert not ai_settings.can_save_keys() and ai_settings.unlock(row.key_locked) is None


def test_keys_in_the_environment_do_not_count(db, monkeypatch):
    for name in ("GEMINI", "GOOGLE", "GROQ", "OPENAI", "ANTHROPIC", "CEREBRAS"):
        monkeypatch.setenv(f"{name}_API_KEY", KEY)
    for company in COMPANIES:
        row = ready(db, company)
        row.key_locked = None
        assert not ai_settings.is_ready(row) and ai_settings.readers(db) == ("ai", None)


def test_first_state(db):
    assert ai_settings.readers(db) == ("engine", None)
    assert ai_settings.choice_of(db).id == 1 and ai_settings.provider_of(db, "groq").shown


def test_the_selected_ai(db):
    ready(db, "groq", mode="engine")
    mode, ai = ai_settings.readers(db)
    assert (mode, ai.company, ai.model, ai.key.get_secret_value()) == ("engine", "groq", "model-1", KEY)
    assert KEY not in repr(ai)


@pytest.mark.parametrize("missing", [{"key_locked": None}, {"model": None}, {"model_ok": False}])
def test_ready_needs_key_and_tested_model(db, missing):
    row = ready(db)
    assert ai_settings.is_ready(row)
    for name, value in missing.items():
        setattr(row, name, value)
    assert not ai_settings.is_ready(row)


def test_attention(db):
    assert not ai_settings.needs_attention(db)
    row = ready(db)
    assert not ai_settings.needs_attention(db)
    ai_settings.record("gemini", "Key refused")
    db.expire_all()
    assert ai_settings.needs_attention(db) and row.last_error == "Key refused"
    ai_settings.record("gemini", None)
    db.expire_all()
    assert not ai_settings.needs_attention(db)
    row.model_ok = False
    assert ai_settings.needs_attention(db)
    ai_settings.choice_of(db).mode = "engine"
    assert not ai_settings.needs_attention(db)


def test_an_old_error_needs_no_attention(db):
    row = ready(db)
    row.last_ok_at = datetime.now(timezone.utc)
    row.last_error, row.last_error_at = "Key refused", row.last_ok_at - timedelta(hours=1)
    assert not ai_settings.needs_attention(db)


def test_a_record_for_a_company_with_no_row(db):
    ai_settings.record("claude", "No connection")
    assert ai_settings.provider_of(db, "claude").last_error == "No connection"


def test_the_selected_ai_has_its_spare_key(db):
    ready(db).spare_key_locked = ai_settings.lock("spare-key-of-the-tests")
    db.commit()
    _, ai = ai_settings.readers(db)
    assert (ai.key.get_secret_value(), ai.spare.get_secret_value()) == (KEY, "spare-key-of-the-tests")
