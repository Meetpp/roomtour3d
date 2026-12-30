"""Booking records (F14): the copy, the two confirmations, the lock and the roles."""

import json
from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.exc import DBAPIError

from app.db import SessionLocal
from app.models import BookingRecord, Lead, Plan
from app.project_models import Project, ProjectUnit
from tests.access_helpers import add_project, full_team, organization_id, user_id
from tests.helpers import business_owner, client

HOME = {
    "sizesKnown": True,
    "rooms": [
        {"id": "hall", "name": "Hall", "type": "living", "corners": [[0, 0], [4, 0], [4, 5], [0, 5]]},
        {"id": "bed", "name": "Bedroom", "type": "bedroom", "corners": [[4, 0], [7, 0], [7, 5], [4, 5]]},
    ],
    "openings": [{"id": "d1", "kind": "door", "x": 4, "y": 2, "width": 0.9}],
}
BUYER = {"agreed": True, "time_zone": "Asia/Kolkata"}


@pytest.fixture
def team():
    return full_team()


def setup(team, member=None, home=HOME) -> dict:
    """A project with two units of one plan, and two leads of this member."""
    project = add_project(team.owner, people=(team.maya,))
    with SessionLocal() as db:
        business = organization_id(team.owner)
        plan = Plan(
            user_id=user_id(team.owner), organization_id=business, name="Type A", project_id=project,
            file_kind="pdf", file_hash="0" * 64, status="ready" if home else "check", home=home,
        )  # fmt: skip
        db.add(plan)
        db.flush()
        units = [
            ProjectUnit(project_id=project, plan_id=plan.id, number=number, floor=5, price=9500000, currency="INR")
            for number in ("501", "502")
        ]
        leads = [
            Lead(home_id=project, organization_id=business, member_id=user_id(member or team.kim),
                 name=name, phone=f"+91987654321{digit}")
            for digit, name in enumerate(("priya", "Omar"))
        ]  # fmt: skip
        db.add_all([*units, *leads])
        db.commit()
        return {"project": project, "plan": plan.id, "units": [u.id for u in units], "leads": [x.id for x in leads]}


def create(who, at, lead=0, unit=0, **change):
    body = {"unit_id": at["units"][unit], "buyer": "Priya Shah", "price": 9250000, "currency": "INR", **change}
    return who.post(f"/leads/{at['leads'][lead]}/booking", json=body)


def confirmed(who, at) -> str:
    booking = create(who, at).json()["id"]
    assert who.post(f"/bookings/{booking}/builder").status_code == 200
    assert who.post(f"/bookings/{booking}/buyer", json=BUYER).status_code == 200
    return booking


def test_from_the_lead_to_booked(team):
    at = setup(team)
    choices = team.maya.get(f"/leads/{at['leads'][0]}/units").json()
    assert [(unit["number"], unit["price"], unit["blocked"]) for unit in choices["units"]] == [
        ("501", 9500000, None), ("502", 9500000, None)]  # fmt: skip

    made = create(team.maya, at)
    assert made.status_code == 201, made.text
    record = made.json()
    assert (record["status"], record["unit"], record["floor"]) == ("builder", "501", 5)
    assert (record["buyer"], record["builder"], record["price"]) == ("Priya Shah", "Acme Homes", 9250000)
    assert [room["name"] for room in record["home"]["rooms"]] == ["Hall", "Bedroom"]
    url = f"/bookings/{record['id']}"

    # The builder is first.
    assert team.maya.post(f"{url}/buyer", json=BUYER).status_code == 409
    assert team.maya.post(f"{url}/builder").json()["status"] == "buyer"
    done = team.maya.post(f"{url}/buyer", json=BUYER).json()
    assert (done["status"], len(done["hash"]), done["unchanged"], done["time_zone"]) == (
        "confirmed", 64, True, "Asia/Kolkata")  # fmt: skip

    lead = team.maya.get(f"/leads/{at['leads'][0]}").json()
    assert (lead["status"], lead["booking_id"], lead["history"][0]["status"]) == ("booked", record["id"], "booked")
    assert lead["booked_on"]
    assert [row["id"] for row in team.owner.get("/bookings").json()] == [record["id"]]
    units = team.maya.get(f"/leads/{at['leads'][1]}/units").json()["units"]
    assert [unit["blocked"] for unit in units] == ["taken", None]


def test_nobody_changes_or_deletes_a_confirmed_record(team):
    at = setup(team)
    booking = confirmed(team.maya, at)
    before = team.owner.get(f"/bookings/{booking}").json()
    refused = team.owner.delete(f"/bookings/{booking}")
    assert (refused.status_code, "Nobody can" in refused.json()["message"]) == (409, True)
    for method in ("put", "patch"):
        assert getattr(team.owner, method)(f"/bookings/{booking}", json={"price": 1}).status_code == 405
    # Also not with a direct query in the database.
    for query in (update(BookingRecord).values(hash="x"), delete(BookingRecord)):
        with SessionLocal() as db, pytest.raises(DBAPIError, match="cannot change"):
            db.execute(query)
    assert team.owner.get(f"/bookings/{booking}").json() == before


def test_the_record_keeps_the_agreed_home(team):
    at = setup(team)
    booking = confirmed(team.maya, at)
    before = team.maya.get(f"/bookings/{booking}").json()
    with SessionLocal() as db:
        db.execute(update(Plan).values(home={**HOME, "rooms": HOME["rooms"][:1]}))
        db.execute(update(Project).values(name="Another name"))
        db.execute(update(ProjectUnit).values(price=1, floor=1))
        db.execute(update(Lead).values(name="Another"))
        db.commit()
    assert team.maya.get(f"/bookings/{booking}").json() == before
    with SessionLocal() as db:
        db.execute(delete(ProjectUnit))
        db.commit()
    assert team.maya.get(f"/bookings/{booking}").json() == before


def test_two_clicks_make_one_record(team):
    at = setup(team)
    cookies = dict(team.maya.cookies)

    def twice(call):
        def one(_):
            who = client()
            who.cookies.update(cookies)
            return call(who)

        with ThreadPoolExecutor(2) as pool:
            return list(pool.map(one, range(2)))

    made = twice(lambda who: create(who, at))
    assert len({answer.json()["id"] for answer in made}) == 1
    url = f"/bookings/{made[0].json()['id']}"
    builder = twice(lambda who: who.post(f"{url}/builder"))
    assert builder[0].json() == builder[1].json()
    buyer = twice(lambda who: who.post(f"{url}/buyer", json=BUYER))
    assert [answer.status_code for answer in buyer] == [200, 200]
    assert buyer[0].json() == buyer[1].json()
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(BookingRecord)) == 1
    lead = team.maya.get(f"/leads/{at['leads'][0]}").json()
    assert [item["status"] for item in lead["history"]] == ["booked"]


def test_one_record_for_each_lead_and_each_unit(team):
    at = setup(team)
    booking = create(team.maya, at).json()["id"]
    assert create(team.maya, at, unit=1).status_code == 409
    assert create(team.maya, at, lead=1).status_code == 409
    # A draft with a mistake: delete it, and create a new one.
    assert team.maya.delete(f"/bookings/{booking}").status_code == 204
    assert create(team.maya, at, lead=1).status_code == 201


def test_who_can_use_booking_records(team):
    at = setup(team)
    booking = create(team.maya, at).json()["id"]
    lead = at["leads"][0]
    calls = [
        ("get", f"/leads/{lead}/units", None), ("get", "/bookings", None), ("get", f"/bookings/{booking}", None),
        ("post", f"/leads/{lead}/booking", {"unit_id": at["units"][0], "buyer": "P", "price": 1, "currency": "INR"}),
        ("post", f"/bookings/{booking}/builder", None), ("post", f"/bookings/{booking}/buyer", BUYER),
        ("delete", f"/bookings/{booking}", None),
    ]  # fmt: skip
    for who, status in ((team.kim, 403), (team.architect, 403), (client(), 401)):
        for method, url, body in calls:
            assert who.request(method, url, json=body).status_code == status, (method, url)
    # Another executive and another business do not learn that the record exists.
    for who in (team.tom, business_owner("other@example.com")):
        assert who.get("/bookings").json() == []
        for method, url, body in calls:
            if url != "/bookings":
                assert who.request(method, url, json=body).status_code == 404, (method, url)
    for who in (team.owner, team.admin, team.maya):
        assert who.get(f"/bookings/{booking}").status_code == 200


@pytest.mark.parametrize(
    "change",
    [{"price": 0}, {"price": -5}, {"price": 1e12}, {"price": None}, {"currency": "inr"}, {"buyer": " "},
     {"buyer": "x" * 101}, {"unit_id": "1"}, {"hash": "x"}],
)  # fmt: skip
def test_wrong_input_is_refused(team, change):
    answer = create(team.maya, setup(team), **change)
    assert (answer.status_code, set(answer.json())) == (400, {"message"})


def test_the_buyer_must_agree(team):
    at = setup(team)
    url = f"/bookings/{create(team.maya, at).json()['id']}"
    team.maya.post(f"{url}/builder")
    for body in ({"agreed": False, "time_zone": "Asia/Kolkata"}, {"agreed": True, "time_zone": "Moon/Base"}, {}):
        assert team.maya.post(f"{url}/buyer", json=body).status_code == 400
    assert team.maya.get(url).json()["status"] == "buyer"


def test_a_unit_needs_a_finished_plan(team):
    at = setup(team, home=None)
    assert team.maya.get(f"/leads/{at['leads'][0]}/units").json()["units"][0]["blocked"] == "no_plan"
    assert create(team.maya, at).status_code == 400


def test_a_sample_home_has_no_booking_record(team):
    at = setup(team)
    with SessionLocal() as db:
        db.execute(update(Lead).values(home_id="flat-london"))
        db.commit()
    assert create(team.maya, at).status_code == 400


def test_the_hash_finds_a_change(team):
    """A person with full access to the database can remove the lock, but the hash still tells it."""
    booking = confirmed(team.maya, setup(team))
    with SessionLocal() as db:
        db.execute(text("ALTER TABLE booking_records DISABLE TRIGGER USER"))
        db.execute(text("UPDATE booking_records SET agreed = replace(agreed::text, '9250000', '1250000')::json"))
        db.commit()
    assert team.maya.get(f"/bookings/{booking}").json()["unchanged"] is False


def test_a_booked_unit_stays_with_its_number(team):
    at = setup(team)
    units = f"/projects/{at['project']}/units"
    booking = create(team.maya, at).json()["id"]
    assert [unit["booking"] for unit in team.owner.get(units).json()["units"]] == ["draft", None]
    team.maya.post(f"/bookings/{booking}/builder")
    team.maya.post(f"/bookings/{booking}/buyer", json=BUYER)
    assert [unit["booking"] for unit in team.owner.get(units).json()["units"]] == ["confirmed", None]
    first, second = (f"{units}/{unit}" for unit in at["units"])
    for answer in (team.owner.delete(first), team.owner.put(first, json={"number": "777", "floor": 5})):
        assert (answer.status_code, "booking record" in answer.json()["message"]) == (409, True)
    # So no other unit can get the number.
    assert team.owner.put(second, json={"number": "501", "floor": 5}).status_code == 409
    assert team.owner.delete(second).status_code == 200


def test_the_record_tells_the_price_of_the_unit(team):
    record = create(team.maya, setup(team), price=85, currency="AED").json()
    assert (record["price"], record["unit_price"], record["unit_currency"]) == (85, 9500000, "INR")


def test_search_status_and_sample(team):
    at = setup(team)
    confirmed(team.maya, at)
    create(team.maya, at, lead=1, unit=1, buyer="Omar 100%")

    def found(**query):
        answer = team.maya.get("/bookings", params={"page": 1, **query})
        assert answer.status_code == 200, answer.text
        return [row["buyer"] for row in answer.json()], json.loads(answer.headers["X-Status-Counts"])

    assert found() == (["Omar 100%", "Priya Shah"], {"builder": 1, "confirmed": 1})
    assert found(status="confirmed") == (["Priya Shah"], {"builder": 1, "confirmed": 1})
    assert found(q="priya unit 501") == (["Priya Shah"], {"confirmed": 1})
    assert found(q="0%")[0] == ["Omar 100%"]
    assert found(q="nobody") == ([], {})
    assert team.maya.get("/bookings", params={"status": "x"}).status_code == 400
    assert {row["is_sample"] for row in team.maya.get("/bookings").json()} == {False}
    with SessionLocal() as db:
        db.execute(update(Project).values(is_sample=True))
        db.commit()
    assert {row["is_sample"] for row in team.maya.get("/bookings").json()} == {True}


def test_a_lead_with_a_locked_record_stays_booked(team):
    at = setup(team)
    url = f"/leads/{at['leads'][0]}"
    booking = create(team.maya, at).json()["id"]
    # A draft locks nothing.
    assert team.maya.get(url).json()["booking_locked"] is False
    assert team.maya.patch(url, json={"status": "hold"}).status_code == 200
    team.maya.post(f"/bookings/{booking}/builder")
    team.maya.post(f"/bookings/{booking}/buyer", json=BUYER)
    lead = team.maya.get(url).json()
    assert (lead["status"], lead["booking_locked"]) == ("booked", True)

    for who in (team.owner, team.maya, team.kim):
        for change in ({"status": "new"}, {"status": "booked", "booked_on": "2026-12-01"}):
            refused = who.patch(url, json=change)
            assert (refused.status_code, "locked" in refused.json()["message"]) == (409, True)
    # A note is still possible, also for the agent.
    noted = team.kim.patch(url, json={"status": "booked", "booked_on": lead["booked_on"], "note": "Keys in May"})
    assert (noted.status_code, noted.json()["history"][0]["note"]) == (200, "Keys in May")

    # A lead from before this rule can go back to booked.
    with SessionLocal() as db:
        db.execute(update(Lead).where(Lead.id == at["leads"][0]).values(status="new", booked_on=None))
        db.commit()
    assert team.maya.patch(url, json={"status": "discussion"}).status_code == 409
    assert team.maya.patch(url, json={"status": "booked", "booked_on": lead["booked_on"]}).status_code == 200
