"""Which actions use credits: read a plan, create the 3D view, and make a booking record (F22)."""

from datetime import timedelta

import pytest
from sqlalchemy import select, update

from app import plan_workflow
from app.db import SessionLocal
from app.models import Plan, now
from app.payment_models import CreditEntry, Wallet
from app.prices import WELCOME_CREDITS
from tests.access_helpers import full_team
from tests.helpers import client, signup
from tests.test_bookings import create, setup
from tests.test_plans import add, added, ai, asha  # noqa: F401  (fixtures)
from tests.test_credits import set_rate


def left(who) -> int:
    return who.get("/credits/read_plan").json()["left"]


def cost(who, action, reference) -> int:
    return who.get(f"/credits/{action}", params={"reference": reference}).json()["cost"]


def set_credits(number: int) -> None:
    with SessionLocal() as db:
        db.execute(update(Wallet).values(extra_credits=number))
        db.commit()


def fails(*_):
    raise plan_workflow.PlanError("We found no floor plan in this file.")


def test_a_home_costs_credits_one_time(asha):  # noqa: F811
    assert left(asha) == WELCOME_CREDITS
    plan = added(asha)
    url = f"/plans/{plan['id']}"
    assert left(asha) == WELCOME_CREDITS - 50
    assert (cost(asha, "read_plan", plan["id"]), cost(asha, "create_3d", plan["id"])) == (0, 50)
    for _ in range(2):
        assert asha.post(f"{url}/confirm").json()["status"] == "ready"
    # A correction asks for a new check, and that is free. To read the same file again too.
    assert asha.put(f"{url}/home", json=plan["home"]).json()["status"] == "check"
    assert asha.post(f"{url}/confirm").json()["status"] == "ready"
    assert asha.post(f"{url}/read", json={"scope": "floor"}).status_code == 202
    assert asha.post(f"{url}/confirm").json()["status"] == "ready"
    assert left(asha) == WELCOME_CREDITS - 100
    assert cost(asha, "create_3d", plan["id"]) == 0


def test_a_plan_that_waits_for_the_scope_costs_nothing_yet(asha):  # noqa: F811
    plan = add(asha, scope=None).json()
    assert left(asha) == WELCOME_CREDITS
    assert asha.post(f"/plans/{plan['id']}/read", json={"scope": "unit"}).status_code == 202
    assert left(asha) == WELCOME_CREDITS - 50


def test_a_reading_that_fails_gives_the_credits_back(asha, monkeypatch):  # noqa: F811
    with monkeypatch.context() as patch:
        patch.setattr(plan_workflow, "_read", fails)
        plan = added(asha)
    assert (plan["status"], left(asha)) == ("failed", WELCOME_CREDITS)
    assert asha.post(f"/plans/{plan['id']}/read", json={}).status_code == 202
    assert asha.get(f"/plans/{plan['id']}").json()["status"] == "check"
    assert left(asha) == WELCOME_CREDITS - 50


def test_a_failure_after_a_good_reading_gives_nothing_back(asha, monkeypatch):  # noqa: F811
    plan = added(asha)
    monkeypatch.setattr(plan_workflow, "_read", fails)
    assert asha.post(f"/plans/{plan['id']}/read", json={"choice": 0}).status_code == 202
    assert asha.get(f"/plans/{plan['id']}").json()["status"] == "failed"
    assert left(asha) == WELCOME_CREDITS - 50


def test_a_reading_with_no_rooms_gives_the_credits_back(asha, monkeypatch):  # noqa: F811
    read = plan_workflow._read
    empty = lambda plan_id: (result := read(plan_id)) | {"home": result["home"] | {"rooms": [], "openings": []}}  # noqa: E731
    monkeypatch.setattr(plan_workflow, "_read", empty)
    assert added(asha)["home"]["rooms"] == []
    assert left(asha) == WELCOME_CREDITS


def test_to_select_one_of_two_plans_costs_nothing_more(asha, monkeypatch):  # noqa: F811
    read = plan_workflow._read
    two = lambda plan_id: read(plan_id) | {"home": None, "choice": None}  # noqa: E731
    with monkeypatch.context() as patch:
        patch.setattr(plan_workflow, "_read", two)
        plan = added(asha)
    assert (plan["home"], left(asha)) == (None, WELCOME_CREDITS - 50)
    assert asha.post(f"/plans/{plan['id']}/read", json={"choice": 0}).status_code == 202
    assert asha.get(f"/plans/{plan['id']}").json()["home"]
    assert left(asha) == WELCOME_CREDITS - 50


@pytest.fixture
def no_reading(monkeypatch):
    """The reading starts and never ends."""
    monkeypatch.setattr(plan_workflow, "run", lambda *_: None)


def test_a_lost_reading_gives_the_credits_back(asha, no_reading):  # noqa: F811
    plan = add(asha).json()
    assert left(asha) == WELCOME_CREDITS - 50
    with SessionLocal() as db:
        db.execute(update(Plan).values(updated_at=now() - timedelta(hours=1)))
        db.commit()
    for _ in range(2):
        assert asha.get(f"/plans/{plan['id']}").json()["status"] == "failed"
    assert left(asha) == WELCOME_CREDITS


def test_a_plan_deleted_during_the_reading_gives_the_credits_back(asha, no_reading):  # noqa: F811
    plan = add(asha).json()
    assert asha.post(f"/plans/{plan['id']}/read", json={"scope": "floor"}).status_code == 409
    assert left(asha) == WELCOME_CREDITS - 50
    assert asha.delete(f"/plans/{plan['id']}").status_code == 204
    assert left(asha) == WELCOME_CREDITS


def test_without_credits_nothing_starts_and_nothing_changes(asha, monkeypatch):  # noqa: F811
    plan, waits = added(asha), add(asha, scope=None).json()
    set_credits(49)
    deleted = []
    monkeypatch.setattr("app.routers.plans.delete_folder", deleted.append)
    refused = add(asha)
    assert refused.status_code == 402
    assert refused.json() == {
        "message": "This needs 50 credits. You have 49. Buy more on the page Plan and payment."
    }
    assert len(asha.get("/plans").json()["plans"]) == 2
    assert len(deleted) == 1  # The file of the plan that nobody got.
    assert asha.post(f"/plans/{waits['id']}/read", json={"scope": "unit"}).status_code == 402
    assert asha.get(f"/plans/{waits['id']}").json()["scope"] is None
    assert asha.post(f"/plans/{plan['id']}/confirm").status_code == 402
    assert asha.get(f"/plans/{plan['id']}").json()["status"] == "check"
    assert left(asha) == 49


def test_a_3d_view_from_before_the_credits_stays_free(asha):  # noqa: F811
    plan = added(asha)
    with SessionLocal() as db:
        db.execute(update(Plan).values(status="ready"))
        db.commit()
    set_credits(0)
    url = f"/plans/{plan['id']}"
    assert asha.put(f"{url}/home", json=plan["home"]).json()["status"] == "check"
    assert asha.post(f"{url}/confirm").json()["status"] == "ready"


def test_an_action_that_the_admin_made_free_costs_nothing(asha):  # noqa: F811
    set_rate("read_plan", individual=0)
    set_credits(0)
    assert added(asha)["status"] == "check"


def test_the_business_pays_for_a_booking_record_one_time_for_each_lead():
    team = full_team()
    at = setup(team)
    assert cost(team.maya, "booking_record", at["leads"][0]) == 50
    booking = create(team.maya, at)
    assert booking.status_code == 201
    assert create(team.maya, at).json()["id"] == booking.json()["id"]
    assert left(team.owner) == WELCOME_CREDITS - 50
    # A draft with a mistake: delete it, then make it again.
    assert team.maya.delete(f"/bookings/{booking.json()['id']}").status_code == 204
    assert create(team.maya, at, price=9000000).status_code == 201
    assert left(team.owner) == WELCOME_CREDITS - 50
    set_credits(0)
    refused = create(team.maya, at, lead=1, unit=1)
    assert (refused.status_code, refused.json()["message"]) == (
        402, "Your business has no free credits left. Ask the owner or an admin to buy the plan or credits.",
    )  # fmt: skip
    with SessionLocal() as db:
        assert len(db.scalars(select(CreditEntry).where(CreditEntry.action == "booking_record")).all()) == 1


def test_who_can_read_what_an_action_costs(asha):  # noqa: F811
    team = full_team()
    assert asha.get("/credits/create_3d").json() == {"cost": 50, "left": WELCOME_CREDITS, "can_buy": True}
    assert team.architect.get("/credits/create_3d").json()["can_buy"] is False
    assert asha.get("/credits/booking_record").json()["cost"] == 0  # A person who works alone has no bookings.
    assert asha.get("/credits/vastu").json()["cost"] == 0  # Not in use yet.
    assert asha.get("/credits/dance").status_code == 400
    assert team.kim.get("/credits/read_plan").status_code == 403
    assert client().get("/credits/read_plan").status_code == 401
    # The credits of another person say nothing about yours.
    plan = added(asha)
    other = client()
    signup(other, "other@example.com")
    assert cost(other, "read_plan", plan["id"]) == 50
