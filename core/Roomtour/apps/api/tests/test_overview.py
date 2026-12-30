"""The Overview page: who sees it, and what it counts."""

from uuid import uuid4

import pytest
from sqlalchemy import select

from app import razorpay
from app.db import SessionLocal
from app.models import User, now
from app.payment_models import Payment, Wallet

from tests.access_helpers import add_project
from tests.helpers import admin_client, business_owner, client, member, signup


def visit(ref):
    ids = {"visitor_id": str(uuid4()), "visit_id": str(uuid4())}
    return client().post("/events", json={"home_id": "flat-london", "ref": ref, **ids})


def test_the_owner_and_an_admin_see_the_numbers_of_their_business():
    owner = business_owner()
    admin = member(owner, "admin", "admin2@example.com")
    member(owner, "agent", "agent@example.com")
    add_project(owner)
    assert visit(owner.get("/auth/me").json()["id"]).status_code == 202
    business_owner("stranger@example.com")

    for who in (owner, admin):
        response = who.get("/overview", params={"days": 7, "tz": "Asia/Calcutta"})
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["totals"]["projects"] == 1
        assert body["totals"]["members"] == 3
        assert body["totals"]["visits"] == 1
        assert len(body["daily"]) == 7
        assert sum(day["visits"] for day in body["daily"]) == 1
        assert {row["key"] for row in body["members_by_role"]} == {"owner", "admin", "agent"}


def test_other_roles_and_wrong_input_are_refused():
    owner = business_owner()
    for role in ("executive", "architect", "agent"):
        who = member(owner, role, f"{role}@example.com")
        assert who.get("/overview").status_code == 403
    individual = client()
    signup(individual, "person@example.com")
    assert individual.get("/overview").status_code == 403
    assert client().get("/overview").status_code == 401
    assert owner.get("/overview", params={"tz": "Mars/Base"}).status_code == 400
    assert owner.get("/overview", params={"days": 91}).status_code == 400


def test_the_twinnest_admin_sees_the_whole_platform():

    owner = business_owner()
    member(owner, "architect", "architect@example.com")
    business_owner("waiting@example.com", decision=None)
    individual = client()
    signup(individual, "person@example.com")
    add_project(owner)
    with SessionLocal() as db:
        wallet = Wallet(user_id=db.scalar(select(User.id).where(User.email == "person@example.com")))
        db.add(wallet)
        db.flush()
        for status in ("paid", "failed"):
            db.add(Payment(
                wallet_id=wallet.id, user_id=wallet.user_id, item="pack", amount=99900, currency="INR",
                credits=10, status=status, paid_at=now() if status == "paid" else None,
            ))
        db.commit()

    response = admin_client().get("/admin/overview", params={"days": 7, "tz": "Asia/Calcutta"})
    assert response.status_code == 200, response.text
    body = response.json()
    totals = body["totals"]
    assert (totals["businesses"], totals["pending_businesses"]) == (1, 1)
    # The owner, the architect, the waiting owner and the individual. Not the Room Tour 3D admin.
    assert totals["people"] == totals["new_people"] == 4
    assert totals["projects"] == 1
    assert sum(day["people"] for day in body["daily"]) == 4
    assert sum(day["businesses"] for day in body["daily"]) == 2
    assert {row["key"]: row["count"] for row in body["businesses_by_status"]} == {"approved": 1, "pending": 1}
    assert {row["key"] for row in body["people_by_role"]} >= {"owner", "architect", "individual"}
    assert [(row["plans"], row["leads"]) for row in body["top_businesses"]] == [(0, 0)]
    # The admin has no currency, so US dollars. The tests have no Razorpay, so there is no rate for the rupees.
    assert body["revenue"] == {"currency": "USD", "decimals": 2, "amount": 0, "left_out": 1}
    assert body["plan_reading_problem"] is False
    assert totals["payments"] == sum(day["payments"] for day in body["daily"]) == 1


def test_only_the_twinnest_admin_sees_the_platform():
    owner = business_owner()
    assert owner.get("/admin/overview").status_code == 403
    assert client().get("/admin/overview").status_code == 401


def paid_payments(*payments):
    individual = client()
    signup(individual, "person@example.com")
    with SessionLocal() as db:
        wallet = Wallet(user_id=db.scalar(select(User.id).where(User.email == "person@example.com")))
        db.add(wallet)
        db.flush()
        for currency, amount in payments:
            db.add(Payment(
                wallet_id=wallet.id, user_id=wallet.user_id, item="pack", amount=amount, currency=currency,
                credits=10, status="paid", paid_at=now(),
            ))
        db.commit()


def admin_with(currency):
    admin = admin_client()
    choices = {"language": "en", "currency": currency, "unit": "m"}
    assert admin.put("/settings", json=choices).status_code == 200
    return admin


@pytest.fixture
def rates(monkeypatch):
    """One dollar is 80 rupees, 160 yen or 0.5 dinars. Razorpay has no rate for the rest."""
    smallest_units = {"INR": 8000, "JPY": 160, "KWD": 500}  # for one dollar

    def convert(cents, currency):
        if currency not in smallest_units:
            raise ValueError("no rate")
        return cents * smallest_units[currency] // 100

    monkeypatch.setattr(razorpay, "is_ready", lambda: True)
    monkeypatch.setattr(razorpay, "convert", convert)
    return smallest_units


def test_all_payments_are_one_amount_in_the_currency_of_the_admin(rates):
    # $5 + $59, 800 rupees, 2 dinars: in dollars 64 + 10 + 4.
    paid_payments(("USD", 500), ("USD", 5900), ("INR", 80000), ("KWD", 2000))
    for currency, shown, decimals, amount in (
        (None, "USD", 2, 7800), ("USD", "USD", 2, 7800), ("INR", "INR", 2, 624000), ("JPY", "JPY", 0, 12480),
    ):
        body = admin_with(currency).get("/admin/overview").json()
        assert body["revenue"] == {"currency": shown, "decimals": decimals, "amount": amount, "left_out": 0}
        assert body["totals"]["payments"] == 4


def test_a_payment_with_no_exchange_rate_is_not_in_the_amount_and_the_answer_says_so(rates, monkeypatch):
    paid_payments(("INR", 950000), ("USD", 500), ("IDR", 8320000))
    admin = admin_with("INR")
    revenue = admin.get("/admin/overview").json()["revenue"]
    assert (revenue["amount"], revenue["left_out"]) == (990000, 1)
    # No Razorpay at all: only the payments in the currency of the admin count.
    monkeypatch.setattr(razorpay, "is_ready", lambda: False)
    revenue = admin.get("/admin/overview").json()["revenue"]
    assert (revenue["currency"], revenue["amount"], revenue["left_out"]) == ("INR", 950000, 2)
