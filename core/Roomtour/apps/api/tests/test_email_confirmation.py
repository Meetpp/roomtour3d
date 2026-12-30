"""Sign-up while EMAIL_CONFIRMATION is on."""

import re
from datetime import timedelta

import pytest
from sqlalchemy import func, select, update

from app import email_links
from app.config import settings
from app.db import SessionLocal
from app.models import EmailLink, Organization, User, now
from tests.helpers import PASSWORD, accept, admin_client, business_owner, client, decide, invite, login, lookup, signup

EMAIL = "asha@example.com"


@pytest.fixture
def inbox(monkeypatch) -> list[tuple[str, str]]:
    emails = []
    monkeypatch.setattr(email_links, "send_email", lambda to, subject, text, html: emails.append((to, text)))
    monkeypatch.setattr(settings, "email_confirmation", True)
    return emails


def token_in(email: tuple[str, str], page: str = "confirm-email") -> str:
    return re.search(rf"http://localhost:3000/{page}#token=(\S+)", email[1]).group(1)


def confirm(token: str, password: str = PASSWORD, who=None):
    return (who or client()).post("/auth/confirm-email", json={"token": token, "password": password})


def test_an_account_starts_after_the_link_and_the_password(inbox):
    who = client()
    answer = signup(who, EMAIL)
    assert (answer.status_code, answer.json()) == (202, {"status": "check_email"})
    assert "set-cookie" not in answer.headers
    assert who.get("/auth/me").status_code == 401
    refusal = login(who, EMAIL)
    assert refusal.status_code == 403 and "Confirm your email address first" in refusal.json()["message"]

    token = token_in(inbox[0])
    assert confirm(token, who=who).json()["email"] == EMAIL
    assert who.get("/auth/me").status_code == 200
    assert login(client(), EMAIL).status_code == 200
    assert confirm(token).status_code == 410


def test_a_stranger_cannot_use_an_account_that_the_owner_of_the_address_confirmed(inbox):
    signup(client(), EMAIL, password="password-of-the-stranger-1")
    # The owner of the address opens the link, but does not know this password.
    assert confirm(token_in(inbox[0])).status_code == 400
    assert login(client(), EMAIL, "password-of-the-stranger-1").status_code == 403

    # The owner of the address can still sign up. The link of the stranger then stops.
    signup(client(), EMAIL, name="Real Asha")
    assert confirm(token_in(inbox[0]), "password-of-the-stranger-1").status_code == 410
    assert confirm(token_in(inbox[1])).json()["name"] == "Real Asha"
    assert login(client(), EMAIL, "password-of-the-stranger-1").status_code == 401


def test_the_answer_does_not_show_who_has_an_account(inbox):
    signup(client(), EMAIL)
    confirm(token_in(inbox[0]))
    known, unknown = signup(client(), EMAIL), signup(client(), "new@example.com")
    assert (known.status_code, known.json()) == (unknown.status_code, unknown.json())
    assert "you have one already" in inbox[1][1] and "confirm-email" not in inbox[1][1]
    # The account did not change.
    assert login(client(), EMAIL).status_code == 200


def test_a_wrong_password_does_not_show_that_an_address_waits(inbox):
    signup(client(), EMAIL)
    assert login(client(), EMAIL, "wrong-password").status_code == 401


def test_a_second_sign_up_replaces_the_waiting_business(inbox):
    signup(client(), EMAIL, "business")
    signup(client(), EMAIL, "business")
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(Organization)) == 1
    signup(client(), EMAIL)
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(Organization)) == 0
        assert db.scalar(select(func.count()).select_from(User).where(User.email == EMAIL)) == 1


def test_the_admin_sees_a_business_only_after_the_confirmation(inbox):
    signup(client(), EMAIL, "business")
    admin = admin_client()
    assert admin.get("/admin/businesses").json() == []
    with SessionLocal() as db:
        organization_id = db.scalar(select(Organization.id))
    assert decide(admin, organization_id, "approve").status_code == 409
    confirm(token_in(inbox[0]))
    assert len(admin.get("/admin/businesses").json()) == 1


def test_a_link_ends_after_a_day_and_is_only_for_its_purpose(inbox):
    signup(client(), EMAIL)
    token = token_in(inbox[0])
    assert client().post("/auth/reset-password", json={"token": token, "password": "a-new-password-1"}).status_code == 410
    with SessionLocal() as db:
        left = db.scalar(select(EmailLink.expires_at)) - now()
        assert timedelta(hours=23) < left <= timedelta(hours=24)
        db.execute(update(EmailLink).values(expires_at=now()))
        db.commit()
    assert confirm(token).status_code == 410


def test_a_reset_link_also_confirms_the_address(inbox):
    signup(client(), EMAIL)
    client().post("/auth/forgot-password", json={"email": EMAIL})
    token = token_in(inbox[1], "reset-password")
    assert confirm(token).status_code == 410
    client().post("/auth/reset-password", json={"token": token, "password": "a-new-password-1"})
    assert login(client(), EMAIL, "a-new-password-1").status_code == 200


def test_nobody_can_guess_the_password_with_a_link(inbox):
    signup(client(), EMAIL)
    token = token_in(inbox[0])
    assert [confirm(token, "wrong-password").status_code for _ in range(11)] == [400] * 10 + [429]


def test_three_emails_in_15_minutes_for_each_address(inbox):
    assert [signup(client(), EMAIL).status_code for _ in range(4)] == [202, 202, 202, 429]


def test_an_invited_person_needs_no_confirmation(inbox, monkeypatch):
    monkeypatch.setattr(settings, "email_confirmation", False)
    token = invite(business_owner(), "agent", EMAIL).json()["token"]
    monkeypatch.setattr(settings, "email_confirmation", True)
    signup(client(), EMAIL)  # A stranger took the address first.
    assert lookup(client(), token).json()["has_account"] is False
    who = client()
    assert accept(who, token, EMAIL).status_code == 201
    assert who.get("/auth/me").json()["role"] == "agent"


def test_accounts_from_before_the_setting_still_work(monkeypatch):
    signup(client(), EMAIL)
    monkeypatch.setattr(settings, "email_confirmation", True)
    assert login(client(), EMAIL).status_code == 200


def test_a_waiting_account_starts_when_the_setting_is_turned_off(inbox, monkeypatch):
    signup(client(), EMAIL)
    monkeypatch.setattr(settings, "email_confirmation", False)
    who = client()
    assert login(who, EMAIL).status_code == 200
    # It has a session now, so a new sign-up must not replace it.
    assert signup(client(), EMAIL).status_code == 409
    assert who.get("/auth/me").status_code == 200
