"""The test payment of a booking amount (F14): only a locked record, only real money of Razorpay, one time."""

from concurrent.futures import ThreadPoolExecutor

import pytest
from pydantic import SecretStr
from sqlalchemy import select

from app.config import settings
from app.db import SessionLocal
from app.payment_models import BookingPayment, CreditEntry
from tests.access_helpers import full_team
from tests.test_billing import PAYMENTS, event, razorpay_orders, result, send  # noqa: F401  (a fixture)
from tests.test_bookings import BUYER, confirmed, create, setup


@pytest.fixture
def team():
    return full_team()


@pytest.fixture
def locked(team):
    return confirmed(team.maya, setup(team))


def start(who, booking, amount=10000):
    return who.post(f"/bookings/{booking}/payment", json={"amount": amount})


def verify(who, booking, order_id, payment_id="pay_1", **options):
    return who.post(f"/bookings/{booking}/payment/verify", json=result(order_id, payment_id, **options))


def test_a_payment_shows_on_the_record_and_does_not_change_it(team, locked, razorpay_orders):  # noqa: F811
    before = team.maya.get(f"/bookings/{locked}").json()
    assert (before["payment"], before["payments_ready"]) == (None, True)
    order = start(team.maya, locked, 10000.5)
    assert (order.status_code, order.json()["amount"], order.json()["currency"]) == (201, 1000050, "INR")
    assert razorpay_orders[0]["amount"] == 1000050
    # The payment window fills in the buyer, not the person who sells.
    assert (order.json()["email"], order.json()["phone"]) == (None, "+919876543210")
    # An order alone is not a payment.
    assert team.maya.get(f"/bookings/{locked}").json()["payment"] is None

    paid = verify(team.maya, locked, order.json()["order_id"])
    assert paid.status_code == 200
    after = paid.json()
    assert (after["payment"]["amount"], after["payment"]["reference"]) == (10000.5, "pay_1")
    assert (after["hash"], after["unchanged"]) == (before["hash"], True)
    assert start(team.owner, locked).status_code == 409
    # It gives no credits: that is for a payment of the business to Room Tour 3D.
    with SessionLocal() as db:
        assert db.scalars(select(CreditEntry).where(CreditEntry.action.like("buy%"))).all() == []


def test_only_a_locked_record_and_only_the_roles_of_bookings(team, locked):
    for who in (team.kim, team.architect):
        assert start(who, locked).status_code == 403
        assert verify(who, locked, "order_1").status_code == 403
    at = setup(team)
    draft = create(team.maya, at).json()["id"]
    assert start(team.maya, draft).status_code == 409
    team.maya.post(f"/bookings/{draft}/builder")
    assert start(team.maya, draft).status_code == 409
    team.maya.post(f"/bookings/{draft}/buyer", json=BUYER)
    assert start(team.maya, draft).status_code == 201


@pytest.mark.parametrize("amount", [0, -5, 0.5, 9250000.01, 100.001, "abc", None])
def test_wrong_amounts(team, locked, razorpay_orders, amount):  # noqa: F811
    assert start(team.maya, locked, amount).status_code == 400
    assert razorpay_orders == []


def test_false_results_and_payments_without_the_money(team, locked):
    order_id = start(team.maya, locked).json()["order_id"]
    assert verify(team.maya, locked, order_id, secret="false").status_code == 400
    assert verify(team.maya, locked, "order_999").status_code == 404
    # The payment of one record does not count for another one.
    other = confirmed(team.maya, setup(team))
    assert verify(team.maya, other, order_id).status_code == 404
    for number, (change, status) in enumerate(
        [({"status": "failed"}, 402), ({"amount": 100}, 402), ({"status": "authorized"}, 409)]
    ):
        PAYMENTS[f"pay_x{number}"] = (order_id, change)
        assert verify(team.maya, locked, order_id, f"pay_x{number}").status_code == status
    assert team.maya.get(f"/bookings/{locked}").json()["payment"] is None


def test_the_webhook_and_the_browser_count_one_time(team, locked):
    order_id = start(team.maya, locked).json()["order_id"]
    body = result(order_id)
    with ThreadPoolExecutor(2) as pool:
        browser = pool.submit(team.maya.post, f"/bookings/{locked}/payment/verify", json=body)
        webhook = pool.submit(send, event(order_id))
        assert (browser.result().status_code, webhook.result().status_code) == (200, 204)
    with SessionLocal() as db:
        assert [row.status for row in db.scalars(select(BookingPayment))] == ["paid"]


def test_a_second_payment_is_marked_to_give_back(team, locked):
    first, second = (start(team.maya, locked).json()["order_id"] for _ in range(2))
    assert verify(team.maya, locked, first, "pay_1").status_code == 200
    again = verify(team.maya, locked, second, "pay_2")
    assert (again.status_code, again.json()["payment"]["reference"]) == (200, "pay_1")
    with SessionLocal() as db:
        assert sorted(row.status for row in db.scalars(select(BookingPayment))) == ["extra", "paid"]


@pytest.mark.parametrize(("key_id", "secret"), [("", ""), ("rzp_live_1", "x")])
def test_without_test_keys_nobody_can_pay(team, locked, monkeypatch, key_id, secret):
    monkeypatch.setattr(settings, "razorpay_key_id", key_id)
    monkeypatch.setattr(settings, "razorpay_key_secret", SecretStr(secret))
    assert team.maya.get(f"/bookings/{locked}").json()["payments_ready"] is False
    assert start(team.maya, locked).status_code == 503
