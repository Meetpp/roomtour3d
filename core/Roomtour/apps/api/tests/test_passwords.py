"""Forgot password: the link by email, and the new password."""

import re
from datetime import timedelta

import pytest
from sqlalchemy import update

from app import email_links, mailer
from app.config import settings
from app.db import SessionLocal
from app.models import EmailLink, now
from tests.helpers import client, login, signup

EMAIL = "asha@example.com"
NEW = "a-new-password-1"


@pytest.fixture
def inbox(monkeypatch) -> list[tuple[str, str]]:
    emails = []
    monkeypatch.setattr(email_links, "send_email", lambda to, subject, text, html: emails.append((to, text)))
    return emails


def forgot(email: str = EMAIL):
    return client().post("/auth/forgot-password", json={"email": email})


def reset(token: str, password: str = NEW):
    return client().post("/auth/reset-password", json={"token": token, "password": password})


def token_in(email: tuple[str, str]) -> str:
    return re.search(r"http://localhost:3000/reset-password#token=(\S+)", email[1]).group(1)


def test_a_person_sets_a_new_password_with_the_link(inbox):
    signup(client(), EMAIL)
    assert forgot("ASHA@example.com").status_code == 202
    [email] = inbox
    assert email[0] == EMAIL

    assert reset(token_in(email)).status_code == 204
    assert login(client(), EMAIL, NEW).status_code == 200
    assert login(client(), EMAIL).status_code == 401  # the old password


def test_the_answer_does_not_show_who_has_an_account(inbox):
    signup(client(), EMAIL)
    known, unknown = forgot(), forgot("nobody@example.com")
    assert (known.status_code, known.json()) == (unknown.status_code, unknown.json())
    assert len(inbox) == 1


def test_the_answer_is_the_same_when_the_email_fails_and_the_log_has_no_address(monkeypatch, caplog):
    def broken(to, subject, text, html):
        raise OSError(f"cannot send to {to}: {text}")

    monkeypatch.setattr(email_links, "send_email", broken)
    signup(client(), EMAIL)
    assert forgot().status_code == 202
    assert "OSError" in caplog.text
    assert EMAIL not in caplog.text and "token" not in caplog.text


def test_a_link_works_one_time(inbox):
    signup(client(), EMAIL)
    forgot()
    token = token_in(inbox[0])
    assert reset(token).status_code == 204
    again = reset(token, "one-more-password-1")
    assert again.status_code == 410
    assert again.json() == {"message": "This link was used or has expired. Ask for a new one."}
    assert login(client(), EMAIL, NEW).status_code == 200


def test_a_new_link_stops_the_old_one(inbox):
    signup(client(), EMAIL)
    forgot()
    forgot()
    old, new = map(token_in, inbox)
    assert reset(old).status_code == 410
    assert reset(new).status_code == 204


def test_a_link_ends_after_one_hour(inbox):
    signup(client(), EMAIL)
    forgot()
    with SessionLocal() as db:
        left = db.query(EmailLink).one().expires_at - now()
        assert timedelta(minutes=59) < left <= timedelta(hours=1)
        db.execute(update(EmailLink).values(expires_at=now()))
        db.commit()
    assert reset(token_in(inbox[0])).status_code == 410


def test_a_new_password_ends_each_session_of_only_this_person(inbox):
    mine, other = client(), client()
    signup(mine, EMAIL)
    signup(other, "other@example.com")
    forgot()
    reset(token_in(inbox[0]))
    assert mine.get("/auth/me").status_code == 401
    assert other.get("/auth/me").status_code == 200


def test_a_person_with_too_many_wrong_passwords_can_sign_in_after_a_reset(inbox):
    signup(client(), EMAIL)
    for _ in range(11):
        blocked = login(client(), EMAIL, "wrong")
    assert blocked.status_code == 429
    forgot()
    reset(token_in(inbox[0]))
    assert login(client(), EMAIL, NEW).status_code == 200


@pytest.mark.parametrize("email", [EMAIL, "nobody@example.com"])
def test_three_emails_in_15_minutes_for_each_address(inbox, email):
    signup(client(), EMAIL)
    assert [forgot(email).status_code for _ in range(4)] == [202, 202, 202, 429]


@pytest.mark.parametrize(
    "url, body",
    [
        ("forgot-password", {}),
        ("forgot-password", {"email": "not an email"}),
        ("forgot-password", {"email": EMAIL, "link": "https://evil.example.com"}),
        ("reset-password", {"token": "x"}),
        ("reset-password", {"token": "x", "password": "short"}),
        ("reset-password", {"token": "x" * 65, "password": NEW}),
        ("reset-password", {"token": "x", "password": NEW, "email": EMAIL}),
    ],
)
def test_wrong_input_is_400(url, body):
    assert client().post(f"/auth/{url}", json=body).status_code == 400


class FakeServer:
    calls: list = []

    def __init__(self, host, port, timeout, context=None):
        self.calls.append(("connect with TLS" if context else "connect", host, port))

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass

    def starttls(self, context):
        self.calls.append("tls")

    def login(self, user, password):
        self.calls.append("login")

    def send_message(self, message):
        self.calls.append(message["To"])


@pytest.mark.parametrize("user, steps", [("", []), ("someone", ["tls", "login"])])
def test_the_password_of_the_mail_server_travels_only_with_tls(monkeypatch, user, steps):
    monkeypatch.setattr(FakeServer, "calls", [])
    monkeypatch.setattr(mailer.smtplib, "SMTP", FakeServer)
    monkeypatch.setattr(settings, "smtp_user", user)
    mailer.send_email(EMAIL, "Subject", "Text", "<p>Text</p>")
    assert FakeServer.calls == [("connect", settings.smtp_host, settings.smtp_port), *steps, EMAIL]


def test_port_465_has_tls_from_the_start(monkeypatch):
    monkeypatch.setattr(FakeServer, "calls", [])
    monkeypatch.setattr(mailer.smtplib, "SMTP_SSL", FakeServer)
    monkeypatch.setattr(settings, "smtp_port", 465)
    monkeypatch.setattr(settings, "smtp_user", "user")
    mailer.send_email(EMAIL, "Subject", "Text", "<p>Text</p>")
    assert FakeServer.calls == [("connect with TLS", settings.smtp_host, 465), "login", EMAIL]
