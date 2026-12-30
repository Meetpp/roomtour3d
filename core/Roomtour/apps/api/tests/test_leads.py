"""F20: the interest form, who sees a lead, and the status rules."""

import re
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4
from zlib import crc32

import pytest

from app.config import settings
from app.db import SessionLocal
from app.models import User
from app.routers.leads import SAMPLE_HOMES
from tests.helpers import admin_client, business_owner, client, member, signup

FORM = {
    "home_id": "flat-london",
    "name": "Priya",
    "phone": "+919876543210",
    "email": "priya@example.com",
    "agreed": True,
}


def send(ref=None, **change):
    if change.get("email") and "phone" not in change:  # Another person has another number.
        change["phone"] = f"+9198{crc32(change['email'].encode()) % 10**8:08d}"
    body = {**FORM, **change}
    return client().post("/leads", json={**body, "ref": ref} if ref else body)


def ask(who, **change) -> str:
    return who.post("/leads/receiver", json={"home_id": "flat-london", **change}).json()["receiver"]


def my_id(who) -> str:
    return who.get("/auth/me").json()["id"]


def names(who) -> set[str]:
    response = who.get("/leads")
    assert response.status_code == 200, response.text
    return {lead["name"] for lead in response.json()}


@pytest.mark.parametrize(
    "change",
    [
        {"name": " "},
        {"name": "x" * 101},
        {"name": "d"},
        {"name": "12"},
        {"phone": None},
        {"phone": ""},
        {"email": "no-at-sign"},
        {"phone": "12ab"},
        {"phone": "123"},
        {"phone": "232323232"},
        {"phone": "9876543210"},
        {"phone": "+91232322434"},
        {"phone": "0000000000"},
        {"phone": "+0123456789"},
        {"home_id": "../x"},
        {"ref": "x"},
        {"extra": 1},
        {"agreed": False},
        {"agreed": None},
    ],
)
def test_wrong_form_is_refused(change):
    response = client().post("/leads", json={**FORM, **change})
    assert response.status_code == 400
    assert set(response.json()) == {"message"}


def test_each_role_sees_only_its_leads():
    owner = business_owner()
    executive = member(owner, "executive", "executive@example.com")
    agent = member(executive, "agent", "agent@example.com")
    other_agent = member(owner, "agent", "other@example.com")
    stranger = business_owner("stranger@example.com")
    for who, name in ((owner, "Oo"), (executive, "Ee"), (agent, "Aa"), (other_agent, "Xx")):
        assert send(my_id(who), name=name, email=f"{name}@example.com").status_code == 201

    assert names(owner) == {"Oo", "Ee", "Aa", "Xx"}
    assert names(member(owner, "admin", "admin2@example.com")) == {"Oo", "Ee", "Aa", "Xx"}
    assert names(executive) == {"Ee", "Aa"}
    assert names(agent) == {"Aa"}
    assert names(stranger) == set()

    lead = owner.get("/leads").json()[0]  # X, the newest
    for who in (agent, executive, stranger):
        assert who.patch(f"/leads/{lead['id']}", json={"status": "hold"}).status_code == 404
        assert who.get(f"/leads/{lead['id']}").status_code == 404
    # A link to one lead opens only for a person who sees it in the list.
    assert owner.get(f"/leads/{lead['id']}").json() == lead
    assert other_agent.get(f"/leads/{lead['id']}").json() == lead
    assert client().get(f"/leads/{lead['id']}").status_code == 401
    assert owner.get(f"/leads/{uuid4()}").status_code == 404
    assert owner.get("/leads/not-an-id").status_code == 400


def test_without_the_checkbox_nothing_is_saved():
    owner = business_owner()
    form = {key: value for key, value in FORM.items() if key != "agreed"}
    refused = client().post("/leads", json={**form, "ref": my_id(owner)})
    assert (refused.status_code, "contact you" in refused.json()["message"]) == (400, True)
    assert names(owner) == set()


def test_a_lead_shows_what_the_buyer_opened():
    owner = business_owner()
    agent = member(owner, "agent", "agent@example.com")
    buyer = str(uuid4())

    def look(ref, **change):
        body = {"home_id": "flat-london", "ref": ref, "visitor_id": buyer, "visit_id": str(uuid4()), **change}
        assert client().post("/events", json=body).status_code == 202

    look(my_id(agent), rooms=["Kitchen", "Kitchen", "Hall"], clicks=["vastu"], actions=["whatsapp"])
    look(my_id(agent), home_id="bungalow-ahmedabad", rooms=["Garden"])  # Another home is another story.
    look(my_id(owner), rooms=["Balcony"])  # The link of the owner: the agent may not see this visit.
    send(my_id(agent), visitor_id=buyer)
    send(my_id(agent), name="Silent", email="silent@example.com")

    def looked(who):
        return {lead["name"]: lead["looked"] for lead in who.get("/leads").json()}

    kitchen = {"kind": "room", "name": "Kitchen", "clicks": 2}
    mine = looked(agent)
    assert mine["Priya"][0] == kitchen and {item["name"] for item in mine["Priya"]} == {"Kitchen", "Hall", "vastu"}
    assert mine["Silent"] is None  # This buyer did not agree to be counted.
    assert "Balcony" in {item["name"] for item in looked(owner)["Priya"]}
    lead = next(lead for lead in agent.get("/leads").json() if lead["name"] == "Priya")
    changed = agent.patch(f"/leads/{lead['id']}", json={"status": "hold"}).json()
    assert changed["looked"] == mine["Priya"]


def test_other_roles_see_no_leads():
    owner = business_owner()
    individual = client()
    signup(individual, "buyer@example.com")
    pending = business_owner("pending@example.com", decision=None)
    assert client().get("/leads").status_code == 401
    for who in (individual, admin_client(), pending, member(owner, "architect", "architect@example.com")):
        assert who.get("/leads").status_code == 403


def test_no_link_goes_to_the_owner_of_the_sample_homes(monkeypatch):
    owner = business_owner()
    monkeypatch.setattr(settings, "sample_homes_owner", "")
    assert ask(client()) == "closed"
    refused = send(email="nobody@example.com")  # No owner is set, so nobody would see it.
    assert (refused.status_code, "not saved" in refused.json()["message"]) == (400, True)
    monkeypatch.setattr(settings, "sample_homes_owner", "Owner@example.com")
    send()
    send("00000000-0000-4000-8000-000000000000", email="wrong-link@example.com")
    assert [lead["email"] for lead in owner.get("/leads").json()] == ["wrong-link@example.com", FORM["email"]]


def test_same_buyer_and_home_is_one_lead():
    owner = business_owner()
    agent = member(owner, "agent", "agent@example.com")
    assert send(my_id(agent), email=None).status_code == 201  # The email is optional.
    send(my_id(owner), email="PRIYA@example.com", phone="+91 98765 43210")
    send(my_id(owner), name="Someone else", email="new@example.com", phone="+919876543210")
    [lead] = owner.get("/leads").json()
    assert (lead["name"], lead["email"], lead["phone"]) == ("Priya", FORM["email"], "+919876543210")
    assert lead["owner"] == "Ravi"  # The first link stays.
    assert [item["note"] for item in lead["history"]] == ["Also gave: Someone else, new@example.com", None, None]
    send(my_id(owner), home_id="bungalow-ahmedabad")
    assert len(owner.get("/leads").json()) == 2


def test_two_sends_at_the_same_moment_make_one_lead():
    owner = business_owner()
    ref = my_id(owner)
    with ThreadPoolExecutor(8) as pool:
        assert {r.status_code for r in pool.map(lambda _: send(ref), range(8))} == {201}
    assert len(owner.get("/leads").json()) == 1


def test_status_rules():
    owner = business_owner()
    send(my_id(owner))
    url = f"/leads/{owner.get('/leads').json()[0]['id']}"
    for body in (
        {"status": "sold"},
        {"status": "call_again"},
        {"status": "call_again", "call_at": "2020-01-01T10:00:00Z"},
        {"status": "call_again", "call_at": "2099-01-01T10:00:00"},  # no time zone
        {"status": "call_again", "call_at": "9999-01-01T10:00:00Z"},
        {"status": "booked", "booked_on": "9999-01-01"},
        {"status": "booked"},
        {"status": "hold", "note": "x" * 501},
    ):
        assert owner.patch(url, json=body).status_code == 400, body
    soon = f"{datetime.now(timezone.utc) + timedelta(days=30):%Y-%m-%d}"
    change = {"status": "call_again", "call_at": f"{soon}T10:00:00+05:30"}
    call = owner.patch(url, json={**change, "note": "Ask"}).json()
    assert call["call_at"].startswith(f"{soon}T04:30:00")
    assert (call["history"][0]["note"], call["history"][0]["call_at"]) == ("Ask", call["call_at"])
    # The same again changes nothing, so the history gets no line. A note alone does.
    assert len(owner.patch(url, json=change).json()["history"]) == 2
    assert len(owner.patch(url, json={**change, "note": "No answer"}).json()["history"]) == 3
    booked = owner.patch(url, json={"status": "booked", "booked_on": soon}).json()
    assert (booked["status"], booked["call_at"], len(booked["history"])) == ("booked", None, 4)
    assert [(item["booked_on"], bool(item["call_at"])) for item in booked["history"]] == [
        (soon, False), (None, True), (None, True), (None, False),
    ]  # fmt: skip


def test_a_short_word_in_the_search_looks_only_at_the_names():
    owner = business_owner()
    ref = my_id(owner)
    for name, phone in (("Buyer one", "+919876543210"), ("Buyer 2", "+919123456780")):
        assert send(ref, name=name, phone=phone, email=None).status_code == 201
    assert [lead["name"] for lead in owner.get("/leads", params={"q": "buyer 2"}).json()] == ["Buyer 2"]


def test_only_a_role_that_can_create_a_booking_marks_a_lead_as_booked():
    owner = business_owner()
    executive = member(owner, "executive", "executive@example.com")
    agent = member(executive, "agent", "agent@example.com")
    send(my_id(agent))
    url = f"/leads/{agent.get('/leads').json()[0]['id']}"
    booked = {"status": "booked", "booked_on": "2026-12-30"}
    refused = agent.patch(url, json=booked)
    assert (refused.status_code, refused.json()["message"]) == (403, "Your role (Agent) cannot do this.")
    assert agent.get("/leads").json()[0]["status"] == "new"
    assert agent.patch(url, json={"status": "discussion"}).status_code == 200
    assert executive.patch(url, json=booked).status_code == 200
    # The lead is booked now, so the agent can add a note to it.
    assert agent.patch(url, json={**booked, "note": "Met them"}).status_code == 200
    # The history says who made each change. The buyer made the first one.
    with SessionLocal() as db:  # The helper gives everybody the same name.
        db.get_one(User, my_id(executive)).name = "Meera"
        db.commit()
    [lead] = executive.get("/leads").json()
    assert [item["by"] for item in lead["history"]] == ["Ravi", "Meera", "Ravi", None]


def test_the_team_of_a_home_cannot_send_a_lead_for_it():
    owner = business_owner()
    agent = member(owner, "agent", "agent@example.com")
    other = business_owner("other@example.com")
    ref = my_id(agent)
    assert [ask(who, ref=ref) for who in (client(), other, agent, owner)] == ["open", "open", "own", "own"]
    assert owner.post("/leads", json={**FORM, "ref": ref}).status_code == 400
    assert owner.get("/leads").json() == []
    assert other.post("/leads", json={**FORM, "ref": ref}).status_code == 201
    assert len(owner.get("/leads").json()) == 1


@pytest.mark.parametrize(
    ("typed", "saved"),
    [("+91 98765 43210", "+919876543210"), ("+44 (20) 7946 0555", "+442079460555"), ("+65 6123 4567", "+6561234567")],
)
def test_a_phone_number_of_any_country_is_saved_with_its_code(typed, saved):
    owner = business_owner()
    assert send(my_id(owner), phone=typed).status_code == 201
    assert owner.get("/leads").json()[0]["phone"] == saved


def test_the_search_finds_a_sample_home_by_its_name():
    owner = business_owner()
    assert send(my_id(owner)).status_code == 201
    name = SAMPLE_HOMES[owner.get("/leads").json()[0]["home_id"]]
    assert len(owner.get("/leads", params={"q": name}).json()) == 1
    assert owner.get("/leads", params={"q": "castle"}).json() == []
    # The API keeps a copy of the names, so it must be the same as the list of the web app.
    homes = (Path(__file__).parents[2] / "web/src/features/F4-F8/home.ts").read_text()
    assert dict(re.findall(r'^  id: "(.+)",\n(?:  .+\n)??  name: "(.+)",', homes, re.M)) == SAMPLE_HOMES


@pytest.mark.parametrize(
    ("typed", "found"),
    [("098765 43210", 1), ("0091 98765 43210", 1), ("+91 98765 43210", 1), ("432", 1), ("000", 0), ("098765 43211", 0)],
)
def test_the_search_finds_a_phone_number_with_a_zero_in_front(typed, found):
    owner = business_owner()
    assert send(my_id(owner), phone="+919876543210").status_code == 201
    assert len(owner.get("/leads", params={"q": typed}).json()) == found
