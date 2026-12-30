"""F13: what counts, what does not, and who sees the numbers."""

from datetime import timedelta
from uuid import uuid4

import pytest
from sqlalchemy import update

from app.db import SessionLocal
from app.models import Event, Plan, now
from tests.access_helpers import add_project, full_team
from tests.helpers import business_owner, client, member, signup


def my_id(who) -> str:
    return who.get("/auth/me").json()["id"]


def visit(ref, who=None, **change):
    ids = {"visitor_id": str(uuid4()), "visit_id": str(uuid4())}
    return (who or client()).post("/events", json={"home_id": "flat-london", "ref": ref, **ids, **change})


def numbers(who, days=7, **filters) -> dict:
    since = (now() - timedelta(days=days)).isoformat()
    response = who.get("/activity", params={"since": since, **filters})
    assert response.status_code == 200, response.text
    return response.json()


def counts(who, days=7, **filters):
    result = numbers(who, days, **filters)
    return result["visitors"], result["link_opens"], sum(f["clicks"] for f in result["features"])


def test_a_refresh_is_not_a_new_visit_but_every_click_counts():
    owner = business_owner()
    same = {"visitor_id": str(uuid4()), "visit_id": str(uuid4())}
    assert visit(my_id(owner), **same, clicks=["sunlight"] * 5).status_code == 202
    visit(my_id(owner), **same)  # refresh
    visit(my_id(owner), **same, clicks=["sunlight", "furniture"])
    assert counts(owner) == (1, 1, 7)
    visit(my_id(owner), **{**same, "visit_id": str(uuid4())})  # another day
    assert counts(owner) == (1, 2, 7)
    assert numbers(owner)["features"] == [{"id": "sunlight", "clicks": 6}, {"id": "furniture", "clicks": 1}]


def test_each_role_sees_only_its_numbers():
    owner = business_owner()
    executive = member(owner, "executive", "executive@example.com")
    agent = member(executive, "agent", "agent@example.com")
    stranger = business_owner("stranger@example.com")
    for who in (owner, executive, agent):
        visit(my_id(who), clicks=["colours"])
    assert counts(owner) == (3, 3, 3)
    assert counts(executive) == (2, 2, 2)
    assert counts(agent) == (1, 1, 1)
    assert counts(stranger) == (0, 0, 0)
    individual = client()
    signup(individual, "buyer@example.com")
    for who in (individual, member(owner, "architect", "architect@example.com")):
        assert who.get("/activity", params={"since": now().isoformat()}).status_code == 403
    assert client().get("/activity", params={"since": now().isoformat()}).status_code == 401


def test_the_team_does_not_count():
    owner = business_owner()
    agent = member(owner, "agent", "agent@example.com")
    visit(my_id(agent), who=owner, clicks=["sunlight"])
    visit(my_id(agent), who=agent)
    assert counts(owner) == (0, 0, 0)
    visit(my_id(agent), who=business_owner("stranger@example.com"))
    assert counts(owner) == (1, 1, 0)


def test_only_a_lead_has_a_name():
    owner = business_owner()
    buyer, other = str(uuid4()), str(uuid4())
    visit(my_id(owner), visitor_id=buyer, clicks=["vastu", "vastu", "weather"])
    visit(my_id(owner), visitor_id=other)
    form = {"home_id": "flat-london", "name": "Priya", "phone": "+919876543210", "agreed": True}
    client().post("/leads", json={**form, "ref": my_id(owner), "visitor_id": buyer})
    result = numbers(owner)
    first, second = result["most_active"]
    assert (first["name"], first["clicks"], first["call"], first["likes_first"]) == ("Priya", 3, "asked", True)
    assert first["looked"][0] == {"kind": "feature", "name": "vastu", "clicks": 2}
    assert (second["name"], second["looked"], second["likes_first"], second["call"]) == (None, [], False, "none")
    assert result["interested"] == 1
    assert buyer not in str(result) and other not in str(result)


def test_periods():
    owner = business_owner()
    visit(my_id(owner), clicks=["sunlight"])
    with SessionLocal() as db:
        db.execute(update(Event).values(created_at=now() - timedelta(days=10)))
        db.commit()
    assert counts(owner) == (0, 0, 0)
    assert counts(owner, 30) == (1, 1, 1)
    for wrong in ({}, {"since": "x"}, {"since": "2026-12-25T00:00:00"}, {"home_id": "../x"}, {"member_id": "x"}):
        params = {"since": now().isoformat(), **wrong} if wrong else {}
        assert owner.get("/activity", params=params).status_code == 400, wrong


def test_filters():
    owner = business_owner()
    agent = member(owner, "agent", "agent@example.com")
    stranger = business_owner("stranger@example.com")
    visit(my_id(owner), clicks=["sunlight"])
    visit(my_id(agent), clicks=["vastu", "vastu"])
    visit(my_id(agent), home_id="bungalow-ahmedabad")
    form = {"name": "Priya", "phone": "+919876543210", "home_id": "bungalow-ahmedabad", "agreed": True}
    client().post("/leads", json={**form, "ref": my_id(agent)})

    assert counts(owner, home_id="flat-london") == (2, 2, 3)
    assert counts(owner, member_id=my_id(agent)) == (2, 2, 2)
    assert counts(owner, home_id="flat-london", member_id=my_id(agent)) == (1, 1, 2)
    assert numbers(owner, home_id="flat-london")["interested"] == 0
    result = numbers(owner, home_id="bungalow-ahmedabad")
    assert result["interested"] == 1
    assert [home["id"] for home in result["homes"]] == ["bungalow-ahmedabad", "flat-london"]  # All choices stay.
    assert {person["id"] for person in result["people"]} == {my_id(owner), my_id(agent)}
    assert [person["id"] for person in numbers(agent)["people"]] == [my_id(agent)]
    # A filter never opens the numbers of another person or business.
    assert counts(agent, member_id=my_id(owner)) == (0, 0, 0)
    assert counts(stranger, member_id=my_id(agent)) == (0, 0, 0)


@pytest.mark.parametrize(
    "change",
    [
        {"clicks": ["<script>"]},
        {"clicks": ["sunlight"] * 51},
        {"visitor_id": "x"},
        {"home_id": "../x"},
        {"ref": "x"},
        {"name": "Priya"},
    ],
)
def test_wrong_events_are_refused(change):
    assert visit(change.pop("ref", None), **change).status_code == 400


def test_results_by_person():
    owner = business_owner()
    executive = member(owner, "executive", "executive@example.com")
    agent = member(executive, "agent", "agent@example.com")
    member(owner, "architect", "architect@example.com")
    stranger = business_owner("stranger@example.com")
    same = {"visitor_id": str(uuid4())}
    visit(my_id(agent), **same)
    visit(my_id(agent), **same)  # the same person comes back
    visit(my_id(owner))
    form = {"name": "Priya", "home_id": "flat-london", "ref": my_id(agent), "agreed": True}
    client().post("/leads", json={**form, "phone": "+919876543210"})
    client().post("/leads", json={**form, "phone": "+919876543211"})
    lead = agent.get("/leads").json()[0]
    assert owner.patch(f"/leads/{lead['id']}", json={"status": "booked", "booked_on": "2026-12-30"}).status_code == 200

    def results(who, **filters):
        keys = ("visitors", "opens", "interested", "booked")
        return [(r["id"], *(r[key] for key in keys)) for r in numbers(who, **filters)["results"]]

    of_agent = (my_id(agent), 1, 2, 2, 1)
    # Everybody who can share is in the list, also with zero. The architect is not.
    assert results(owner) == [of_agent, (my_id(owner), 1, 1, 0, 0), (my_id(executive), 0, 0, 0, 0)]
    assert results(executive) == [of_agent, (my_id(executive), 0, 0, 0, 0)]
    assert results(agent) == [of_agent]
    assert results(owner, member_id=my_id(agent)) == [of_agent]
    assert results(owner, home_id="bungalow-ahmedabad")[0][1:] == (0, 0, 0, 0)
    assert results(stranger) == [(my_id(stranger), 0, 0, 0, 0)]


def test_rooms_and_homes():
    owner = business_owner()
    visit(my_id(owner), rooms=["Kitchen", "Kitchen", "Bedroom 2", "पूजा कक्ष"], clicks=["vastu"])
    visit(my_id(owner), home_id="bungalow-ahmedabad", rooms=["Kitchen"])
    visit(my_id(owner), home_id="bungalow-ahmedabad")
    result = numbers(owner)
    assert result["rooms"][0] == {"name": "Kitchen", "clicks": 3}
    assert {room["name"] for room in result["rooms"]} == {"Kitchen", "Bedroom 2", "पूजा कक्ष"}
    assert result["top_homes"] == [
        {"id": "bungalow-ahmedabad", "name": None, "opens": 2},
        {"id": "flat-london", "name": None, "opens": 1},
    ]
    # A room is not a feature, but it counts in the total of the visitor.
    assert counts(owner) == (3, 3, 1)
    assert sum(v["clicks"] for v in result["most_active"]) == 1 + sum(r["clicks"] for r in result["rooms"])
    first = result["most_active"][0]
    assert first["clicks"] == max(v["clicks"] for v in result["most_active"])
    assert first["looked"][0] == {"kind": "room", "name": "Kitchen", "clicks": 2} and first["likes_first"]
    for wrong in (["<b>x</b>"], ["x" * 41], [""], [" Kitchen"], ["https://x.example"], ["Kitchen"] * 51):
        assert visit(my_id(owner), rooms=wrong).status_code == 400, wrong


@pytest.mark.parametrize(
    ("rooms", "likes"),
    [("K", False), ("KB", False), ("KK", True), ("KKB", True), ("KKBB", False), ("KKKBB", False), ("KKKKBB", True)],
)
def test_likes_most_needs_clearly_more_clicks(rooms, likes):
    owner = business_owner()
    visit(my_id(owner), rooms=list(rooms))
    [visitor] = numbers(owner)["most_active"]
    assert visitor["likes_first"] is likes


def test_buttons_of_the_share_page():
    owner = business_owner()
    visit(my_id(owner), actions=["whatsapp", "copy_link", "whatsapp"], clicks=["vastu"])
    visit(my_id(owner), actions=["pictures"])
    result = numbers(owner)
    assert result["actions"][0] == {"id": "whatsapp", "clicks": 2}
    assert {a["id"] for a in result["actions"]} == {"whatsapp", "copy_link", "pictures"}
    # They count for the visitor, but they are not features, and nobody "likes" a button most.
    assert counts(owner) == (2, 2, 1) and result["rooms"] == []
    vastu = {"kind": "feature", "name": "vastu", "clicks": 1}
    assert [(v["clicks"], v["looked"]) for v in result["most_active"]] == [(4, [vastu]), (1, [])]
    for wrong in (["buy"], ["whatsapp"] * 51):
        assert visit(my_id(owner), actions=wrong).status_code == 400, wrong


def test_floor_view_area_and_clips():
    owner = business_owner()
    visit(my_id(owner), clicks=["floor_view", "area", "floor_view"], actions=["clip"])
    result = numbers(owner)
    assert result["features"] == [{"id": "floor_view", "clicks": 2}, {"id": "area", "clicks": 1}]
    assert result["actions"] == [{"id": "clip", "clicks": 1}]
    [visitor] = result["most_active"]
    assert (visitor["clicks"], visitor["looked"][0]["name"]) == (4, "floor_view")


def share(who, project: str, access: str, owner) -> str:
    assert owner.put(f"/projects/{project}/access", json={"access": access}).status_code == 200
    return who.post(f"/projects/{project}/share-links").json()["key"]


def open_shared(link: str, who=None, **change):
    ids = {"visitor_id": str(uuid4()), "visit_id": str(uuid4())}
    return (who or client()).post("/events", json={"link": link, **ids, **change})


def test_a_share_link_gives_the_visit_and_the_lead_to_the_sender():
    team = full_team()
    project = add_project(team.owner, people=(team.kim,))
    link = share(team.kim, project, "anyone", team.owner)
    same = {"visitor_id": str(uuid4()), "visit_id": str(uuid4())}
    for _ in range(2):  # the second one is a refresh
        assert open_shared(link, **same, rooms=["Kitchen"]).status_code == 202
    assert open_shared(link, who=team.leo).status_code == 202  # the team does not count
    form = {"link": link, "name": "Priya", "phone": "+919876543210", "agreed": True}
    assert client().post("/leads", json={**form, "visitor_id": same["visitor_id"]}).status_code == 201

    for who in (team.kim, team.maya, team.owner):
        result = numbers(who, home_id=project)
        assert (result["visitors"], result["link_opens"], result["interested"]) == (1, 1, 1)
        assert result["rooms"] == [{"name": "Kitchen", "clicks": 2}]
        assert result["homes"] == [{"id": project, "name": "Canary View"}]
        assert result["top_homes"] == [{"id": project, "name": "Canary View", "opens": 1}]
        assert (result["most_active"][0]["name"], result["most_active"][0]["home_name"]) == ("Priya", "Canary View")
        lead = who.get("/leads").json()[0]
        assert (lead["home_name"], lead["home_id"]) == ("Canary View", project)
    changed = team.kim.patch(f"/leads/{lead['id']}", json={"status": "hold"})
    assert changed.json()["home_name"] == "Canary View"
    assert counts(team.leo) == (0, 0, 0)
    assert team.leo.get("/leads").json() == []


def add_plan(who, project: str, name: str) -> str:
    with SessionLocal() as db:
        plan = Plan(user_id=my_id(who), name=name, project_id=project, file_kind="png", file_hash="x")
        db.add(plan)
        db.commit()
        return plan.id


def test_each_unit_counts_one_time_for_each_visit():
    team = full_team()
    project = add_project(team.owner, people=(team.kim, team.leo))
    small, large = add_plan(team.owner, project, "Flat 101"), add_plan(team.owner, project, "Flat 102")
    other = add_plan(team.owner, add_project(team.owner, "Other"), "Flat 900")
    kim, leo = (share(who, project, "anyone", team.owner) for who in (team.kim, team.leo))
    same = {"visitor_id": str(uuid4()), "visit_id": str(uuid4())}
    assert open_shared(kim, **same, plans=[small]).status_code == 202
    open_shared(kim, **same, plans=[large, small])  # changes the unit, and goes back
    open_shared(leo, plans=[large])
    open_shared(kim, who=team.maya, plans=[large])  # the team does not count
    # A plan of another project, or one that does not exist, counts nothing.
    assert open_shared(kim, **same, plans=[other, str(uuid4())]).status_code == 202

    def units(who, **filters):
        return [(unit["name"], unit["home_name"], unit["opens"]) for unit in numbers(who, **filters)["top_units"]]

    assert units(team.owner) == [("Flat 102", "Canary View", 2), ("Flat 101", "Canary View", 1)]
    assert units(team.kim) == [("Flat 101", "Canary View", 1), ("Flat 102", "Canary View", 1)]
    assert units(team.leo) == [("Flat 102", "Canary View", 1)]
    assert units(business_owner("stranger@example.com")) == []
    # A view of a unit is not a visit and not a click.
    result = numbers(team.owner)
    assert (result["visitors"], result["link_opens"], result["features"]) == (2, 2, [])
    assert [visitor["clicks"] for visitor in result["most_active"]] == [0, 0]
    for wrong in (["x"], [small] * 51):
        assert open_shared(kim, plans=wrong).status_code == 400


def test_a_buyer_who_accepts_cookies_after_the_form_is_connected():
    team = full_team()
    project = add_project(team.owner, people=(team.kim,))
    link = share(team.kim, project, "anyone", team.owner)
    form = {"link": link, "name": "Priya", "phone": "+919876543210", "agreed": True}
    asked = client().post("/leads", json=form).json()["request_id"]
    buyer = str(uuid4())
    seen = {"link": link, "visitor_id": buyer, "visit_id": str(uuid4()), "rooms": ["Kitchen"]}
    assert client().post("/events", json=seen).status_code == 202
    assert numbers(team.owner, home_id=project)["most_active"][0]["name"] != "Priya"

    def connect(request_id: str, visitor_id: str) -> dict:
        answer = client().post("/leads/visitor", json={"request_id": request_id, "visitor_id": visitor_id})
        assert answer.status_code == 200
        return answer.json()

    lead = team.owner.get("/leads").json()[0]
    # The answer is the same for a wrong ID, and the ID of a lead does not work.
    assert connect(str(uuid4()), buyer) == connect(lead["id"], buyer) == {"status": "received"}
    assert team.owner.get("/leads").json()[0]["looked"] is None

    connect(asked, buyer)
    connect(asked, str(uuid4()))  # A known visitor stays.
    assert numbers(team.owner, home_id=project)["most_active"][0]["name"] == "Priya"
    assert team.owner.get("/leads").json()[0]["looked"][0]["clicks"] == 1
    assert client().post("/leads/visitor", json={"request_id": "x", "visitor_id": buyer}).status_code == 400


def test_a_closed_or_wrong_link_counts_nothing():
    team = full_team()
    project = add_project(team.owner)
    link = share(team.owner, project, "private", team.owner)
    form = {"name": "Priya", "phone": "+919876543210", "agreed": True}
    for key, status in ((link, 403), ("RAV-AAAA.wrong", 404)):
        assert open_shared(key).status_code == status
        assert client().post("/leads", json={**form, "link": key}).status_code == status
    # The ID of a project is not a way around its link, and a request names one home only.
    ref = my_id(team.owner)
    for wrong in ({"home_id": project}, {"link": link, "home_id": "flat-london"}, {"link": link, "ref": ref}, {}):
        assert client().post("/leads", json={**form, **wrong}).status_code == 400
    assert counts(team.owner) == (0, 0, 0)


def test_the_home_of_an_individual_has_no_team_to_count_for():
    ida = client()
    signup(ida, "ida@example.com")
    link = share(ida, add_project(ida), "anyone", ida)
    assert open_shared(link).status_code == 202
    form = {"link": link, "name": "Priya", "phone": "+919876543210", "agreed": True}
    assert client().post("/leads", json=form).status_code == 400
    with SessionLocal() as db:
        assert db.query(Event).count() == 0


def test_interested_is_the_number_of_leads_for_each_role():
    """BUG report of F19: Activity said 6 and Leads 5. Both pages must always count the same people."""
    owner = business_owner()
    admin = member(owner, "admin", "second@example.com")
    executive = member(owner, "executive", "executive@example.com")
    agent = member(executive, "agent", "agent@example.com")

    def ask(ref, home, phone):
        body = {"home_id": home, "ref": my_id(ref), "name": "Priya", "phone": phone, "agreed": True}
        assert client().post("/leads", json=body).status_code == 201

    ask(agent, "flat-london", "+919876543210")
    ask(agent, "flat-london", "+919876543210")  # the same buyer asks again
    ask(agent, "bungalow-ahmedabad", "+919876543210")  # and for a second home
    ask(executive, "flat-london", "+919876543211")
    ask(owner, "flat-london", "+919876543212")
    lead = owner.get("/leads").json()[0]["id"]
    assert owner.patch(f"/leads/{lead}", json={"status": "hold"}).status_code == 200
    for who, expected in ((owner, 4), (admin, 4), (executive, 3), (agent, 2)):
        result, leads = numbers(who), who.get("/leads", params={"page": 1})
        assert result["interested"] == expected == int(leads.headers["X-Total-Count"])
        assert sum(person["interested"] for person in result["results"]) == expected
