"""Plan and payment: only money that Razorpay really has changes a plan or adds credits, one time."""

import hashlib
import hmac
import json as jsonlib
import math
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import timedelta
from itertools import count

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import select

from app import currencies, razorpay
from app.config import settings
from app.db import SessionLocal, engine
from app.models import Membership, Organization, ServiceAnswer, User, now
from app.payment_models import CreditEntry, Payment, PriceChange, Wallet
from app.prices import HIGHEST, HIGHEST_PRICE, START, WELCOME_CREDITS
from app.routers import billing as billing_router
from app.routers.settings import CURRENCIES
from tests.helpers import admin_client, business_owner, client, member, signup

DOLLARS = {"code": "USD", "decimals": 2}
SECRET = "not-a-real-secret"
WEBHOOK_SECRET = "not-a-real-webhook-secret"
# What our stand-in for Razorpay knows about each payment: its order, and what is different from
# a normal payment that Razorpay has captured.
PAYMENTS: dict[str, tuple[str, dict]] = {}
# What it gives for $1, in the smallest unit. It rounds up, like the real one.
RATES = {"INR": 8229.2246, "EUR": 98.0633, "CAD": 138.41, "JPY": 153.1624, "KWD": 329.983, "IDR": 1663874.8674}


@pytest.fixture(autouse=True)
def razorpay_orders(monkeypatch):
    """A Razorpay that accepts every order. Returns the orders that it got."""
    monkeypatch.setattr(settings, "razorpay_key_id", "rzp_test_sample")
    monkeypatch.setattr(settings, "razorpay_key_secret", SecretStr(SECRET))
    monkeypatch.setattr(settings, "razorpay_webhook_secret", SecretStr(WEBHOOK_SECRET))
    PAYMENTS.clear()
    numbers, orders = count(1), []

    def post(url, *, json, auth, timeout):
        orders.append({**json, "url": url, "auth": auth})
        answer = {"id": f"order_{next(numbers)}", "entity": "order", "status": "created", **json}
        return httpx.Response(200, json=answer, request=httpx.Request("POST", url))

    def get(url, *, auth, timeout, params=None):
        assert auth == (settings.razorpay_key_id, SECRET)
        if url == razorpay.RATES_URL:
            converted = math.ceil(params["amount"] * RATES[params["conversion_currency"]] / 100)
            answer = {**params, "converted_amount": converted, "expiry_time": 1798285958}
            return httpx.Response(200, json=answer, request=httpx.Request("GET", url))

        def payment(payment_id):
            order_id, change = PAYMENTS[payment_id]
            made = orders[int(order_id.removeprefix("order_")) - 1]
            return {
                "id": payment_id, "entity": "payment", "order_id": order_id, "status": "captured",
                "amount": made["amount"], "currency": made["currency"], "email": "person@example.com",
                "created_at": int(now().timestamp()), **change,
            }

        if url.startswith(razorpay.ORDERS_URL):
            asked = url.removeprefix(f"{razorpay.ORDERS_URL}/").removesuffix("/payments")
            tries = [payment(payment_id) for payment_id, (order_id, _) in PAYMENTS.items() if order_id == asked]
            answer = {"entity": "collection", "count": len(tries), "items": tries}
        else:
            answer = payment(url.removeprefix(f"{razorpay.PAYMENTS_URL}/"))
        return httpx.Response(200, json=answer, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "post", post)
    monkeypatch.setattr(httpx, "get", get)
    return orders


@pytest.fixture
def person():
    who = client()
    signup(who, "person@example.com")
    return who


def order(who, item="individual"):
    shown = {"amount": START[item].price, "credits": START[item].credits}
    return who.post("/billing/orders", json={"item": item, **shown})


def result(order_id: str, payment_id="pay_1", secret=SECRET) -> dict:
    """What the browser gets after the person paid."""
    PAYMENTS.setdefault(payment_id, (order_id, {}))
    signature = hmac.new(secret.encode(), f"{order_id}|{payment_id}".encode(), hashlib.sha256).hexdigest()
    return {"order_id": order_id, "payment_id": payment_id, "signature": signature}


def pay(who, item="individual", payment_id="pay_1"):
    order_id = order(who, item).json()["order_id"]
    return who.post("/billing/verify", json=result(order_id, payment_id))


def test_a_new_person_has_no_plan_and_the_free_credits(person):
    billing = person.get("/billing").json()
    assert billing["ready"] is True
    assert billing["plan"] == {"name": "Individual", "state": "none", "ends_at": None}
    assert billing["credits"] == {"total": WELCOME_CREDITS, "plan": 0, "extra": WELCOME_CREDITS, "level": "ok"}
    assert [item["id"] for item in billing["items"]] == ["individual", "pack_500", "pack_2000", "pack_5000"]
    assert (billing["currency"], billing["items"][0]["price"]) == (DOLLARS, 500)
    assert billing["payments"] == []


def test_the_server_decides_the_price_and_the_secret_stays_on_the_server(person, razorpay_orders):
    answer = order(person)
    assert answer.status_code == 201
    assert answer.json() == {
        "key_id": "rzp_test_sample",
        "order_id": "order_1",
        "name": "Individual",
        "amount": 500,
        "currency": "USD",
        # The page fills in the signed-in person. Only a booking has the contact of somebody else.
        "email": None,
        "phone": None,
    }
    assert SECRET not in answer.text + person.get("/billing").text
    sent = razorpay_orders[0]
    assert (sent["url"], sent["auth"]) == (razorpay.ORDERS_URL, ("rzp_test_sample", SECRET))
    assert (sent["amount"], sent["currency"], len(sent["receipt"])) == (500, "USD", 36)


def test_an_order_alone_changes_nothing(person):
    order(person)
    billing = person.get("/billing").json()
    assert (billing["plan"]["state"], billing["credits"]["total"]) == ("none", WELCOME_CREDITS)
    assert billing["payments"] == []


def test_a_genuine_payment_starts_the_plan(person):
    billing = pay(person).json()
    assert billing == person.get("/billing").json()
    assert billing["plan"]["state"] == "active"
    assert billing["credits"] == {
        "total": WELCOME_CREDITS + 625, "plan": 625, "extra": WELCOME_CREDITS, "level": "ok",
    }
    assert [(p["name"], p["amount"]) for p in billing["payments"]] == [("Individual", 500)]
    with SessionLocal() as db:
        ends_at = db.scalars(select(Wallet)).one().plan_ends_at
        assert timedelta(days=29, hours=23) < ends_at - now() <= timedelta(days=30)


def test_a_false_payment_result_is_refused(person):
    order_id = order(person).json()["order_id"]
    other_id = order(person, "pack_5000").json()["order_id"]
    genuine = result(order_id)
    for false in (
        result(order_id, secret="guessed"),
        {**genuine, "signature": "0" * 64},
        {**genuine, "payment_id": "pay_2"},
        {**genuine, "order_id": other_id},  # A payment for one order never pays for a different item.
    ):
        answer = person.post("/billing/verify", json=false)
        assert answer.status_code == 400
        assert "not genuine" in answer.json()["message"]
    billing = person.get("/billing").json()
    assert (billing["plan"]["state"], billing["credits"]["total"]) == ("none", WELCOME_CREDITS)
    # The person can still finish the genuine payment.
    assert person.post("/billing/verify", json=genuine).json()["plan"]["state"] == "active"


def test_the_same_result_counts_one_time_also_at_the_same_moment(person):
    body = result(order(person, "pack_500").json()["order_id"])
    with ThreadPoolExecutor(6) as pool:
        answers = list(pool.map(lambda _: person.post("/billing/verify", json=body), range(6)))
    assert [answer.status_code for answer in answers] == [200] * 6
    billing = person.get("/billing").json()
    assert (billing["credits"]["extra"], len(billing["payments"])) == (WELCOME_CREDITS + 500, 1)
    with SessionLocal() as db:
        assert len(db.scalars(select(CreditEntry).where(CreditEntry.action == "buy_credits")).all()) == 1


def test_nobody_can_use_the_payment_of_another_person(person):
    body = result(order(person).json()["order_id"])
    other = client()
    signup(other, "other@example.com")
    assert other.post("/billing/verify", json=body).status_code == 404
    assert client().post("/billing/verify", json=body).status_code == 401


@pytest.mark.parametrize("report", ["verify", "check", "webhook"])
def test_a_payment_counts_for_the_old_account_after_the_person_joins_a_business(person, report):
    body = result(order(person).json()["order_id"])
    owner = business_owner()
    with SessionLocal() as db:
        user_id = db.scalar(select(User.id).where(User.email == "person@example.com"))
        business_id = db.scalar(select(Organization.id))
        db.add(Membership(user_id=user_id, organization_id=business_id, role="admin"))
        db.commit()
    assert person.get("/billing").json()["last_payment"] == "unknown"
    if report == "webhook":
        assert send(event(body["order_id"])).status_code == 204
    else:
        answer = person.post(f"/billing/{report}", json=body if report == "verify" else None)
        assert (answer.status_code, answer.json()["plan"]["name"]) == (200, "Enterprise")
    # The business gets nothing, and a page that still asks gets an answer.
    billing = person.post("/billing/verify", json=body).json()
    assert (billing["last_payment"], billing["plan"]["state"], billing["payments"]) == ("settled", "none", [])
    assert owner.get("/billing").json()["credits"]["total"] == WELCOME_CREDITS
    with SessionLocal() as db:
        wallet = db.scalar(select(Wallet).where(Wallet.user_id == user_id))
        assert (wallet.plan, wallet.plan_credits) == ("individual", 625)


def test_an_early_renewal_adds_days_and_credits_and_a_late_one_starts_again(person):
    pay(person)
    billing = pay(person, payment_id="pay_2").json()
    assert billing["credits"]["plan"] == 1250
    with SessionLocal() as db:
        wallet = db.scalars(select(Wallet)).one()
        assert timedelta(days=59, hours=23) < wallet.plan_ends_at - now() <= timedelta(days=60)
        wallet.plan_ends_at = now() - timedelta(days=1)
        db.commit()
    ended = person.get("/billing").json()
    assert (ended["plan"]["state"], ended["credits"]["total"]) == ("ended", WELCOME_CREDITS)
    assert pay(person, payment_id="pay_3").json()["credits"]["plan"] == 625


def order_months(who, months, item="individual", **change):
    body = {"item": item, "months": months, "amount": START[item].price * months, "credits": START[item].credits * months}
    return who.post("/billing/orders", json=body | change)


def test_one_payment_buys_several_months(person, razorpay_orders):
    pay(person)  # They come after the month that is paid already.
    answer = order_months(person, 3).json()
    assert (answer["name"], answer["amount"], razorpay_orders[-1]["amount"]) == ("Individual, 3 months", 1500, 1500)
    for _ in range(2):  # Also if the browser reports it two times.
        billing = person.post("/billing/verify", json=result(answer["order_id"], "pay_2")).json()
    assert billing["credits"]["plan"] == 4 * 625
    assert (billing["payments"][0]["amount"], billing["payments"][0]["invoice"]["months"]) == (1500, 3)
    assert billing["payments"][0]["invoice"]["credits"] == 3 * 625
    with SessionLocal() as db:
        ends_at = db.scalars(select(Wallet)).one().plan_ends_at
        assert timedelta(days=119, hours=23) < ends_at - now() <= timedelta(days=120)


def test_several_months_cost_the_rounded_price_of_one_month_each(person, razorpay_orders):
    person.put("/settings", json={"language": "en", "currency": "INR", "unit": "m"})
    price = person.get("/billing").json()["items"][0]["price"]
    assert order_months(person, 12, currency="INR", amount=price * 12).status_code == 201
    assert (razorpay_orders[-1]["amount"], razorpay_orders[-1]["currency"]) == (price * 12, "INR")


@pytest.mark.parametrize(
    "months, change, status",
    [
        (0, {}, 400), (13, {}, 400), (-1, {}, 400), (1.5, {"amount": 750, "credits": 900}, 400),
        (2, {"item": "pack_500", "amount": 1000, "credits": 1000}, 400),  # only a plan has months
        (3, {"amount": 500}, 409), (3, {"credits": 625}, 409), (1, {"amount": 1500, "credits": 1875}, 409),
    ],
)
def test_wrong_months(person, razorpay_orders, months, change, status):
    assert order_months(person, months, **change).status_code == status
    assert razorpay_orders == []


def test_an_expensive_plan_has_fewer_months_because_razorpay_has_a_limit(person):
    assert person.get("/billing").json()["max_months"] == 12
    with SessionLocal() as db:
        admin = db.scalars(select(User)).first()
        db.add(PriceChange(item="individual", credits=10, price=HIGHEST_PRICE // 2, changed_by=admin.id))
        db.commit()
    assert person.get("/billing").json()["max_months"] == 2
    three = order_months(person, 3, amount=HIGHEST_PRICE // 2 * 3, credits=30)
    assert (three.status_code, three.json()["message"]) == (400, "You can pay for 2 months at once.")


def test_the_owner_and_the_admin_pay_for_the_team_and_others_cannot_open_the_page():
    owner = business_owner()
    admin = member(owner, "admin", "team-admin@example.com")
    assert pay(admin, "enterprise").json()["plan"]["state"] == "active"
    billing = owner.get("/billing").json()
    assert (billing["plan"]["name"], billing["credits"]["plan"]) == ("Enterprise", 1000)
    for role in ("architect", "executive", "agent"):
        who = member(owner, role, f"{role}@example.com")
        assert who.get("/billing").status_code == 403
        assert order(who, "enterprise").status_code == 403


def test_who_has_no_wallet():
    assert client().get("/billing").status_code == 401
    assert business_owner(decision=None).get("/billing").status_code == 403
    assert admin_client().get("/billing").status_code == 403


@pytest.mark.parametrize(
    "body",
    [
        {"item": None},
        {"item": "enterprise"},  # Not the plan of a person.
        {"item": "pack_1"},
        {"currency": "inr"},
        {"currency": "BGN"},  # Razorpay has no rate for it.
        {"currency": "X" * 1000},
        {"currency": None},
        {"amount": None},
        {"amount": 10**12 + 1},
        {"price": 1},
        {"item": "x" * 21},
    ],
)
def test_wrong_orders(person, razorpay_orders, body):
    answer = person.post("/billing/orders", json={"item": "individual", "amount": 500, "credits": 625, **body})
    assert answer.status_code == 400
    assert set(answer.json()) == {"message"}
    assert razorpay_orders == []


@pytest.mark.parametrize(
    "change", [{"signature": "é" * 64}, {"signature": "0" * 65}, {"order_id": "1"}, {"payment_id": None}, {"x": 1}]
)
def test_wrong_results(person, change):
    answer = person.post("/billing/verify", json={**result("order_1"), **change})
    assert answer.status_code == 400
    assert answer.json()["message"].startswith("Check these fields")


@pytest.mark.parametrize("key_id, secret", [("", SECRET), ("rzp_test_sample", ""), ("rzp_live_sample", SECRET)])
def test_without_test_keys_nobody_can_pay(person, monkeypatch, razorpay_orders, key_id, secret):
    order_id = order(person).json()["order_id"]
    monkeypatch.setattr(settings, "razorpay_key_id", key_id)
    monkeypatch.setattr(settings, "razorpay_key_secret", SecretStr(secret))
    assert person.get("/billing").json()["ready"] is False
    assert order(person).status_code == 503
    assert len(razorpay_orders) == 1
    # An empty secret must not make every signature easy to guess.
    assert person.post("/billing/verify", json=result(order_id, secret=secret)).status_code == 400


def _answers(status: int, body: dict):
    return lambda url, **_: httpx.Response(status, json=body, request=httpx.Request("POST", url))


def _no_answer(url, **_):
    raise httpx.ConnectTimeout("slow")


@pytest.mark.parametrize(
    "post",
    [
        _answers(401, {"error": {"description": "Authentication failed"}}),
        _answers(200, {"error": "no order"}),
        _answers(200, {"id": "order_1", "amount": 1, "currency": "USD"}),
        _answers(200, {"id": "order_1", "amount": 500, "currency": "INR"}),
        _no_answer,
    ],
)
def test_a_problem_at_razorpay_is_a_clear_message_and_leaves_no_payment(person, monkeypatch, post):
    monkeypatch.setattr(httpx, "post", post)
    answer = order(person)
    assert answer.status_code == 502
    assert "You paid nothing" in answer.json()["message"]
    assert "Authentication" not in answer.text
    with SessionLocal() as db:
        assert db.scalars(select(Payment)).all() == []


@pytest.mark.parametrize("left, level", [(31, "ok"), (30, "low"), (8, "low"), (7, "very_low"), (0, "empty")])
def test_the_warning_before_the_credits_end(person, left, level):
    person.get("/billing")
    with SessionLocal() as db:
        db.scalars(select(Wallet)).one().extra_credits = left
        db.commit()
    assert person.get("/billing").json()["credits"]["level"] == level


def test_the_warning_counts_from_what_the_person_bought(person):
    pay(person)
    set_price("individual", credits=20_000)
    assert person.get("/billing").json()["credits"]["level"] == "ok"


# --- The money: a signature is not enough ---

def event(order_id: str | None, payment_id="pay_1", name="order.paid", **change) -> bytes:
    """What Razorpay sends to the webhook. The spaces and the "é" show that we check the exact bytes."""
    if order_id:
        PAYMENTS.setdefault(payment_id, (order_id, {}))
    payment = {
        "id": payment_id, "entity": "payment", "order_id": order_id, "status": "captured",
        "amount": 1, "currency": "USD", "email": "zoé@example.com", **change,
    }
    body = {"entity": "event", "event": name, "payload": {"payment": {"entity": payment}}}
    return jsonlib.dumps(body, indent=3, ensure_ascii=False).encode()


def signed(body: bytes, secret=WEBHOOK_SECRET) -> str:
    return hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def send(body: bytes, signature: str | None = None):
    """Razorpay calls us from its own computer, so with no cookie."""
    return client().post(
        "/billing/webhook", content=body, headers={"X-Razorpay-Signature": signature or signed(body)}
    )


def assert_nothing_changed(who):
    billing = who.get("/billing").json()
    assert (billing["plan"]["state"], billing["credits"]["total"]) == ("none", WELCOME_CREDITS)
    assert billing["payments"] == []
    with SessionLocal() as db:
        assert {payment.status for payment in db.scalars(select(Payment))} <= {"created"}
        assert db.scalars(select(CreditEntry).where(CreditEntry.action != "welcome")).all() == []


@pytest.mark.parametrize(
    "change, browser, webhook",
    [
        ({"status": "created"}, 409, 409),
        ({"status": "authorized"}, 409, 409),
        # A second try cannot help here, so Razorpay gets no error and does not turn the webhook off.
        ({"status": "failed"}, 402, 204),
        ({"status": "refunded"}, 402, 204),
        ({"amount": 499}, 402, 204),
        ({"currency": "INR"}, 402, 204),
        ({"order_id": "order_9"}, 402, 204),
        ({"order_id": None}, 402, 204),
    ],
)
def test_a_signed_payment_without_the_money_changes_nothing(person, change, browser, webhook):
    order_id = order(person).json()["order_id"]
    PAYMENTS["pay_1"] = (order_id, change)
    assert person.post("/billing/verify", json=result(order_id)).status_code == browser
    assert send(event(order_id)).status_code == webhook
    assert_nothing_changed(person)
    # Razorpay can still get the money later, for example from a slow bank.
    PAYMENTS["pay_1"] = (order_id, {})
    assert send(event(order_id)).status_code == 204
    assert person.get("/billing").json()["plan"]["state"] == "active"


def _get_answers(status: int, body):
    return lambda url, **_: httpx.Response(status, json=body, request=httpx.Request("GET", url))


@pytest.mark.parametrize("get", [_get_answers(500, {}), _get_answers(200, {"id": "pay_1"}), _no_answer])
def test_no_answer_about_a_payment_never_says_that_the_person_paid_nothing(person, monkeypatch, get):
    order_id = order(person).json()["order_id"]
    with monkeypatch.context() as patch:
        patch.setattr(httpx, "get", get)
        answer = person.post("/billing/verify", json=result(order_id))
        assert answer.status_code == 502
        assert "Do not pay again" in answer.json()["message"]
        assert send(event(order_id)).status_code == 502  # So Razorpay sends it again.
    assert_nothing_changed(person)
    assert send(event(order_id)).status_code == 204
    assert person.get("/billing").json()["plan"]["state"] == "active"


def test_the_wallet_is_free_while_razorpay_answers(person, monkeypatch):
    order_id, real_get = order(person).json()["order_id"], httpx.get

    def get(url, **options):
        with SessionLocal() as db:  # Fails if the payment keeps the lock: then a team could not use credits.
            db.scalars(select(Wallet).with_for_update(nowait=True)).one()
        return real_get(url, **options)

    monkeypatch.setattr(httpx, "get", get)
    assert person.post("/billing/verify", json=result(order_id)).status_code == 200


def test_a_slow_order_at_razorpay_holds_no_database_connection(person, monkeypatch):
    held, post = [], httpx.post

    def slow(*args, **kwargs):
        held.append(engine.pool.checkedout())
        return post(*args, **kwargs)

    monkeypatch.setattr(httpx, "post", slow)
    assert order(person).status_code == 201
    assert held == [0]


def test_the_page_never_mixes_the_time_before_and_after_a_payment(person, monkeypatch):
    """The webhook comes while the page loads: it must wait, so the page shows all or nothing of it."""
    body = event(order(person).json()["order_id"])
    build, reports = billing_router._out, []

    with ThreadPoolExecutor(1) as pool:

        def out(*parts):
            reports.append(pool.submit(send, body))
            wait(reports, timeout=0.5)
            return build(*parts)

        monkeypatch.setattr(billing_router, "_out", out)
        page = person.get("/billing").json()
        assert reports[0].result().status_code == 204
    assert (page["plan"]["state"], page["payments"]) == ("none", [])
    monkeypatch.undo()
    assert person.get("/billing").json()["plan"]["state"] == "active"


# --- The check: the page asks about an order that nobody reported ---

def test_a_payment_that_the_page_lost_counts_after_the_check(person):
    assert person.get("/billing").json()["last_payment"] == "settled"
    order_id = order(person).json()["order_id"]
    PAYMENTS["pay_1"] = (order_id, {})  # Razorpay has the money, and nobody told us.
    assert person.get("/billing").json()["last_payment"] == "unknown"
    assert_nothing_changed(person)
    billing = person.post("/billing/check").json()
    assert (billing["last_payment"], billing["plan"]["state"], billing["credits"]["plan"]) == ("settled", "active", 625)
    # Every later report of the same payment counts nothing.
    assert person.post("/billing/check").json() == billing
    assert person.post("/billing/verify", json=result(order_id)).json() == billing
    assert send(event(order_id)).status_code == 204
    assert person.get("/billing").json() == billing


def test_the_check_and_the_other_reports_at_the_same_moment_count_one_time(person):
    order_id = order(person, "pack_500").json()["order_id"]
    browser, paid = result(order_id), event(order_id)
    reports = [
        lambda: person.post("/billing/check"),
        lambda: person.post("/billing/verify", json=browser),
        lambda: send(paid),
    ] * 4
    with ThreadPoolExecutor(12) as pool:
        answers = list(pool.map(lambda report: report(), reports))
    assert [answer.status_code for answer in answers] == [200, 200, 204] * 4
    billing = person.get("/billing").json()
    assert (billing["credits"]["extra"], len(billing["payments"])) == (WELCOME_CREDITS + 500, 1)


@pytest.mark.parametrize(
    "change, age, state",
    [
        ({"status": "authorized"}, 0, "waiting"),
        ({"status": "authorized"}, 3600, "waiting"),
        ({"status": "created"}, 60, "waiting"),
        ({"status": "created"}, 3600, "settled"),  # The person closed the window of the bank long ago.
        ({"status": "failed"}, 0, "settled"),
        ({"status": "refunded"}, 0, "settled"),
        ({"amount": 499}, 0, "settled"),
        ({"currency": "INR"}, 0, "settled"),
    ],
)
def test_the_check_of_a_payment_without_the_money_changes_nothing(person, change, age, state):
    PAYMENTS["pay_1"] = (order(person).json()["order_id"], {"created_at": int(now().timestamp()) - age, **change})
    assert person.post("/billing/check").json()["last_payment"] == state
    assert_nothing_changed(person)


def test_the_check_finds_the_good_payment_after_a_failed_one(person):
    order_id = order(person).json()["order_id"]
    PAYMENTS["pay_1"], PAYMENTS["pay_2"] = (order_id, {"status": "failed"}), (order_id, {})
    order(person, "pack_500")  # A newer order that nobody paid.
    billing = person.post("/billing/check").json()
    assert (billing["last_payment"], billing["plan"]["state"]) == ("settled", "active")
    assert billing["payments"][0]["invoice"]["reference"] == "pay_2"


def test_the_check_belongs_to_the_payer_and_keeps_the_currency_of_the_page(person):
    PAYMENTS["pay_1"] = (order(person).json()["order_id"], {})
    other = client()
    signup(other, "other@example.com")
    assert other.get("/billing").json()["last_payment"] == "settled"
    assert other.post("/billing/check").json()["payments"] == []
    assert_nothing_changed(person)
    assert client().post("/billing/check").status_code == 401
    assert admin_client().post("/billing/check").status_code == 403
    choose_currency(person, "INR")
    assert person.post("/billing/check").json()["currency"]["code"] == "INR"
    assert len(person.get("/billing").json()["payments"]) == 1


def test_the_check_leaves_old_orders_and_orders_of_other_keys(person, monkeypatch, razorpay_orders):
    order_id = order(person).json()["order_id"]
    with monkeypatch.context() as patch:
        patch.setattr(httpx, "get", _get_answers(400, {"error": {}}))  # Another key made this order.
        assert person.post("/billing/check").json()["last_payment"] == "settled"
    PAYMENTS["pay_1"] = (order_id, {})
    with SessionLocal() as db:
        db.scalars(select(Payment)).one().created_at = now() - timedelta(hours=25)
        db.commit()
    assert person.get("/billing").json()["last_payment"] == "settled"
    assert_nothing_changed(person)
    assert send(event(order_id)).status_code == 204  # The webhook still counts, whatever the age.
    assert person.get("/billing").json()["plan"]["state"] == "active"


@pytest.mark.parametrize("get", [_get_answers(500, {}), _get_answers(200, {"id": "pay_1"}), _no_answer])
def test_no_answer_to_the_check_never_says_that_the_person_paid_nothing(person, monkeypatch, get):
    PAYMENTS["pay_1"] = (order(person).json()["order_id"], {})
    with monkeypatch.context() as patch:
        patch.setattr(httpx, "get", get)
        answer = person.post("/billing/check")
        assert answer.status_code == 502
        assert "Do not pay again" in answer.json()["message"]
    assert person.get("/billing").json()["last_payment"] == "unknown"
    assert person.post("/billing/check").json()["plan"]["state"] == "active"


def test_the_check_holds_no_lock_and_no_connection_while_razorpay_answers(person, monkeypatch):
    order(person)
    held, real_get = [], httpx.get

    def get(url, **options):
        held.append(engine.pool.checkedout())
        return real_get(url, **options)

    monkeypatch.setattr(httpx, "get", get)
    assert person.post("/billing/check").status_code == 200
    assert held == [0]


# --- The webhook: Razorpay reports a payment by itself ---

@pytest.mark.parametrize("name", ["order.paid", "payment.captured"])
def test_the_plan_starts_also_when_the_browser_closed_too_early(person, name):
    order_id = order(person).json()["order_id"]
    answer = send(event(order_id, name=name))
    assert (answer.status_code, answer.content) == (204, b"")
    billing = person.get("/billing").json()
    assert billing["plan"]["state"] == "active"
    assert billing["credits"]["plan"] == 625
    assert [(p["name"], p["amount"]) for p in billing["payments"]] == [("Individual", 500)]
    # The browser comes back late, and Razorpay repeats itself. Nothing counts again.
    assert person.post("/billing/verify", json=result(order_id)).json() == billing
    assert send(event(order_id, name=name)).status_code == 204
    assert person.get("/billing").json() == billing


@pytest.mark.parametrize("item, action", [("individual", "buy_plan"), ("pack_500", "buy_credits")])
def test_the_browser_and_the_webhook_at_the_same_moment_count_one_time(person, item, action):
    order_id = order(person, item).json()["order_id"]
    browser, paid, captured = result(order_id), event(order_id), event(order_id, name="payment.captured")
    reports = [
        lambda: person.post("/billing/verify", json=browser),
        lambda: send(paid),
        lambda: send(captured),
    ] * 4
    with ThreadPoolExecutor(12) as pool:
        answers = list(pool.map(lambda report: report(), reports))
    assert [answer.status_code for answer in answers] == [200, 204, 204] * 4
    billing = person.get("/billing").json()
    assert billing["credits"]["total"] == WELCOME_CREDITS + START[item].credits
    assert len(billing["payments"]) == 1
    with SessionLocal() as db:
        assert len(db.scalars(select(CreditEntry).where(CreditEntry.action == action)).all()) == 1
        ends_at = db.scalars(select(Wallet)).one().plan_ends_at
        assert ends_at is None or ends_at - now() <= timedelta(days=30)


def test_two_orders_at_the_same_moment_both_count(person):
    orders = [order(person, "pack_500").json()["order_id"] for _ in range(5)]
    bodies = [event(order_id, f"pay_{order_id[6:]}") for order_id in orders]
    with ThreadPoolExecutor(10) as pool:
        assert {answer.status_code for answer in pool.map(send, bodies * 2)} == {204}
    billing = person.get("/billing").json()
    assert (billing["credits"]["extra"], len(billing["payments"])) == (WELCOME_CREDITS + 5 * 500, 5)


def test_a_crash_in_the_middle_changes_nothing_and_the_next_report_works(person, monkeypatch):
    order_id, give = order(person).json()["order_id"], billing_router._give

    def give_then_crash(db, wallet, payment):
        give(db, wallet, payment)
        db.flush()  # Now the database has every new value, but no commit.
        raise RuntimeError("The server stops here")

    with monkeypatch.context() as patch:
        patch.setattr(billing_router, "_give", give_then_crash)
        assert send(event(order_id)).status_code == 500  # So Razorpay sends it again.
        assert person.post("/billing/verify", json=result(order_id)).status_code == 500
    assert_nothing_changed(person)
    assert send(event(order_id)).status_code == 204
    billing = person.get("/billing").json()
    assert (billing["plan"]["state"], billing["credits"]["plan"]) == ("active", 625)


def test_a_false_event_is_refused(person):
    body = event(order(person).json()["order_id"])
    for signature in (
        signed(body, "guessed"),
        signed(body, SECRET),  # The key secret is another secret.
        signed(body + b" "),  # Somebody changed the event.
        "0" * 64,
        "0" * 65,
        "é".encode("latin-1") * 64,
        "",
    ):
        answer = client().post("/billing/webhook", content=body, headers={"X-Razorpay-Signature": signature})
        assert answer.status_code == 400
        assert set(answer.json()) == {"message"}
    assert client().post("/billing/webhook", content=body).status_code == 400
    assert_nothing_changed(person)


@pytest.mark.parametrize(
    "name, value",
    [
        ("razorpay_webhook_secret", None),
        ("razorpay_webhook_secret", SecretStr("")),
        ("razorpay_key_id", "rzp_live_1"),
    ],
)
def test_without_the_webhook_secret_or_with_a_live_key_no_event_counts(person, monkeypatch, name, value):
    body = event(order(person).json()["order_id"])
    monkeypatch.setattr(settings, name, value)
    # Without a secret, everybody could make this signature.
    for signature in (signed(body), signed(body, "")):
        assert send(body, signature).status_code == 503
    assert_nothing_changed(person)


def test_a_genuine_event_that_is_not_for_us_changes_nothing(person):
    order_id = order(person).json()["order_id"]
    for body in (
        event(order_id, name="payment.failed"),
        event(order_id, name="payment.authorized"),
        event(order_id, name="refund.processed"),
        event("order_404"),  # From another server with the same keys.
        event(None),  # Paid without an order.
        b'{"event": "settlement.processed", "payload": {}}',
    ):
        assert send(body).status_code == 204
    assert_nothing_changed(person)


@pytest.mark.parametrize(
    "body",
    [b"", b"{not json", b"[]", b'{"event": 1}', b'{"event": "order.paid"}', b'{"event": "order.paid", "payload": 1}'],
)
def test_a_genuine_event_that_we_cannot_read_is_an_error(body):
    answer = send(body)
    assert (answer.status_code, set(answer.json())) == (400, {"message"})


def test_a_team_gets_its_plan_also_when_the_person_who_paid_is_gone():
    owner = business_owner()
    admin = member(owner, "admin", "team-admin@example.com")
    order_id = order(admin, "enterprise").json()["order_id"]
    assert admin.post("/auth/logout").status_code == 204
    assert send(event(order_id)).status_code == 204
    billing = owner.get("/billing").json()
    assert (billing["plan"]["name"], billing["plan"]["state"]) == ("Enterprise", "active")
    assert billing["credits"]["plan"] == 1000


# --- The currency of the payer ---

RUPEES = {"code": "INR", "decimals": 2}


def choose_currency(who, code):
    if code not in (None, *CURRENCIES):  # Settings does not have it. A business can get it from its phone number.
        with SessionLocal() as db:
            db.get_one(User, who.get("/auth/me").json()["id"]).currency = code
            db.commit()
        return
    assert who.put("/settings", json={"language": "en", "currency": code, "unit": "m"}).status_code == 200


def see(who, currency="INR") -> dict:
    """The page of a person who selected this currency. None: the automatic one."""
    choose_currency(who, currency)
    return who.get("/billing").json()


def order_as_shown(who, page: dict, number=0, **change):
    """What the browser sends when the person clicks on the price that the page shows."""
    item = page["items"][number]
    body = {"item": item["id"], "currency": page["currency"]["code"], "amount": item["price"]}
    return who.post("/billing/orders", json={**body, "credits": item["credits"], **change})


def test_a_person_with_rupees_sees_and_pays_rupees(person, razorpay_orders):
    page = see(person)
    assert (page["currency"], [item["price"] for item in page["items"]]) == (RUPEES, [45000, 45000, 165000, 415000])
    made = order_as_shown(person, page).json()
    assert (made["amount"], made["currency"]) == (45000, "INR")
    assert (razorpay_orders[0]["amount"], razorpay_orders[0]["currency"]) == (45000, "INR")

    paid = person.post("/billing/verify", json=result(made["order_id"])).json()
    assert paid == see(person)  # Also after the payment, the page stays in rupees.
    assert (paid["plan"]["state"], paid["credits"]["plan"]) == ("active", 625)
    # An old payment keeps its currency when the person sees other prices.
    in_dollars = see(person, "USD")
    assert in_dollars["currency"] == DOLLARS
    assert [(p["amount"], p["currency"]) for p in in_dollars["payments"]] == [(45000, RUPEES)]


def test_a_person_who_works_alone_starts_with_dollars(person):
    # An old page still sends the time zone. It does not count any more.
    page = person.get("/billing", params={"time_zone": "Asia/Kolkata"}).json()
    assert (page["currency"], page["items"][0]["price"]) == (DOLLARS, 500)
    assert see(person)["currency"] == RUPEES
    assert see(person, None)["currency"] == DOLLARS


@pytest.mark.parametrize(
    "phone, code, decimals, price",
    [
        ("+919999999999", "INR", 2, 490000),
        ("+4915123456789", "EUR", 2, 5800),
        ("+385912345678", "EUR", 2, 5800),
        ("+819012345678", "JPY", 0, 9050),
        ("+96550012345", "KWD", 3, 20000),  # 20 dinars: this currency has three decimals.
        ("+12125550123", "USD", 2, 5900),
        ("+14165550123", "CAD", 2, 8200),  # +1 is also Canada.
        ("+5491123456789", "USD", 2, 5900),  # Razorpay does not have the peso of Argentina.
        ("99999 99999", "INR", 2, 490000),  # from before we saved the country code: the country counts
    ],
)
def test_a_business_starts_with_the_currency_of_its_phone_number(razorpay_orders, phone, code, decimals, price):
    owner = business_owner()  # in India
    with SessionLocal() as db:
        db.scalars(select(Organization)).one().phone = phone
        db.commit()
    page = owner.get("/billing").json()
    assert (page["currency"], page["items"][0]["price"]) == ({"code": code, "decimals": decimals}, price)
    assert order_as_shown(owner, page).json()["currency"] == code


def test_the_choice_of_the_person_comes_first(razorpay_orders):
    owner = business_owner()  # with an Indian phone number
    page = see(owner, "USD")
    assert (page["currency"], page["items"][0]["price"]) == (DOLLARS, 5900)
    assert order_as_shown(owner, page).json()["currency"] == "USD"
    page = see(owner, "EUR")
    assert (page["currency"]["code"], page["items"][0]["price"]) == ("EUR", 5800)
    paid = owner.post("/billing/verify", json=result(order_as_shown(owner, page).json()["order_id"])).json()
    page = see(owner, None)
    assert page["currency"] == RUPEES
    assert page["payments"] == paid["payments"]  # An old payment keeps its currency.
    assert page["payments"][0]["currency"]["code"] == "EUR"


def test_each_admin_of_a_business_has_their_own_currency():
    owner = business_owner()  # with an Indian phone number
    admin = member(owner, "admin", "team-admin@example.com")
    assert see(admin, "EUR")["currency"]["code"] == "EUR"
    assert owner.get("/billing").json()["currency"] == RUPEES


def test_the_page_lists_only_the_actions_that_use_credits(person):
    rates = person.get("/billing").json()["rates"]
    assert [rate["action"] for rate in rates] == ["read_plan", "create_3d"]
    rates = business_owner().get("/billing").json()["rates"]
    assert [rate["action"] for rate in rates] == ["read_plan", "create_3d", "booking_record"]
    in_use = [rate["action"] for rate in admin_client().get("/admin/rates").json()["rates"] if rate["in_use"]]
    assert in_use == ["read_plan", "create_3d", "booking_record"]


def test_razorpay_has_every_currency_of_the_settings():
    assert set(CURRENCIES) <= currencies.CODES


def test_a_chosen_currency_without_a_rate_shows_dollars(person, monkeypatch):
    choose_currency(person, "EUR")
    monkeypatch.setattr(httpx, "get", _no_answer)
    assert see(person)["currency"] == DOLLARS


def test_a_new_rate_shows_before_the_person_pays(person, monkeypatch, razorpay_orders):
    page = see(person)
    monkeypatch.setitem(RATES, "INR", 9100)
    assert order_as_shown(person, page).status_code == 201  # The saved rate still counts.
    save_rate_again(hours=2)
    assert order_as_shown(person, page).status_code == 409
    # Nobody chooses their own price, or mixes the number of one currency with another one.
    for change in ({"amount": 100}, {"currency": "JPY"}, {"currency": "USD"}):
        assert order_as_shown(person, see(person), **change).status_code == 409
    assert len(razorpay_orders) == 1
    assert order_as_shown(person, see(person)).json()["amount"] == 50000


def save_rate_again(hours: float) -> None:
    """As if we saved the rates so many hours ago."""
    with SessionLocal() as db:
        for row in db.scalars(select(ServiceAnswer)):
            row.saved_at = now() - timedelta(hours=hours)
        db.commit()


@pytest.mark.parametrize(
    "get",
    [
        _get_answers(400, {"error": {"code": "BAD_REQUEST_ERROR"}}),
        _get_answers(200, {"converted_amount": 1}),
        _get_answers(200, {"amount": HIGHEST, "base_currency": "USD", "conversion_currency": "EUR", "converted_amount": 1}),
        _get_answers(200, {"amount": HIGHEST, "base_currency": "USD", "conversion_currency": "INR", "converted_amount": 0}),
        _no_answer,
    ],
)
def test_without_a_rate_the_page_shows_dollars_and_works(person, monkeypatch, razorpay_orders, get):
    page, real_get = see(person), httpx.get
    monkeypatch.setattr(httpx, "get", get)
    save_rate_again(hours=23)
    assert see(person) == page  # The last rate is good for one day.
    save_rate_again(hours=25)
    dollars = see(person)
    assert (dollars["currency"], dollars["items"][0]["price"]) == (DOLLARS, 500)
    assert order_as_shown(person, page).status_code == 409  # So the page loads again, in dollars.
    made = order_as_shown(person, dollars).json()
    assert (made["amount"], made["currency"], len(razorpay_orders)) == (500, "USD", 1)
    monkeypatch.setattr(httpx, "get", real_get)
    assert see(person)["currency"] == RUPEES


def test_we_ask_for_a_rate_one_time_and_only_if_it_is_needed(person, monkeypatch):
    asked, real_get = [], httpx.get

    def get(url, **options):
        asked.append((options["params"]["conversion_currency"], engine.pool.checkedout()))
        return real_get(url, **options)

    monkeypatch.setattr(httpx, "get", get)
    see(person, "USD")
    page = see(person)
    see(person)
    order_as_shown(person, page)
    assert asked == [("INR", 0)]  # 0: a slow Razorpay holds no database connection.


def test_a_saved_rate_counts_only_for_its_key_and_its_amount(monkeypatch):
    def price() -> int:
        return currencies.currency_now("INR").price(500)

    assert price() == 45000
    monkeypatch.setitem(RATES, "INR", 9100)
    assert price() == 45000  # the saved rate
    monkeypatch.setattr(currencies, "HIGHEST", 2 * HIGHEST)
    assert price() == 50000
    monkeypatch.setitem(RATES, "INR", 8000)
    monkeypatch.setattr(settings, "razorpay_key_id", "rzp_test_other")
    assert price() == 40000


def test_a_webhook_counts_only_the_amount_in_the_same_currency(person):
    order_id = order_as_shown(person, see(person)).json()["order_id"]
    PAYMENTS["pay_1"] = (order_id, {"currency": "IDR"})
    assert send(event(order_id)).status_code == 204
    assert_nothing_changed(person)
    PAYMENTS["pay_1"] = (order_id, {})
    assert send(event(order_id)).status_code == 204
    assert person.get("/billing").json()["plan"]["state"] == "active"


def test_the_highest_price_fits_in_a_currency_with_large_numbers(person):
    set_price("individual", price=HIGHEST_PRICE)
    page = see(person, "IDR")
    assert page["items"][0]["price"] == 8319375000
    paid = person.post("/billing/verify", json=result(order_as_shown(person, page).json()["order_id"])).json()
    assert [(p["amount"], p["currency"]["code"]) for p in paid["payments"]] == [(8319375000, "IDR")]


def test_the_admin_always_works_in_dollars():
    admin = admin_client()
    assert admin.get("/admin/prices").json()["items"][0]["price"] == 500


def test_the_table_of_currencies_has_no_typing_mistake():
    assert len(currencies.CODES) == 123
    assert set(currencies._ALSO) | set(currencies._DECIMALS) <= currencies.CODES
    countries = [country for names in currencies._ALSO.values() for country in names.split()]
    assert len(countries) == len(set(countries))
    assert not {code[:2] for code in currencies.CODES} & set(countries)


# --- Invoices ---


def test_every_payment_has_an_invoice_with_what_the_person_bought(person):
    pay(person, "individual", "pay_1")
    pack, plan = pay(person, "pack_2000", "pay_2").json()["payments"]
    paid_by = {"paid_by": "Asha", "email": "person@example.com"}
    assert plan["invoice"] == {
        "number": f"TN-{plan['id'][:13].upper()}", "kind": "plan", "credits": 625, "months": 1,
        "reference": "pay_1", **paid_by,
    }
    assert pack["invoice"] == {
        "number": f"TN-{pack['id'][:13].upper()}", "kind": "pack", "credits": 2000, "months": 1,
        "reference": "pay_2", **paid_by,
    }
    assert plan["invoice"]["number"] != pack["invoice"]["number"]


def test_an_invoice_stays_the_same_after_a_price_change(person):
    before = pay(person).json()["payments"]
    set_price("individual")
    assert person.get("/billing").json()["payments"] == before


def test_the_invoice_of_a_business_names_the_person_who_paid_and_only_the_business_sees_it(person):
    owner = business_owner()
    admin = member(owner, "admin", "admin2@example.com")
    pay(admin, "enterprise")
    invoice = owner.get("/billing").json()["payments"][0]["invoice"]
    assert (invoice["email"], invoice["credits"]) == ("admin2@example.com", 1000)
    assert person.get("/billing").json()["payments"] == []


# --- The Room Tour 3D admin changes a price ---

NEW = {"credits": 700, "price": 600}


def set_price(item: str, who=None, old=None, **change):
    """`old` is what the admin saw. If the test does not say it, the first price."""
    first = START.get(item, START["individual"])
    old = old or {"credits": first.credits, "price": first.price}
    return (who or admin_client()).put(f"/admin/prices/{item}", json={**NEW, "old": old, **change})


def test_a_new_price_counts_from_the_next_order(person, razorpay_orders):
    admin = admin_client()
    early = result(order(person).json()["order_id"], "pay_early")
    prices = set_price("individual")
    assert prices.status_code == 200
    assert prices.json() == admin.get("/admin/prices").json()

    plan = person.get("/billing").json()["items"][0]
    assert (plan["credits"], plan["price"]) == (700, 600)
    # A page that still shows the old price cannot pay. The person sees the new one first.
    assert order(person).status_code == 409
    assert len(razorpay_orders) == 1
    # Nobody chooses their own price either.
    mine = {"item": "individual", "amount": 100, "credits": 700}
    assert person.post("/billing/orders", json=mine).status_code == 409
    new_order = person.post("/billing/orders", json={**mine, "amount": 600})
    assert (new_order.status_code, new_order.json()["amount"]) == (201, 600)

    # The order from before the change keeps its price and its credits.
    billing = person.post("/billing/verify", json=early).json()
    assert billing["credits"]["plan"] == 625
    assert billing["payments"][0]["amount"] == 500


def test_a_pack_gets_its_name_from_its_credits_and_an_old_payment_keeps_the_old_name(person):
    pay(person, "pack_500")
    set_price("pack_500", credits=1500)
    billing = person.get("/billing").json()
    assert next(item["name"] for item in billing["items"] if item["id"] == "pack_500") == "1,500 credits"
    assert billing["payments"][0]["name"] == "500 credits"


def test_the_admin_sees_one_name_for_a_pack_whatever_its_credits(person):
    set_price("pack_500", credits=1)
    set_price("pack_500", old={"credits": 1, "price": 600}, credits=900)
    admin = admin_client()
    assert [c["name"] for c in admin.get("/admin/price-changes").json()] == ["Small pack"] * 2
    names = [item["name"] for item in admin.get("/admin/prices").json()["items"]]
    assert names == ["Individual", "Enterprise", "Small pack", "Medium pack", "Large pack"]


def test_a_pack_of_one_credit_has_the_right_name(person):
    set_price("pack_500", credits=1)
    assert "1 credit" in [item["name"] for item in person.get("/billing").json()["items"]]


def test_a_price_from_before_the_limit_can_go_down(person):
    with SessionLocal() as db:
        admin_id = db.scalar(select(User.id).where(User.email == settings.admin_email))
        db.add(PriceChange(item="individual", credits=625, price=HIGHEST, changed_by=admin_id))
        db.commit()
    old = {"credits": 625, "price": HIGHEST}
    assert set_price("individual", old=old, price=HIGHEST_PRICE + 1).status_code == 400
    assert set_price("individual", old=old, price=HIGHEST_PRICE).status_code == 200


def test_the_history_shows_the_old_and_the_new_values():
    set_price("individual")
    set_price("individual")  # Nothing new, so no new line.
    set_price("individual", old=NEW, price=700)
    changes = admin_client().get("/admin/price-changes").json()
    assert [(c["old"]["price"], c["new"]["price"]) for c in changes] == [(600, 700), (500, 600)]
    assert {(c["name"], c["changed_by"]) for c in changes} == {("Individual", "Room Tour 3D admin")}


def test_the_history_has_pages_and_keeps_every_change():
    first = {"credits": 625, "price": 500}
    for number in range(23):
        new = {"credits": 700, "price": 600 + number}
        assert set_price("individual", old=first, **new).status_code == 200
        first = new
    admin = admin_client()
    pages = [admin.get("/admin/price-changes", params={"page": page, "size": 10}) for page in (1, 2, 3, 4)]
    assert [len(page.json()) for page in pages] == [10, 10, 3, 0]
    assert {page.headers["x-total-count"] for page in pages} == {"23"}
    shown = [change["new"]["price"] for page in pages for change in page.json()]
    assert shown == list(range(622, 599, -1))
    # The oldest change still knows the first price, whatever page it is on.
    assert pages[2].json()[-1]["old"] == {"credits": 625, "price": 500}
    for wrong in ({"page": 0}, {"page": "x"}, {"page": 1, "size": 101}):
        assert admin.get("/admin/price-changes", params=wrong).status_code == 400


def test_an_admin_never_overwrites_a_price_that_they_did_not_see():
    assert set_price("individual").status_code == 200
    late = set_price("individual", price=800)  # This page still shows the first price.
    assert late.status_code == 409
    assert "Another admin" in late.json()["message"]
    assert set_price("pack_500", credits=900).status_code == 200  # A different item is not a conflict.
    assert set_price("individual", old=NEW, price=800).status_code == 200


def test_only_one_of_two_admins_at_the_same_moment_changes_a_price():
    admins = [admin_client() for _ in range(6)]
    with ThreadPoolExecutor(6) as pool:
        answers = list(pool.map(lambda n: set_price("individual", admins[n], price=600 + n), range(6)))
    assert sorted(answer.status_code for answer in answers) == [200, 409, 409, 409, 409, 409]
    assert len(admin_client().get("/admin/price-changes").json()) == 1


def test_only_the_twinnest_admin_changes_a_price(person):
    for who, status in ((client(), 401), (person, 403), (business_owner(), 403)):
        assert who.get("/admin/prices").status_code == status
        assert who.get("/admin/price-changes").status_code == status
        assert set_price("individual", who).status_code == status
    with SessionLocal() as db:
        assert db.scalars(select(PriceChange)).all() == []


@pytest.mark.parametrize(
    "item, change, status",
    [
        ("enterprise", {"price": 5399}, 400),
        ("enterprise", {"price": 5400}, 200),
        ("individual", {"price": 99}, 400),
        ("individual", {"price": 0}, 400),
        ("individual", {"credits": 0}, 400),
        ("individual", {"credits": 1.5}, 400),
        ("individual", {"price": 10**12}, 400),
        ("individual", {"price": HIGHEST_PRICE + 1}, 400),
        ("individual", {"inr": 5}, 400),
        ("individual", {"old": {"credits": 625}}, 400),
        ("individual", {"old": {"price": 500}}, 400),
        ("pack_1", {}, 404),
    ],
)
def test_the_limits_of_a_price(item, change, status):
    admin = admin_client()
    answer = set_price(item, admin, **change)
    assert answer.status_code == status
    if status != 200:
        assert set(answer.json()) == {"message"}
        assert admin.get("/admin/price-changes").json() == []


@pytest.mark.parametrize(
    "dollar, step",  # both in whole units of the currency
    [
        (0.33, 1), (0.98, 1), (1, 1), (3.67, 1), (4.99, 1), (5, 5), (7.1, 5), (9.99, 5), (10, 10), (33, 10),
        (49.99, 10), (50, 50), (82.29, 50), (153, 50), (16639, 50),
    ],
)
@pytest.mark.parametrize("code, unit", [("INR", 100), ("JPY", 1), ("KWD", 1000)])  # 2, 0 and 3 decimals
def test_a_price_goes_up_to_a_round_number_that_fits_its_currency(code, unit, dollar, step):
    highest = round(dollar * unit * HIGHEST / 100)
    currency = currencies.Currency(code, highest)
    prices = [currency.price(cents) for cents in (1, 499, 500, 501, 2000, 5000, 5900, HIGHEST)]
    assert prices == sorted(prices)
    for cents, price in zip((1, 499, 500, 501, 2000, 5000, 5900, HIGHEST), prices):
        assert price % (step * unit) == 0
        # Never under the price of the admin, and never a full step over it. No floats: this is money.
        assert cents * highest <= price * HIGHEST < cents * highest + step * unit * HIGHEST


def test_a_price_that_is_round_already_stays():
    rupees = currencies.Currency("INR", 90 * HIGHEST)  # $1 is 90 rupees
    assert [rupees.price(cents) for cents in (500, 501, 5000)] == [450_00, 500_00, 4500_00]
    assert [currencies.DOLLARS.price(cents) for cents in (450, 500, 501, 5900)] == [500, 500, 600, 5900]


@pytest.mark.parametrize(
    "currency, prices",  # the plan, then the three packs
    [
        ("USD", [5, 5, 20, 50]),
        ("EUR", [5, 5, 20, 50]),
        ("KWD", [2, 2, 7, 17]),
        ("INR", [450, 450, 1650, 4150]),
        ("JPY", [800, 800, 3100, 7700]),
    ],
)
def test_the_page_and_razorpay_have_the_same_price_and_a_bigger_pack_costs_more(
    person, razorpay_orders, currency, prices
):
    page = see(person, currency)
    unit = 10 ** page["currency"]["decimals"]
    assert [item["price"] for item in page["items"]] == [price * unit for price in prices]
    for number, item in enumerate(page["items"]):
        made = order_as_shown(person, page, number)
        assert made.status_code == 201
        assert made.json()["amount"] == item["price"] == razorpay_orders[-1]["amount"]


def test_a_page_with_the_prices_from_before_must_load_again(person, razorpay_orders):
    """Every price was a multiple of 50 before, also in dollars and euros."""
    for currency in ("USD", "EUR"):
        assert order_as_shown(person, see(person, currency), amount=5000).status_code == 409
    assert razorpay_orders == []


def test_an_unrounded_price_from_a_stale_page_is_refused(person, razorpay_orders):
    page = see(person)
    for amount in (41147, 44999, 45001):
        assert order_as_shown(person, page, amount=amount).status_code == 409
    assert razorpay_orders == []
    assert order_as_shown(person, page).json()["amount"] == 45000


def test_a_rate_change_inside_the_same_rounding_step_keeps_the_displayed_price(person, monkeypatch):
    page = see(person)
    monkeypatch.setitem(RATES, "INR", 8500)  # 425 rupees still rounds to 450.
    save_rate_again(hours=2)
    assert order_as_shown(person, page).json()["amount"] == 45000


def test_an_order_from_before_a_new_rounding_still_counts_at_its_own_amount(person, monkeypatch):
    with monkeypatch.context() as patch:
        patch.setattr(currencies.Currency, "price", lambda self, cents: 5000)
        made = person.post("/billing/orders", json={"item": "individual", "amount": 5000, "credits": 625})
    assert made.status_code == 201
    order_id = made.json()["order_id"]
    assert send(event(order_id)).status_code == 204
    paid = person.post("/billing/verify", json=result(order_id)).json()
    assert paid["plan"]["state"] == "active"
    assert paid["items"][0]["price"] == 500
    assert [payment["amount"] for payment in paid["payments"]] == [5000]
    assert paid["credits"]["plan"] == 625
