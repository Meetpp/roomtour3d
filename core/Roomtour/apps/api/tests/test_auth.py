"""Sign-up, sign-in, sign-out, sessions and the admin account."""

from datetime import timedelta

import pytest
from sqlalchemy import func, select

from app.config import Settings, settings
from app.db import SessionLocal
from app.models import AuthSession, Membership, Organization, User, now
from app.seed import seed_admin
from tests.helpers import ADMIN, PASSWORD, accept, client, login, lookup, signup


def count(model) -> int:
    with SessionLocal() as db:
        return db.scalar(select(func.count()).select_from(model))


# --- sign-up ---


def test_individual_signs_up_and_is_signed_in():
    user = client()
    response = signup(user, "a@example.com")
    assert response.status_code == 201
    assert response.json() == user.get("/auth/me").json()
    assert response.json()["role"] == "individual"
    assert response.json()["organization"] is None


def test_business_signup_creates_a_pending_business_with_its_owner():
    me = signup(client(), "a@example.com", "business").json()
    assert me["role"] == "owner"
    assert me["organization"]["name"] == "Acme Homes"
    assert me["organization"]["status"] == "pending"


def test_email_is_unique_in_any_letter_case():
    signup(client(), "a@example.com")
    response = signup(client(), "  A@Example.com ")
    assert response.status_code == 409
    assert "Sign in instead" in response.json()["message"]
    assert response.cookies.get("tn_session") is None


def test_refused_signup_leaves_no_business_behind():
    signup(client(), "a@example.com")
    assert signup(client(), "a@example.com", "business").status_code == 409
    assert count(Organization) == 0 and count(Membership) == 0


@pytest.mark.parametrize("length, status", [(7, 400), (8, 201), (128, 201), (129, 400)])
def test_password_length_limits(length, status):
    assert signup(client(), "a@example.com", password=("tree-lamp" * 15)[:length]).status_code == status


def test_password_keeps_spaces_and_unicode():
    password = "  pässwörd 密码  "
    assert signup(client(), "a@example.com", password=password).status_code == 201
    assert login(client(), "a@example.com", password).status_code == 200
    assert login(client(), "a@example.com", password.strip()).status_code == 401


def test_names_are_trimmed_and_may_use_any_script():
    me = signup(client(), "a@example.com", name="  आशा पाटील  ").json()
    assert me["name"] == "आशा पाटील"


# --- sign-in and sessions ---


def test_wrong_password_and_unknown_email_look_the_same():
    signup(client(), "a@example.com")
    wrong = login(client(), "a@example.com", "wrong-password")
    unknown = login(client(), "b@example.com")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json() == {"message": "Wrong email or password."}
    assert "set-cookie" not in wrong.headers


def test_login_accepts_any_letter_case_of_the_email():
    signup(client(), "a@example.com")
    assert login(client(), "A@EXAMPLE.COM").status_code == 200


def test_session_cookie_is_protected():
    cookie = signup(client(), "a@example.com").headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie
    assert f"max-age={settings.session_days * 24 * 3600}" in cookie
    assert "secure" not in cookie


def test_cookie_is_secure_over_https(monkeypatch):
    monkeypatch.setattr(settings, "cookie_secure", True)
    assert "secure" in signup(client(), "a@example.com").headers["set-cookie"].lower()


def test_logout_ends_only_this_session():
    laptop, phone = client(), client()
    signup(laptop, "a@example.com")
    login(phone, "a@example.com")
    token = laptop.cookies["tn_session"]

    assert laptop.post("/auth/logout").status_code == 204
    assert laptop.get("/auth/me").status_code == 401
    assert phone.get("/auth/me").status_code == 200

    # A copy of the old cookie must not work.
    replay = client()
    replay.cookies.set("tn_session", token)
    assert replay.get("/auth/me").status_code == 401


def test_logout_without_a_session_is_fine():
    assert client().post("/auth/logout").status_code == 204


@pytest.mark.parametrize("cookie", [None, "", "not-a-token", "x" * 4000])
def test_me_refuses_a_missing_or_false_cookie(cookie):
    who = client()
    if cookie is not None:
        who.cookies.set("tn_session", cookie)
    response = who.get("/auth/me")
    assert response.status_code == 401
    assert response.json() == {"message": "Please sign in."}


def test_expired_session_is_refused():
    user = client()
    signup(user, "a@example.com")
    with SessionLocal() as db:
        db.scalars(select(AuthSession)).one().expires_at = now() - timedelta(seconds=1)
        db.commit()
    assert user.get("/auth/me").status_code == 401


def test_no_plain_password_or_token_is_stored():
    user = client()
    signup(user, "a@example.com")
    with SessionLocal() as db:
        stored = db.scalar(select(User.password_hash).where(User.email == "a@example.com"))
        assert stored.startswith("$argon2id$") and PASSWORD not in stored
        assert user.cookies["tn_session"] not in db.scalars(select(AuthSession.token_hash)).all()


# --- admin account and settings ---


def test_admin_is_created_once():
    before = count(User)
    seed_admin()
    seed_admin()
    assert count(User) == before
    assert login(client(), *ADMIN).json()["role"] == "platform_admin"


def test_admin_seed_does_not_take_over_a_normal_account(monkeypatch):
    signup(client(), "taken@example.com")
    monkeypatch.setattr(settings, "admin_email", "taken@example.com")
    seed_admin()
    assert login(client(), "taken@example.com").json()["role"] == "individual"


def test_no_admin_without_the_settings(monkeypatch):
    monkeypatch.setattr(settings, "admin_email", "new@example.com")
    monkeypatch.setattr(settings, "admin_password", "")
    before = count(User)
    seed_admin()
    assert count(User) == before


def test_plain_postgres_address_gets_the_driver():
    url = Settings(database_url="postgresql://u:p@host:5432/db?sslmode=require").database_url
    assert url.get_secret_value() == "postgresql+psycopg://u:p@host:5432/db?sslmode=require"


def test_allowed_hosts_also_accept_a_full_address():
    names = Settings(allowed_hosts="localhost, https://api.example/ ,http://b.example").allowed_host_list
    assert names == ["localhost", "api.example", "b.example"]


def test_production_always_protects_the_cookie():
    live = Settings(
        app_env="production", cookie_secure=False, cors_origins="https://a.example",
        allowed_hosts="a.example", database_url="postgresql://u:p@host/db",
    )
    assert live.cookie_secure


@pytest.mark.parametrize("email", ["a@example.com", "nobody@example.com"])
def test_too_many_wrong_passwords_stop_the_login(email):
    signup(client(), "a@example.com")
    signup(client(), "b@example.com")
    statuses = [login(client(), email.upper(), "wrong-password").status_code for _ in range(11)]
    assert statuses == [401] * 10 + [429]
    # Also the right password, or a guess would still show when it is right.
    assert login(client(), email).status_code == 429
    assert login(client(), "b@example.com").status_code == 200


def test_a_good_login_starts_the_count_again():
    signup(client(), "a@example.com")
    for _ in range(2):
        for _ in range(9):
            assert login(client(), "a@example.com", "wrong-password").status_code == 401
        assert login(client(), "a@example.com").status_code == 200


def test_sign_in_calls_share_a_strict_limit(monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_sign_in", "4/minute")
    one = client()
    first = [
        signup(one, "a@example.com"), login(one, "a@example.com"),
        lookup(one, "nope"), accept(one, "nope", "b@example.com"),
    ]
    assert [answer.status_code for answer in first] == [201, 200, 404, 404]
    for answer in (signup(one, "c@example.com"), login(one, "a@example.com"), lookup(one, "x"), accept(one, "x", "d@example.com")):
        assert answer.status_code == 429
        assert set(answer.json()) == {"message"}
