"""F12: which units a buyer can compare, behind one link and with an account."""

import pytest

from app.db import SessionLocal
from app.models import Membership
from app.project_models import OpenedLink, ProjectDetails, ProjectUnit
from tests.access_helpers import add_project, full_team, refused, user_id
from tests.helpers import business_owner, client, login, signup
from tests.test_share_links import PRIVATE, WRONG_LINK, add_plan, open_link, set_access, share

NO_UNIT = "We cannot find this unit."


@pytest.fixture
def team():
    return full_team()


@pytest.fixture
def buyer():
    who = client()
    assert signup(who, "asha@example.com").status_code == 201
    return who


def other_owner():
    """A second business."""
    owner = business_owner("other@example.com")
    with SessionLocal() as db:
        db.query(Membership).filter_by(user_id=user_id(owner)).one().organization.name = "Other Homes"
        db.commit()
    return owner


def open_project(owner, name: str, *people, access: str = "anyone") -> tuple[str, str]:
    """A project with one finished plan. Returns the ids of both."""
    project = add_project(owner, name=name, people=people)
    set_access(owner, project, access, *(["friend@example.com"] if access == "people" else []))
    return project, add_plan(owner, project, f"Plan of {name}")


def add_units(project: str, plan: str, *units: tuple) -> None:
    with SessionLocal() as db:
        db.add(ProjectDetails(project_id=project, property_type="flats", level="building", floors=12))
        db.add_all(
            ProjectUnit(project_id=project, plan_id=plan, number=number, floor=floor, mirrored=mirrored, price=price, currency=price and "INR")
            for number, floor, mirrored, price in units
        )  # fmt: skip
        db.commit()


def units_of(who, link: dict) -> dict:
    response = who.get(f"/shared/{link['key']}/units")
    assert response.status_code == 200, response.text
    return response.json()


def names(builder: dict) -> list[str]:
    return [building["name"] for building in builder["buildings"]]


def plan_of(who, link: dict, plan: str):
    return who.get(f"/shared/{link['key']}/plans/{plan}")


def test_the_units_of_one_building_with_no_account(team):
    project, plan = open_project(team.owner, "Canary View", team.kim)
    add_units(project, plan, ("1001", 10, False, None), ("102", 1, True, 7_500_000), ("101", 1, False, 7_000_000))
    loose = add_plan(team.owner, project, "Penthouse")
    add_plan(team.owner, project, "Not finished", status="check")
    link = share(team.kim, project)

    found = units_of(client(), link)

    assert found["name"] == "Acme Homes"
    [building] = found["buildings"]
    assert (building["name"], building["floors"], building["link"]) == ("Canary View", 12, link["key"])
    assert [(u["name"], u["floor"], u["mirrored"], u["price"]) for u in building["units"]] == [
        ("101", 1, False, 7_000_000),
        ("102", 1, True, 7_500_000),
        ("1001", 10, False, None),
        ("Penthouse", None, False, None),
    ]
    assert [u["plan_id"] for u in building["units"]] == [plan, plan, plan, loose]


def test_a_link_also_opens_the_open_projects_that_its_sender_has(team):
    first, _ = open_project(team.owner, "First", team.kim, team.maya)
    _, second_plan = open_project(team.owner, "Second", team.kim, team.maya)
    hidden = {
        "private": open_project(team.owner, "Private", team.kim, access="private")[1],
        "people": open_project(team.owner, "Some people", team.kim, access="people")[1],
        "not received": open_project(team.owner, "Not of Kim", team.maya)[1],
    }
    add_project(team.owner, name="No plan", people=(team.kim,))
    other_business = other_owner()
    hidden["other business"] = open_project(other_business, "Of a different builder")[1]
    link = share(team.kim, first)

    assert names(units_of(client(), link)) == ["First", "Second"]
    assert plan_of(client(), link, second_plan).json()["name"] == "Plan of Second"
    for plan in hidden.values():
        refused(plan_of(client(), link, plan), 404, NO_UNIT)
    # The executive received one more project.
    assert set(names(units_of(client(), share(team.maya, first)))) == {"First", "Second", "Not of Kim"}
    # The page of the link itself still shows only its own project.
    assert [plan["name"] for plan in open_link(client(), link).json()["plans"]] == ["Plan of First"]


def test_a_link_shows_only_its_own_project_after_the_sender_left(team):
    first, _ = open_project(team.owner, "First", team.kim)
    _, second_plan = open_project(team.owner, "Second", team.kim)
    link = share(team.kim, first)
    with SessionLocal() as db:
        db.query(Membership).filter_by(user_id=user_id(team.kim)).delete()
        db.commit()

    assert names(units_of(client(), link)) == ["First"]
    refused(plan_of(client(), link, second_plan), 404, NO_UNIT)


def test_a_person_who_works_alone_shares_only_one_project():
    alone = client()
    signup(alone, "alone@example.com")
    first, _ = open_project(alone, "My flat")
    _, second_plan = open_project(alone, "My other flat")
    link = share(alone, first)

    found = units_of(client(), link)
    assert (found["name"], names(found)) == (None, ["My flat"])
    refused(plan_of(client(), link, second_plan), 404, NO_UNIT)


def test_the_plan_of_a_unit_has_no_notes_and_no_unfinished_plan(team):
    project, plan = open_project(team.owner, "Canary View", team.kim)
    waiting = add_plan(team.owner, project, "Waiting", status="check")
    link = share(team.kim, project)

    home = plan_of(client(), link, plan).json()["home"]
    assert home["rooms"][0]["name"] == "Living" and home["rooms"][0]["note"] is None
    refused(plan_of(client(), link, waiting), 404, NO_UNIT)
    assert plan_of(client(), link, "not-an-id").status_code == 400


def test_a_closed_project_and_a_wrong_link_show_nothing(team, buyer):
    project, plan = open_project(team.owner, "Canary View", team.kim, access="private")
    link = share(team.kim, project)
    for path in (f"/shared/{link['key']}/units", f"/shared/{link['key']}/plans/{plan}"):
        refused(client().get(path), 403, PRIVATE)
    refused(buyer.put(f"/my-links/{link['key']}"), 403, PRIVATE)
    refused(client().get("/shared/wrong/units"), 404, WRONG_LINK)
    refused(buyer.put("/my-links/wrong"), 404, WRONG_LINK)


def test_the_account_finds_the_units_of_its_links_on_each_device(team, buyer):
    first, _ = open_project(team.owner, "First", team.kim, team.maya)
    second, _ = open_project(team.owner, "Second", team.maya)
    other_business = other_owner()
    third, _ = open_project(other_business, "Third")
    links = [share(team.kim, first), share(team.maya, second), share(other_business, third)]
    # The same link two times is one link.
    for link in [*links, links[0]]:
        assert buyer.put(f"/my-links/{link['key']}").status_code == 204

    phone = client()
    assert login(phone, "asha@example.com").status_code == 200
    found = phone.get("/my-links/units").json()

    # Never two builders in one group, and no building two times.
    groups = {builder["name"]: sorted(names(builder)) for builder in found}
    assert groups == {"Acme Homes": ["First", "Second"], "Other Homes": ["Third"]}
    assert found[0]["name"] == "Acme Homes"  # The last opened first.
    for builder in found:
        for building in builder["buildings"]:
            plan = building["units"][0]["plan_id"]
            assert plan_of(phone, {"key": building["link"]}, plan).status_code == 200


def test_a_project_goes_away_when_the_builder_closes_or_deletes_it(team, buyer):
    first, _ = open_project(team.owner, "First", team.kim)
    link = share(team.kim, first)
    buyer.put(f"/my-links/{link['key']}")
    set_access(team.owner, first, "private")
    assert buyer.get("/my-links/units").json() == []
    set_access(team.owner, first, "anyone")
    assert len(buyer.get("/my-links/units").json()) == 1
    assert team.owner.delete(f"/projects/{first}").status_code == 204
    assert buyer.get("/my-links/units").json() == []


def test_the_list_belongs_to_one_account(team, buyer):
    project, _ = open_project(team.owner, "First", team.kim)
    link = share(team.kim, project)
    buyer.put(f"/my-links/{link['key']}")
    other = client()
    signup(other, "ben@example.com")
    assert other.get("/my-links/units").json() == []
    for who in (client().get("/my-links/units"), client().put(f"/my-links/{link['key']}")):
        assert who.status_code == 401
    # The team tests its own link. That is not a home that they look for.
    assert team.kim.put(f"/my-links/{link['key']}").status_code == 204
    with SessionLocal() as db:
        assert db.query(OpenedLink).count() == 1
