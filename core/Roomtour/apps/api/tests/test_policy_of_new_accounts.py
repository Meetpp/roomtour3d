"""F23: no account starts without the policy that is online now (FR-18.10, FR-23.15)."""

import pytest
from sqlalchemy import func, select

from app import email_links
from app.config import settings
from app.db import SessionLocal
from app.models import Organization, User
from app.policy_models import Consent, PolicyVersion
from tests.access_helpers import add_project, refused
from tests.helpers import accept, admin_client, business_owner, client, invite, login, lookup, signup
from tests.test_policy import publish_text

EMAIL = "asha@example.com"
NO_TICK = "Accept the privacy policy first."
CHANGED = "The privacy policy changed. Read it and accept it again."


@pytest.fixture
def owner():
    """Signed up before there was a policy, like the people on the site today."""
    return business_owner()


@pytest.fixture
def admin(owner):
    admin = admin_client()
    publish_text(admin, "One")
    return admin


def people() -> int:
    with SessionLocal() as db:
        return db.scalar(select(func.count()).select_from(User))


def answers() -> list[tuple]:
    with SessionLocal() as db:
        rows = db.execute(
            select(Consent.kind, Consent.answer, PolicyVersion.major, PolicyVersion.minor, User.email)
            .select_from(Consent).join(PolicyVersion, PolicyVersion.id == Consent.version_id)
            .outerjoin(User, User.id == Consent.user_id).order_by(Consent.created_at)
        )  # fmt: skip
        return [tuple(row) for row in rows]


@pytest.mark.parametrize("account_type", ["individual", "business"])
def test_a_sign_up_needs_the_current_policy(admin, account_type):
    before = people()
    refused(signup(client(), EMAIL, account_type), 409, NO_TICK)
    refused(signup(client(), EMAIL, account_type, policy_version=""), 409, NO_TICK)
    refused(signup(client(), EMAIL, account_type, policy_version="0.9"), 409, CHANGED)
    assert people() == before and answers() == []

    who = client()
    assert signup(who, EMAIL, account_type, policy_version="1.0").status_code == 201
    assert who.get("/auth/me").json()["email"] == EMAIL
    assert answers() == [("account", True, 1, 0, EMAIL)]


def test_a_policy_that_changes_during_the_sign_up_must_be_accepted_first(admin):
    publish_text(admin, "Two", important=True)
    refused(signup(client(), EMAIL, policy_version="1.0"), 409, CHANGED)
    assert signup(client(), EMAIL, policy_version="2.0").status_code == 201
    assert answers() == [("account", True, 2, 0, EMAIL)]


def test_an_invited_person_needs_the_current_policy(owner, admin):
    token = invite(owner, "agent", EMAIL).json()["token"]
    refused(accept(client(), token, EMAIL), 409, NO_TICK)
    # The link still works after the refusal.
    assert lookup(client(), token).status_code == 200
    assert accept(client(), token, EMAIL, policy_version="1.0").status_code == 201
    assert answers() == [("account", True, 1, 0, EMAIL)]


def test_a_refused_account_leaves_no_business(admin):
    signup(client(), EMAIL, "business")
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(Organization)) == 1  # The one of the owner.


def test_with_the_email_check_on_the_person_sees_the_refusal_too(admin, monkeypatch):
    monkeypatch.setattr(settings, "email_confirmation", True)
    emails = []
    monkeypatch.setattr(email_links, "send_email", lambda to, subject, text: emails.append(to))

    refused(signup(client(), EMAIL), 409, NO_TICK)
    assert emails == []
    assert signup(client(), EMAIL, policy_version="1.0").status_code == 202
    # A second sign-up replaces the first one, because nobody confirmed it. Its answer goes too.
    assert signup(client(), EMAIL, policy_version="1.0").status_code == 202
    assert answers() == [("account", True, 1, 0, EMAIL)]


def test_people_with_an_account_still_sign_in(owner, admin):
    assert login(client(), "owner@example.com").status_code == 200


def test_the_request_of_a_buyer_is_saved_with_the_version(owner, admin):
    project = add_project(owner)
    owner.put(f"/projects/{project}/access", json={"access": "anyone"})
    link = owner.post(f"/projects/{project}/share-links").json()["key"]
    form = {"link": link, "name": "Ben", "phone": "+91 98765 43210"}
    assert client().post("/leads", json=form).status_code == 400
    assert answers() == []
    answer = client().post("/leads", json={**form, "agreed": True})
    assert answer.status_code == 201, answer.text
    assert answers() == [("contact", True, 1, 0, None)]
