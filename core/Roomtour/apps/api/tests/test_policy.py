"""F23: the privacy policy, its versions, and the answer of each person."""

import json
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app import policy
from app.db import SessionLocal
from app.models import AuthSession, User
from app.policy_models import Consent, PolicyVersion
from tests.access_helpers import full_team, refused
from tests.helpers import admin_client, client, login, signup

DRAFT = {
    "title": "Privacy Policy",
    "text": "## What we save\n\nYour **name** and your email address.\n\n- One cookie\n- No adverts",
    "sentence": "I have read and agree to the Privacy Policy",
}
ONLY_ADMIN = "Only the Room Tour 3D admin can do this."


@pytest.fixture
def admin():
    return admin_client()


def save(who, **change):
    return who.put("/admin/policy/draft", json={**DRAFT, **change})


def publish(who, important: bool = False, what_changed: str = "We use shorter words."):
    return who.post("/admin/policy/publish", json={"important": important, "what_changed": what_changed})


def publish_text(who, text: str, important: bool = False) -> str:
    assert save(who, text=text).status_code == 200
    answer = publish(who, important)
    assert answer.status_code == 201, answer.text
    return answer.json()["number"]


def test_everybody_reads_the_policy_with_no_sign_in(admin):
    assert save(admin).status_code == 200
    assert publish(admin, what_changed="First version.").status_code == 201

    answer = client().get("/policy")

    assert answer.status_code == 200
    body = answer.json()
    assert body.pop("published_at")
    # Exactly these fields: not who published it, and no numbers of answers.
    assert body == {**DRAFT, "number": "1.0", "what_changed": "First version."}


def test_with_no_policy_the_page_says_so():
    refused(client().get("/policy"), 404, "There is no privacy policy yet.")


def test_a_draft_stays_hidden_until_it_is_published(admin):
    publish_text(admin, "The old text.")

    assert save(admin, text="The new text.").status_code == 200

    assert client().get("/policy").json()["text"] == "The old text."
    # The draft is there after a new sign-in too.
    draft = admin_client().get("/admin/policy").json()["draft"]
    assert draft["text"] == "The new text." and draft["saved_at"]


def test_each_publication_is_a_new_version_and_the_old_ones_stay(admin):
    assert publish_text(admin, "One") == "1.0"
    assert publish_text(admin, "Two") == "1.1"
    assert publish_text(admin, "Three", important=True) == "2.0"
    assert publish_text(admin, "Four") == "2.1"

    page = admin.get("/admin/policy").json()

    assert [(old["number"], old["text"]) for old in page["versions"]] == [
        ("2.1", "Four"), ("2.0", "Three"), ("1.1", "Two"), ("1.0", "One"),
    ]  # fmt: skip
    assert page["next"] == {"small": "2.2", "important": "3.0"}
    assert page["draft"] is None  # The draft is online now.


def test_version_ten_comes_after_version_nine(admin):
    for number in range(11):
        publish_text(admin, f"Text {number}")
    assert client().get("/policy").json()["number"] == "1.10"


def test_publish_says_what_is_missing_and_the_old_version_stays(admin):
    refused(publish(admin), 400, "Nothing changed. Edit the policy first.")
    publish_text(admin, "The old text.")
    refused(publish(admin), 400, "Nothing changed. Edit the policy first.")

    save(admin, text="The old text.")
    refused(publish(admin), 400, "Nothing changed. Edit the policy first.")
    save(admin, title=" ", text="", sentence="I agree")
    refused(
        publish(admin, what_changed="  "),
        400,
        "Before you publish, add: a title, a text, "
        "one sentence about what changed.",
    )

    assert client().get("/policy").json()["number"] == "1.0"


@pytest.mark.parametrize(
    "text",
    ["<script>alert(1)</script>", "Read </b> this", "[a link](https://example.com)", "Use `code` here", "<!-- hidden -->"],
)
def test_only_headings_paragraphs_bold_and_lists(admin, text):
    refused(save(admin, text=text), 400, "Use only headings, paragraphs, bold and lists. Links and code do not work here.")


def test_normal_signs_are_fine(admin):
    text = "Children < 16 years & \"others\": 5 > 3.\r\n\r\n1. One\r\n2. Two"
    assert save(admin, text=text).json()["text"] == text.replace("\r\n", "\n")


def test_only_the_twinnest_admin_can_change_the_policy():
    team = full_team()
    person = client()
    signup(person, "asha@example.com")

    for who in (team.owner, team.admin, team.architect, team.maya, team.kim, person):
        refused(who.get("/admin/policy"), 403, ONLY_ADMIN)
        refused(save(who), 403, ONLY_ADMIN)
        refused(publish(who), 403, ONLY_ADMIN)
    for answer in (client().get("/admin/policy"), save(client()), publish(client())):
        assert answer.status_code == 401
    assert client().get("/policy").status_code == 404


def test_nobody_can_change_or_delete_an_old_version(admin):
    publish_text(admin, "One")
    for path in ("/policy", "/policy/1.0", "/admin/policy", "/admin/policy/1.0", "/admin/policy/versions/1.0"):
        for method in ("PUT", "PATCH", "DELETE"):
            assert admin.request(method, path, json=DRAFT).status_code in (404, 405)
    assert client().get("/policy").json()["text"] == "One"


# The answers of the people


def answers() -> list[tuple]:
    with SessionLocal() as db:
        rows = db.execute(
            select(Consent.kind, Consent.answer, PolicyVersion.major, PolicyVersion.minor, Consent.visitor_id)
            .join(PolicyVersion).order_by(Consent.created_at)
        )  # fmt: skip
        return [tuple(row) for row in rows]


def count_visits(answer: bool, version: str = "1.0", visitor: str | None = None):
    return client().post("/policy/visits", json={"answer": answer, "version": version, "visitor_id": visitor})


def test_the_answer_about_visits_is_saved_with_the_version(admin):
    publish_text(admin, "One")
    visitor = str(uuid4())

    assert count_visits(True, visitor=visitor).status_code == 204
    assert count_visits(False).status_code == 204
    publish_text(admin, "Two", important=True)
    # A page that was open before the change: the person answered to the text that they saw.
    assert count_visits(True, "1.0", visitor).status_code == 204

    assert answers() == [
        ("visits", True, 1, 0, visitor), ("visits", False, 1, 0, None), ("visits", True, 1, 0, visitor),
    ]  # fmt: skip


def test_a_no_never_saves_who_it_was(admin):
    publish_text(admin, "One")
    assert count_visits(False, visitor=str(uuid4())).status_code == 204
    assert answers() == [("visits", False, 1, 0, None)]


@pytest.mark.parametrize("version", ["9.9", "1", "one", "1.0.0", "", "99999999999999999999.0"])
def test_an_answer_needs_a_version_that_exists(admin, version):
    publish_text(admin, "One")
    assert count_visits(True, version).status_code == 400
    assert answers() == []


def test_a_new_account_accepts_the_policy_that_is_online_now(admin):
    signup(client(), "asha@example.com")
    publish_text(admin, "One")
    publish_text(admin, "Two", important=True)
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == "asha@example.com"))
        for wrong in (None, "", "1.0", "3.0"):
            with pytest.raises(HTTPException) as refusal:
                policy.accept(db, user, wrong)
            assert refusal.value.status_code == 409
        policy.accept(db, user, "2.0")
        db.commit()
        assert db.scalar(select(Consent.user_id)) == user.id
    assert answers() == [("account", True, 2, 0, None)]


def test_an_account_can_start_while_there_is_no_policy():
    signup(client(), "asha@example.com")
    with SessionLocal() as db:
        policy.accept(db, db.scalar(select(User)), None)
        db.commit()
    assert answers() == []


def test_the_answers_go_away_with_the_account(admin):
    """drop_unconfirmed in routers/auth.py deletes an account that nobody confirmed."""
    signup(client(), "asha@example.com")
    publish_text(admin, "One")
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == "asha@example.com"))
        policy.accept(db, user, "1.0")
        db.commit()
        db.query(AuthSession).filter_by(user_id=user.id).delete()
        db.query(User).filter_by(id=user.id).delete()
        db.commit()
    assert answers() == []


def test_the_admin_sees_the_number_of_answers_and_no_names(admin):
    publish_text(admin, "One")
    count_visits(True, visitor=str(uuid4()))
    count_visits(True, visitor=str(uuid4()))
    count_visits(False)
    publish_text(admin, "Two")

    page = admin.get("/admin/policy")

    assert [(old["number"], old["answers"]) for old in page.json()["versions"]] == [
        ("1.1", {"account": 0, "visits_yes": 0, "visits_no": 0, "contact": 0}),
        ("1.0", {"account": 0, "visits_yes": 2, "visits_no": 1, "contact": 0}),
    ]
    assert "visitor_id" not in page.text and "user_id" not in page.text


# The first version


def test_a_new_database_gets_the_first_version_once():
    policy.seed_policy()
    policy.seed_policy()

    body = client().get("/policy").json()

    assert body["number"] == "1.0" and "Privacy Policy" in body["sentence"]
    assert admin_client().get("/admin/policy").json()["next"]["small"] == "1.1"


def test_the_first_version_never_replaces_a_published_one(admin):
    publish_text(admin, "Our own text")
    policy.seed_policy()
    assert client().get("/policy").json()["text"] == "Our own text"


def test_a_sentence_without_the_link_words_is_not_published(admin):
    save(admin, sentence="I agree")
    refused = publish(admin)
    assert refused.status_code == 400
    assert refused.json()["message"] == (
        "The sentence for the sign-up must have the words Privacy Policy. They become the link."
    )


def test_the_first_version_follows_the_rules_of_the_editor(admin):
    first = json.loads(policy.FIRST_VERSION.read_text())
    assert save(admin, **{key: first[key] for key in DRAFT}).status_code == 200
    assert publish(admin, what_changed=first["what_changed"]).status_code == 201


def test_wrong_input_gets_400(admin):
    for change in ({"text": "a" * 50_001}, {"title": "a" * 101}, {"sentence": "a" * 301}, {"title": "a\nb"},
                   {"text": "a\x00b"}, {"extra": 1}):  # fmt: skip
        assert save(admin, **change).status_code == 400, change
    assert publish(admin, what_changed="a" * 301).status_code == 400
    assert admin.post("/admin/policy/publish", json={"important": True, "what_changed": "x", "number": "7.0"}).status_code == 400
    assert login(client(), "nobody@example.com").status_code == 401
