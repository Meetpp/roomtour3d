"""SECURITY.md, checked on the sign-in endpoints."""

from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import User
from tests.helpers import BUSINESS, PASSWORD, accept, business_owner, client, invite, login, signup, signup_body

ORIGIN = "http://localhost:3000"


def refused(response) -> None:
    assert response.status_code == 400, response.text
    assert set(response.json()) == {"message"}
    assert PASSWORD not in response.text  # Values are never sent back.


@pytest.mark.parametrize(
    "change",
    [
        {"name": ""},
        {"name": "   "},
        {"name": "x" * 101},
        {"name": "bad\x00name"},
        {"name": 5},
        {"email": "no-at-sign"},
        {"email": "a@" + "b" * 300 + ".com"},
        {"email": None},
        {"account_type": "platform_admin"},
        {"is_platform_admin": True},
        {"role": "owner"},
        {"business": BUSINESS},  # An individual has no business.
    ],
)
def test_wrong_signup_input(change):
    refused(client().post("/auth/signup", json={**signup_body("a@example.com"), **change}))


@pytest.mark.parametrize(
    "business",
    [
        None,
        {},
        {**BUSINESS, "name": " "},
        {**BUSINESS, "name": "x" * 151},
        {**BUSINESS, "city": "x" * 101},
        {**BUSINESS, "phone": "1" * 31},
        {**BUSINESS, "city": "Pu\x00ne"},
        {**BUSINESS, "status": "approved"},  # Nobody approves themselves.
    ],
)
def test_wrong_business_input(business):
    refused(client().post("/auth/signup", json=signup_body("a@example.com", "business", business=business)))


@pytest.mark.parametrize(
    "url", ["/auth/signup", "/auth/login", "/invitations/lookup", "/invitations/accept"]
)
@pytest.mark.parametrize("content", [b"", b"{not json", b"[]", b'"text"'])
def test_body_that_is_not_an_object(url, content):
    response = client().post(url, content=content, headers={"Content-Type": "application/json"})
    assert response.status_code == 400
    assert set(response.json()) == {"message"}


def test_login_refuses_unknown_fields_and_long_values():
    refused(client().post("/auth/login", json={"email": "a@example.com", "password": PASSWORD, "admin": True}))
    refused(client().post("/auth/login", json={"email": "a@example.com", "password": "x" * 129}))


def test_text_that_looks_like_sql_is_only_text():
    name = "Robert'); DROP TABLE users;--"
    assert signup(client(), "a@example.com", name=name).json()["name"] == name
    with SessionLocal() as db:
        assert name in db.scalars(select(User.name)).all()


def test_same_email_at_the_same_time_makes_one_account():
    with ThreadPoolExecutor(5) as pool:
        statuses = list(pool.map(lambda _: signup(client(), "a@example.com").status_code, range(5)))
    assert sorted(statuses) == [201, 409, 409, 409, 409]


@pytest.mark.parametrize("url", ["/auth/signup", "/auth/login", "/auth/logout", "/invitations"])
def test_change_from_another_web_site_is_refused(url):
    response = client().post(url, json={}, headers={"Origin": "https://evil.example"})
    assert response.status_code == 403
    assert response.json() == {"message": "This address is not allowed."}


def test_our_web_app_may_send_the_cookie():
    response = client().options(
        "/auth/login",
        headers={"Origin": ORIGIN, "Access-Control-Request-Method": "POST"},
    )
    assert response.headers["access-control-allow-origin"] == ORIGIN
    assert response.headers["access-control-allow-credentials"] == "true"


def test_unknown_host_is_refused():
    assert client().get("/health", headers={"Host": "evil.example"}).status_code == 400


def test_answers_are_not_cached_and_carry_security_headers():
    headers = signup(client(), "a@example.com").headers
    assert headers["cache-control"] == "no-store"
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["x-frame-options"] == "DENY"


def test_unknown_address_and_method_use_the_same_error_shape():
    for response in (client().get("/nothing"), client().get("/auth/login")):
        assert response.status_code in (404, 405)
        assert set(response.json()) == {"message"}
