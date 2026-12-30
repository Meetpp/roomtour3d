"""Tests use their own database, <name>_test, so they never touch dev data."""

import pytest
from pydantic import SecretStr
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app.config import settings

url = make_url(settings.database_url.get_secret_value())
test_url = url.set(database=f"{url.database}_test")

admin_engine = create_engine(url, isolation_level="AUTOCOMMIT")
with admin_engine.connect() as connection:
    exists = connection.scalar(
        text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": test_url.database}
    )
    if not exists:
        connection.execute(text(f'CREATE DATABASE "{test_url.database}"'))
admin_engine.dispose()

# Must happen before app.db creates its engine.
settings.database_url = SecretStr(test_url.render_as_string(hide_password=False))
settings.admin_email = "admin@example.com"
settings.admin_password = "admin-password"
settings.cors_origins = "http://localhost:3000"
settings.frontend_base_url = "http://localhost:3000"
settings.cookie_secure = False
settings.email_confirmation = False
settings.email_enabled = True
# No test talks to the real Razorpay.
settings.razorpay_key_id = ""
# Never the real mail server of .env: a test would send real emails.
settings.smtp_host, settings.smtp_port = "localhost", 1025
settings.smtp_user, settings.smtp_password = "", None
settings.app_env = "development"
settings.ai_keys_secret = SecretStr("test-secret-for-the-keys")
settings.allowed_hosts = "testserver,localhost"
settings.rate_limit = "100000/minute"
settings.rate_limit_costly = "10/minute"
settings.rate_limit_sign_in = "100000/minute"


@pytest.fixture(autouse=True)
def empty_database():
    import app.main  # noqa: F401  Loads every table, also when one test file runs alone.
    from app.db import Base, engine
    from app.security import limiter
    from app.seed import seed_admin

    assert engine.url.database.endswith("_test")
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    seed_admin()
    limiter.reset()


@pytest.fixture(autouse=True)
def no_invitation_email(monkeypatch):
    """Many tests invite people. None of them needs a mail server."""
    from app import invitation_email

    monkeypatch.setattr(invitation_email, "send_email", lambda *_: None)
