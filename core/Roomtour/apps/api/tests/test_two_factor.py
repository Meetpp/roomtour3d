"""Two-step sign-in: the switch of the admin for every account, and the code after the password."""

import re
from datetime import timedelta

import pytest
from sqlalchemy import select, update

from app import email_links, two_factor, two_factor_off
from app.db import SessionLocal
from app.models import SignInStep, now
from tests.helpers import ADMIN, PASSWORD, admin_client, client, login, signup

EMAIL = "asha@example.com"
OTHER = "ravi@example.com"
NEW = "a-new-password-1"


@pytest.fixture(autouse=True)
def inbox(monkeypatch) -> list[tuple[str, str, str]]:
    emails = []
    monkeypatch.setattr(two_factor, "send_email", lambda *email: emails.append(email))
    return emails


def code_in(email) -> str:
    return re.search(r"^(\d{6})$", email[2], re.M).group(1)


def wrong(code: str) -> str:
    return ("1" if code[0] != "1" else "2") + code[1:]


def start(who):
    return who.post("/admin/two-factor")


def send_code(who, code):
    return who.post("/auth/login/code", json={"code": code})


def turn_off(who):
    return who.post("/admin/two-factor/off")


def turn_on():
    """The admin turns it on for every account."""
    admin = admin_client()
    assert start(admin).status_code == 204
    return admin


@pytest.fixture
def person():
    """Makes a signed-in person, with two-step sign-in on for everybody."""

    def make(email=EMAIL):
        who = client()
        assert signup(who, email).status_code == 201
        turn_on()
        return who

    return make


def signed_in(who) -> bool:
    return who.get("/auth/me").status_code == 200


def is_on() -> bool:
    with SessionLocal() as db:
        return two_factor.is_on(db)


def make_steps_old() -> None:
    with SessionLocal() as db:
        db.execute(update(SignInStep).values(expires_at=now() - timedelta(seconds=1)))
        db.commit()


def steps() -> list[SignInStep]:
    with SessionLocal() as db:
        return list(db.scalars(select(SignInStep)))


# --- The switch of the admin ---


def test_it_is_off_at_the_start(inbox):
    signup(client(), EMAIL)
    assert login(client(), EMAIL).status_code == 200
    assert admin_client().get("/admin/two-factor").json() == {"on": False}
    assert inbox == []


def test_the_switch_needs_no_code_and_sends_no_email(inbox):
    admin = turn_on()
    assert is_on() and inbox == [] and steps() == []
    assert admin.get("/admin/two-factor").json() == {"on": True}
    assert start(admin).status_code == 204  # Two clicks are no error.
    assert turn_off(admin).status_code == 204
    assert not is_on()


def test_it_applies_to_every_account_and_keeps_the_sessions(inbox):
    who = client()
    signup(who, EMAIL)
    admin = turn_on()
    assert signed_in(who) and signed_in(admin)
    for email, password in ((EMAIL, PASSWORD), ADMIN):
        assert login(client(), email, password).status_code == 202
        assert inbox[-1][0] == email


def test_a_new_account_needs_a_code_at_its_next_sign_in(inbox):
    turn_on()
    signup(client(), EMAIL)
    assert login(client(), EMAIL).status_code == 202


def test_only_the_admin_can_see_or_change_it(inbox):
    who = client()
    signup(who, EMAIL)
    for answer in (who.get("/admin/two-factor"), start(who), turn_off(who)):
        assert answer.status_code == 403
    assert client().get("/admin/two-factor").status_code == 401
    assert not is_on()


def test_a_person_has_no_switch_of_their_own():
    who = client()
    signup(who, EMAIL)
    assert "two_factor" not in who.get("/auth/me").json()
    assert who.post("/auth/two-factor", json={"password": PASSWORD}).status_code == 404


def test_a_visitor_cannot_turn_it_on_or_off():
    assert start(client()).status_code == 401
    assert turn_off(client()).status_code == 401


# --- Sign in ---


def test_the_password_alone_gives_no_session(inbox, person):
    person()
    who = client()
    answer = login(who, EMAIL)
    assert (answer.status_code, answer.json()) == (202, {"status": "code_needed"})
    assert "tn_session" not in who.cookies and not signed_in(who)
    # The cookie of the step is no session, also under the other name.
    thief = client()
    thief.cookies.set("tn_session", who.cookies["tn_step"])
    assert not signed_in(thief)

    done = send_code(who, code_in(inbox[-1]))
    assert done.status_code == 200 and done.json()["email"] == EMAIL
    assert signed_in(who) and "tn_step" not in who.cookies


def test_a_person_without_it_gets_no_email(inbox):
    signup(client(), EMAIL)
    assert login(client(), EMAIL).status_code == 200
    assert inbox == [] and steps() == []


def test_a_wrong_password_sends_no_code(inbox, person):
    person()
    inbox.clear()
    assert login(client(), EMAIL, "wrong-password").status_code == 401
    assert inbox == []


def test_the_step_cookie_is_hidden_from_scripts(person):
    person()
    cookie = login(client(), EMAIL).headers["set-cookie"]
    assert cookie.startswith("tn_step=") and "HttpOnly" in cookie and "SameSite=lax" in cookie


def test_a_wrong_code_can_be_corrected(inbox, person):
    person()
    who = client()
    login(who, EMAIL)
    assert send_code(who, wrong(code_in(inbox[-1]))).status_code == 400
    assert not signed_in(who)
    assert send_code(who, code_in(inbox[-1])).status_code == 200


def test_the_code_works_only_in_the_browser_of_the_password(inbox, person):
    person()
    who, other = client(), client()
    login(who, EMAIL)
    first = code_in(inbox[-1])
    assert send_code(other, first).status_code == 410
    login(other, EMAIL)
    second = code_in(inbox[-1])
    if first != second:  # One time in a million they are the same.
        assert send_code(other, first).status_code == 400
    assert send_code(other, second).status_code == 200


def test_a_code_works_one_time(inbox, person):
    person()
    who = client()
    login(who, EMAIL)
    token, code = who.cookies["tn_step"], code_in(inbox[-1])
    assert send_code(who, code).status_code == 200
    again = client()
    again.cookies.set("tn_step", token)
    assert send_code(again, code).status_code == 410


def test_an_old_and_an_unknown_step(inbox, person):
    person()
    who = client()
    login(who, EMAIL)
    make_steps_old()
    assert send_code(who, code_in(inbox[-1])).status_code == 410
    who = client()
    who.cookies.set("tn_step", "unknown")
    assert send_code(who, "123456").status_code == 410


def test_zeros_at_the_start_stay(inbox, person, monkeypatch):
    person()
    monkeypatch.setattr(two_factor.secrets, "randbelow", lambda _: 4213)
    who = client()
    login(who, EMAIL)
    assert code_in(inbox[-1]) == "004213"
    assert send_code(who, "004213").status_code == 200


@pytest.mark.parametrize("code", ["", "12345", "1234567", "abcdef", "12 456", "123456\n", "١٢٣٤٥٦", None, 123456])
def test_a_code_with_a_wrong_form(code, person):
    person()
    who = client()
    login(who, EMAIL)
    assert send_code(who, code).status_code == 400


# --- Limits ---


def test_too_many_wrong_codes_also_with_a_new_sign_in(inbox, person):
    person()
    who = client()
    login(who, EMAIL)
    for _ in range(4):
        assert send_code(who, wrong(code_in(inbox[-1]))).status_code == 400
    login(who, EMAIL)  # The correct password does not reset the counter.
    assert send_code(who, wrong(code_in(inbox[-1]))).status_code == 400
    assert send_code(who, code_in(inbox[-1])).status_code == 429
    assert not signed_in(who)


def test_too_many_emails(inbox, person):
    person()
    sent = len(inbox)
    for _ in range(5):
        assert login(client(), EMAIL).status_code == 202
    assert login(client(), EMAIL).status_code == 429
    assert len(inbox) == sent + 5


# --- The email does not go out ---


def test_no_email_no_sign_in(monkeypatch, caplog, person):
    person()

    def broken(to, subject, text, html):
        raise OSError(f"cannot send to {to}: {text}")

    monkeypatch.setattr(two_factor, "send_email", broken)
    who = client()
    answer = login(who, EMAIL)
    assert answer.status_code == 503 and "could not send" in answer.json()["message"]
    assert "tn_step" not in who.cookies and not signed_in(who)
    assert "OSError" in caplog.text and EMAIL not in caplog.text


# --- A new password ends an open step ---


def test_a_change_of_the_password(inbox, person):
    who, half = person(), client()
    login(half, EMAIL)
    code = code_in(inbox[-1])
    body = {"current_password": PASSWORD, "password": NEW}
    assert who.post("/auth/change-password", json=body).status_code == 204
    assert send_code(half, code).status_code == 410
    assert login(client(), EMAIL, NEW).status_code == 202


def test_a_reset_of_the_password(inbox, person, monkeypatch):
    links = []
    monkeypatch.setattr(email_links, "send_email", lambda to, subject, text, html: links.append(text))
    person()
    half = client()
    login(half, EMAIL)
    client().post("/auth/forgot-password", json={"email": EMAIL})
    token = re.search(r"#token=(\S+)", links[0]).group(1)
    assert client().post("/auth/reset-password", json={"token": token, "password": NEW}).status_code == 204
    assert send_code(half, code_in(inbox[-1])).status_code == 410
    assert login(client(), EMAIL, NEW).status_code == 202  # The link does not replace the code.


# --- Turn it off ---


def test_turn_it_off(inbox):
    signup(client(), EMAIL)
    admin, half = turn_on(), client()
    login(half, EMAIL)
    assert turn_off(admin).status_code == 204
    assert not is_on()
    assert login(client(), EMAIL).status_code == 200
    # A sign-in that already waits for its code can still end.
    assert send_code(half, code_in(inbox[-1])).status_code == 200


def test_the_command_that_turns_it_off_without_a_sign_in(person):
    person()
    assert "is off for every account" in two_factor_off.main()
    assert login(client(), EMAIL).status_code == 200
    assert login(client(), *ADMIN).status_code == 200
    assert "Nothing changed" in two_factor_off.main()


# --- Secrets ---


def test_the_code_is_in_no_log_no_answer_and_not_in_the_database(inbox, person, caplog):
    caplog.set_level("INFO")
    person()
    who = client()
    answer = login(who, EMAIL)
    code, token = code_in(inbox[-1]), who.cookies["tn_step"]
    [step] = steps()
    saved = (step.token_hash, step.code_hash)
    assert token not in saved
    # Without the token, a person with the database cannot try the million codes.
    assert two_factor.hash_token(code) not in saved
    assert code not in answer.text and code not in answer.headers["set-cookie"]
    assert send_code(who, code).status_code == 200
    assert code not in caplog.text and token not in caplog.text


def test_used_codes_do_not_count_toward_the_limit(inbox, person):
    person()
    for _ in range(8):
        who = client()
        assert login(who, EMAIL).status_code == 202
        assert send_code(who, code_in(inbox[-1])).status_code == 200


def test_a_locked_person_gets_no_new_code(inbox, person):
    person()
    who = client()
    login(who, EMAIL)
    code = code_in(inbox[-1])
    for _ in range(5):
        send_code(who, wrong(code))
    sent = len(inbox)
    answer = login(client(), EMAIL)
    assert answer.status_code == 429 and "wrong codes" in answer.json()["message"]
    assert len(inbox) == sent
