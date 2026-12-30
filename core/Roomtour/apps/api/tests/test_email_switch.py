"""EMAIL_ENABLED: with it off, the app sends no email."""

import pytest

from app import mailer
from app.config import Settings, settings


def test_off_opens_no_connection(monkeypatch):
    monkeypatch.setattr(settings, "email_enabled", False)
    monkeypatch.setattr(mailer, "_connect", lambda: pytest.fail("it connected to the mail server"))
    with pytest.raises(mailer.EmailDisabled):
        mailer.send_email("a@example.com", "Subject", "text", "<p>html</p>")


@pytest.mark.parametrize("enabled", [True, False])
def test_confirmation_needs_email(enabled):
    made = Settings(_env_file=None, email_enabled=enabled, email_confirmation=True)
    assert made.email_confirmation is enabled
