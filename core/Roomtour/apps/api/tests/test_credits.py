"""Credits: who pays, what it costs, and that nobody pays two times."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.credits import keep_paid, refund, spend, wallet_of
from app.db import SessionLocal
from app.models import User, now
from app.payment_models import CreditEntry, RateChange, Wallet
from app.prices import CHECKS, RATES, START, WELCOME_CREDITS, Action, Payer, start_rates
from tests.helpers import admin_client, business_owner, client, login, member, signup


def user(db, email: str) -> User:
    return db.scalars(select(User).where(User.email == email)).one()


@pytest.fixture
def db():
    with SessionLocal() as session:
        yield session


@pytest.fixture
def person(db) -> User:
    signup(client(), "person@example.com")
    return user(db, "person@example.com")


@pytest.fixture
def owner(db) -> User:
    business_owner()
    return user(db, "owner@example.com")


def status_of(error) -> int:
    return error.value.status_code


def test_a_new_person_gets_the_welcome_credits_one_time(db, person):
    assert wallet_of(db, person).balance == WELCOME_CREDITS
    db.commit()
    assert wallet_of(db, person).balance == WELCOME_CREDITS
    assert db.scalar(select(func.count()).select_from(CreditEntry)) == 1


def test_the_team_shares_the_wallet_of_the_business(db):
    member(business_owner(), "architect", "architect@example.com")
    spend(db, user(db, "architect@example.com"), Action.READ_PLAN, "reading-1")
    db.commit()
    assert wallet_of(db, user(db, "owner@example.com")).balance == WELCOME_CREDITS - 50
    assert db.scalar(select(func.count()).select_from(Wallet)) == 1


def test_a_waiting_business_and_the_platform_admin_have_no_wallet(db):
    business_owner(decision=None)
    for email in ("owner@example.com", "admin@example.com"):
        with pytest.raises(HTTPException) as error:
            wallet_of(db, user(db, email))
        assert status_of(error) == 403


def test_the_same_3d_home_costs_credits_one_time_but_each_reading_costs(db, person):
    assert spend(db, person, Action.CREATE_3D, "home-1")
    assert spend(db, person, Action.CREATE_3D, "home-1") is None
    spend(db, person, Action.READ_PLAN, "reading-1")
    spend(db, person, Action.READ_PLAN, "reading-2")
    assert wallet_of(db, person).balance == WELCOME_CREDITS - 150


def test_not_enough_credits_changes_nothing(db, person):
    for number in range(3):
        spend(db, person, Action.READ_PLAN, f"reading-{number}")
    with pytest.raises(HTTPException) as error:
        spend(db, person, Action.CLIP, "clip-1")
    assert status_of(error) == 402
    assert error.value.detail == "This needs 30 credits. You have 0. Buy more on the page Plan and payment."
    assert wallet_of(db, person).balance == 0


def test_a_person_who_cannot_buy_reads_whom_to_ask(db):
    member(business_owner(), "architect", "architect@example.com")
    architect = user(db, "architect@example.com")
    wallet_of(db, architect).extra_credits = 1
    with pytest.raises(HTTPException) as error:
        spend(db, architect, Action.READ_PLAN, "plan-1")
    assert error.value.detail == (
        "This needs 50 credits. Your business has 1. Ask the owner or an admin to buy more."
    )


def test_all_checks_covers_each_check_of_that_home_only(db, person):
    spend(db, person, Action.ALL_CHECKS, "home-1")
    for check in CHECKS:
        assert spend(db, person, check, "home-1") is None
    assert spend(db, person, Action.VASTU, "home-2")
    assert wallet_of(db, person).balance == WELCOME_CREDITS - 50


def test_a_business_has_free_checks_and_only_a_business_books(db, person, owner):
    assert spend(db, owner, Action.VASTU, "home-1") is None
    assert spend(db, owner, Action.BOOKING_RECORD, "booking-1")
    with pytest.raises(HTTPException) as error:
        spend(db, person, Action.BOOKING_RECORD, "booking-2")
    assert status_of(error) == 403


def test_plan_credits_go_first_and_end_with_the_plan(db, person):
    wallet = wallet_of(db, person)
    wallet.plan, wallet.plan_credits, wallet.plan_ends_at = "individual", 70, now() + timedelta(days=1)
    first = spend(db, person, Action.READ_PLAN, "reading-1")
    second = spend(db, person, Action.READ_PLAN, "reading-2")
    assert (first.plan_credits, first.extra_credits) == (-50, 0)
    assert (second.plan_credits, second.extra_credits) == (-20, -30)

    wallet.plan_credits, wallet.plan_ends_at = 500, now() - timedelta(seconds=1)
    db.flush()
    assert wallet_of(db, person).balance == WELCOME_CREDITS - 30


def test_a_refund_gives_the_credits_back_one_time_and_the_next_try_costs_again(db, person):
    spend(db, person, Action.CREATE_3D, "home-1")
    spend(db, person, Action.READ_PLAN, "home-1")
    refund(db, Action.CREATE_3D, "home-1")
    refund(db, Action.CREATE_3D, "home-1")
    refund(db, Action.CREATE_3D, "never-paid")
    assert wallet_of(db, person).balance == WELCOME_CREDITS - 50
    refund(db, Action.READ_PLAN, "home-1")
    assert wallet_of(db, person).balance == WELCOME_CREDITS
    assert spend(db, person, Action.CREATE_3D, "home-1")
    assert wallet_of(db, person).balance == WELCOME_CREDITS - 50


def test_requests_at_the_same_time_never_pay_twice_or_go_below_zero(person):
    def attempt(reference: str) -> str:
        with SessionLocal() as own_db:
            try:
                entry = spend(own_db, own_db.get_one(User, person.id), Action.READ_PLAN, reference)
                own_db.commit()
                return "paid" if entry else "free"
            except HTTPException as error:
                return str(error.status_code)

    with ThreadPoolExecutor(8) as pool:
        assert sorted(pool.map(attempt, ["same"] * 8)) == ["free"] * 7 + ["paid"]
        others = list(pool.map(attempt, [f"reading-{number}" for number in range(8)]))
    assert sorted(others) == ["402"] * 6 + ["paid"] * 2


def test_the_database_refuses_a_wallet_with_two_payers(db, owner):
    db.add(Wallet(user_id=owner.id, organization_id=owner.membership.organization_id))
    with pytest.raises(IntegrityError):
        db.flush()


def test_the_agreed_prices():
    assert {key: (item.price, item.credits) for key, item in START.items() if item.plan_of} == {
        "individual": (500, 625),
        "enterprise": (5900, 1000),
    }
    assert start_rates()[Payer.INDIVIDUAL, Action.ALL_CHECKS] < 10 * len(CHECKS)


# The Room Tour 3D admin sets the credits of each action.


def set_rate(action: str, old=None, **credits):
    """`old` is what the admin saw. If the test does not say it, the credits of this moment."""
    admin = admin_client()
    if old is None:
        rates = admin.get("/admin/rates").json()["rates"]
        old = next((rate["credits"] for rate in rates if rate["action"] == action), {})
    return admin.put(f"/admin/rates/{action}", json={**credits, "old": old})


def shown(who) -> dict[str, int]:
    """The credits of each action on the page of the person who pays."""
    return {rate["action"]: rate["credits"] for rate in who.get("/billing").json()["rates"]}


def test_every_action_has_a_name_and_its_first_credits():
    assert set(RATES) == set(Action)
    assert admin_client().get("/admin/rate-changes").json() == []
    admin = admin_client().get("/admin/rates").json()
    credits = {rate["action"]: rate["credits"] for rate in admin["rates"]}
    assert list(credits) == [action.value for action in RATES]
    assert credits["read_plan"] == {"individual": 50, "enterprise": 50}
    assert credits["vastu"] == {"individual": 10, "enterprise": 0}
    assert credits["booking_record"] == {"enterprise": 50}


def test_new_credits_count_from_the_next_action_on_the_page_and_in_the_wallet(db, person, owner):
    spend(db, person, Action.READ_PLAN, "reading-1")
    db.commit()
    assert set_rate("read_plan", individual=20).status_code == 200

    assert spend(db, person, Action.READ_PLAN, "reading-2").extra_credits == -20
    assert spend(db, owner, Action.READ_PLAN, "reading-3").extra_credits == -50  # Only one payer changed.
    db.commit()
    assert wallet_of(db, person).balance == WELCOME_CREDITS - 70
    db.commit()

    buyer, business = client(), client()
    for who, email in ((buyer, "person@example.com"), (business, "owner@example.com")):
        assert login(who, email).status_code == 200
    assert shown(buyer)["read_plan"] == 20
    assert "booking_record" not in shown(buyer)
    assert shown(business)["read_plan"] == 50


def test_an_action_can_become_free_and_cost_credits_again(db, person):
    set_rate("read_plan", individual=0)
    assert spend(db, person, Action.READ_PLAN, "reading-1") is None
    db.commit()
    set_rate("read_plan", individual=15)
    assert spend(db, person, Action.READ_PLAN, "reading-2").extra_credits == -15


def test_a_refund_gives_back_what_the_person_paid_and_not_the_new_credits(db, person):
    spend(db, person, Action.CLIP, "clip-1")
    db.commit()
    set_rate("clip", individual=90)
    refund(db, Action.CLIP, "clip-1")
    assert wallet_of(db, person).balance == WELCOME_CREDITS


def test_a_thing_from_before_the_credits_stays_free(db, person):
    keep_paid(db, person, Action.CREATE_3D, "home-1")
    keep_paid(db, person, Action.CREATE_3D, "home-1")
    assert spend(db, person, Action.CREATE_3D, "home-1") is None
    assert wallet_of(db, person).balance == WELCOME_CREDITS


def test_a_thing_that_is_paid_stays_paid_after_a_change(db, person):
    spend(db, person, Action.CREATE_3D, "home-1")
    spend(db, person, Action.ALL_CHECKS, "home-1")
    db.commit()
    set_rate("create_3d", individual=500)
    set_rate("vastu", individual=500)
    assert spend(db, person, Action.CREATE_3D, "home-1") is None
    assert spend(db, person, Action.VASTU, "home-1") is None


def test_the_history_of_the_credits_holds_only_real_changes():
    set_rate("clip", individual=30, enterprise=40)  # 30 is not new.
    set_rate("clip", individual=30, enterprise=40)
    set_rate("clip", individual=0, enterprise=45)
    changes = admin_client().get("/admin/rate-changes").json()
    assert [(change["payer"], change["old"], change["new"]) for change in changes[-1:]] == [("enterprise", 30, 40)]
    assert sorted((change["payer"], change["old"], change["new"]) for change in changes[:-1]) == [
        ("enterprise", 40, 45), ("individual", 30, 0),
    ]
    assert {(change["name"], change["changed_by"]) for change in changes} == {("Make a video clip", "Room Tour 3D admin")}
    last = admin_client().get("/admin/rate-changes", params={"page": 2, "size": 2})
    assert (last.json(), last.headers["x-total-count"]) == (changes[2:], "3")


def test_an_admin_never_overwrites_credits_that_they_did_not_see():
    first = {"individual": 30, "enterprise": 30}
    assert set_rate("clip", first, individual=20).status_code == 200
    late = set_rate("clip", first, individual=25)  # This page still shows 30.
    assert late.status_code == 409
    assert "Another admin" in late.json()["message"]
    assert set_rate("clip", first, individual=25, enterprise=40).status_code == 409
    assert len(admin_client().get("/admin/rate-changes").json()) == 1  # Not the half either.
    assert set_rate("clip", first, enterprise=40).status_code == 200  # Nobody changed the other payer.


def test_only_the_twinnest_admin_sets_credits(db):
    person = client()
    signup(person, "person@example.com")
    for who, status in ((client(), 401), (person, 403), (business_owner(), 403)):
        assert who.get("/admin/rates").status_code == status
        assert who.get("/admin/rate-changes").status_code == status
        assert who.put("/admin/rates/clip", json={"individual": 0, "old": {}}).status_code == status
    assert db.scalars(select(RateChange)).all() == []


@pytest.mark.parametrize(
    "action, body, status",
    [
        ("clip", {"individual": 10_000}, 200),
        ("clip", {"individual": 10_001}, 400),
        ("clip", {"individual": -1}, 400),
        ("clip", {"individual": 1.5}, 400),
        ("clip", {}, 400),
        ("clip", {"individual": None}, 400),
        ("clip", {"agent": 5}, 400),
        ("booking_record", {"individual": 5, "enterprise": 5}, 400),  # Nothing is saved, also not the half.
        ("fly", {"individual": 5}, 404),
        ("welcome", {"individual": 5}, 404),
    ],
)
def test_the_limits_of_the_credits(action, body, status):
    answer = set_rate(action, **body)
    assert answer.status_code == status
    if status != 200:
        assert set(answer.json()) == {"message"}
        assert admin_client().get("/admin/rate-changes").json() == []


def test_a_change_while_people_use_credits_charges_the_old_or_the_new_number(db, person):
    def use(number: int) -> int:
        with SessionLocal() as own_db:
            entry = spend(own_db, own_db.get_one(User, person.id), Action.ROOM_IMAGES, f"room-{number}")
            own_db.commit()
            return -entry.extra_credits

    with ThreadPoolExecutor(8) as pool:
        used = [pool.submit(use, number) for number in range(12)]
        pool.submit(set_rate, "room_images", individual=7).result()
        paid = [future.result() for future in used]
    assert set(paid) <= {5, 7}
    assert wallet_of(db, person).balance == WELCOME_CREDITS - sum(paid)


def test_a_plan_that_ends_in_the_middle_never_takes_more_than_there_is(db, person, monkeypatch):
    wallet = wallet_of(db, person)
    wallet.plan, wallet.plan_credits, wallet.extra_credits = "individual", 50, 0
    wallet.plan_ends_at = now() + timedelta(days=1)
    db.flush()
    answers = iter([True])  # Active on the first look, ended on the next one.
    monkeypatch.setattr(Wallet, "plan_is_active", property(lambda _: next(answers, False)))
    entry = spend(db, person, Action.READ_PLAN, "reading-1")
    assert (entry.plan_credits, entry.extra_credits) == (-50, 0)
