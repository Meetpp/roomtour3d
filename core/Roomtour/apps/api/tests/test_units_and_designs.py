"""The answers of "Add a plan", the units of a project, and the saved design of a plan."""

import pytest

from tests.access_helpers import full_team
from tests.test_plans import added, ai, asha, pdf  # noqa: F401  (fixtures)
from tests.test_project_crud import make

DESIGN = {
    "wallColours": {"room-1:top": "#aabbcc"},
    "finishes": {"room-1": "wood"},
    "items": [
        {"id": "own-1", "type": "sofa", "name": "Sofa", "roomId": "room-1", "x": 1, "y": 1,
         "w": 2, "d": 0.9, "h": 0.8, "rot": 0, "added": True},
    ],
    "closed": [],
    "rooms": {"room-1": {"look": "warm", "feature": "top"}},
    "walls": {},
}  # fmt: skip


def plan_in(who, project, name="Tower A") -> str:
    data = {"name": name, "projectId": project["id"]}
    response = who.post("/plans", data=data, files={"file": ("plan.pdf", pdf())})
    assert response.status_code == 202, response.text
    return response.json()["id"]


def details(plan_id, **change) -> dict:
    return {"propertyType": "flats", "level": "floor", "floors": 8, "floor": 3, "unitsPerFloor": 4,
            "planId": plan_id, **change}  # fmt: skip


def building(plan_id, **change) -> dict:
    return {"propertyType": "flats", "level": "building", "floors": 3, "unitsPerFloor": 2, "planId": plan_id, **change}


def test_one_plan_makes_the_units_of_a_floor(asha):
    project = make(asha)
    url = f"/projects/{project['id']}"
    assert asha.get(f"{url}/units").json() == {"details": None, "units": []}

    body = details(plan_in(asha, project))
    first = asha.put(f"{url}/details", json=body)
    assert first.status_code == 200, first.text
    units = first.json()["units"]
    assert [(u["number"], u["floor"], u["mirrored"]) for u in units] == [
        ("301", 3, False), ("302", 3, True), ("303", 3, False), ("304", 3, True),
    ]  # fmt: skip
    # The same answers again make no second set.
    assert asha.put(f"{url}/details", json=body).json() == first.json()


def test_a_building_and_a_second_building(asha):
    project = make(asha)
    url = f"/projects/{project['id']}/details"
    units = asha.put(url, json=building(plan_in(asha, project))).json()["units"]
    assert [u["number"] for u in units] == ["G01", "G02", "101", "102", "201", "202"]
    both = asha.put(url, json=building(plan_in(asha, project, "Tower B"))).json()["units"]
    assert len(both) == 12 and "101-2" in [u["number"] for u in both]


def test_shops_take_the_ground_floor(asha):
    project = make(asha)
    url = f"/projects/{project['id']}/details"
    units = asha.put(url, json=building(plan_in(asha, project), propertyType="mixed")).json()["units"]
    assert {u["floor"] for u in units} == {1, 2}


@pytest.mark.parametrize(
    "change",
    [{"floor": 8}, {"floor": None}, {"unitsPerFloor": 13}, {"unitsPerFloor": None}, {"floors": 61},
     {"propertyType": "castle"}, {"price": 5}, {"planId": "no"}],
)  # fmt: skip
def test_wrong_answers_are_refused(asha, change):
    project = make(asha)
    body = details(plan_in(asha, project), **change)
    assert asha.put(f"/projects/{project['id']}/details", json=body).status_code == 400


def test_the_plan_must_be_in_the_project(asha):
    project, plan = make(asha), added(asha)
    assert asha.put(f"/projects/{project['id']}/details", json=details(plan["id"])).status_code == 404


def test_change_and_delete_a_unit(asha):
    project = make(asha)
    url = f"/projects/{project['id']}"
    units = asha.put(f"{url}/details", json=details(plan_in(asha, project))).json()["units"]
    one = f"{url}/units/{units[0]['id']}"
    assert asha.put(one, json={"number": " A  1 ", "floor": 2}).json()["units"][0]["number"] == "A 1"
    assert asha.put(one, json={"number": "302", "floor": 2}).status_code == 409
    assert asha.put(one, json={"number": " ", "floor": 2}).status_code == 400
    assert asha.put(one, json={"number": "A1", "floor": 8}).status_code == 400
    assert len(asha.delete(one).json()["units"]) == 3
    # A unit of a different project.
    other = make(asha, "Other")
    assert asha.delete(f"/projects/{other['id']}/units/{units[1]['id']}").status_code == 404


def test_the_architect_makes_units_but_sets_no_price():
    team = full_team()
    project = make(team.architect)
    url = f"/projects/{project['id']}"
    units = team.architect.put(f"{url}/details", json=details(plan_in(team.architect, project))).json()["units"]
    price = {"unitId": None, "price": 90000.5, "currency": "GBP"}
    assert team.architect.put(f"{url}/prices", json=price).status_code == 403
    all_units = team.owner.put(f"{url}/prices", json=price).json()["units"]
    assert {(u["price"], u["currency"]) for u in all_units} == {(90000.5, "GBP")}
    one = {"unitId": units[0]["id"], "price": None, "currency": "GBP"}
    prices = [u["price"] for u in team.owner.put(f"{url}/prices", json=one).json()["units"]]
    assert prices == [None, 90000.5, 90000.5, 90000.5]
    assert team.owner.put(f"{url}/prices", json={**price, "price": -1}).status_code == 400
    # An agent who did not receive the project.
    assert team.kim.get(f"{url}/units").status_code == 403
    assert team.kim.put(f"{url}/details", json=details(units[0]["planId"])).status_code == 403


def test_units_stay_without_the_plan_and_go_with_the_project(asha):
    project = make(asha)
    url = f"/projects/{project['id']}"
    plan_id = plan_in(asha, project)
    asha.put(f"{url}/details", json=details(plan_id))
    assert asha.delete(f"/plans/{plan_id}").status_code == 204
    assert {u["planId"] for u in asha.get(f"{url}/units").json()["units"]} == {None}
    assert asha.delete(url).status_code == 204


def test_the_business_saves_one_design():
    team = full_team()
    plan_id = plan_in(team.architect, make(team.architect))
    url = f"/plans/{plan_id}/design"
    assert team.owner.get(url).json() == {"design": None, "updatedAt": None}
    assert team.architect.put(url, json=DESIGN).status_code == 200
    # A different person of the business sees it, and can change it.
    assert team.maya.get(url).json()["design"] == DESIGN
    assert team.maya.put(url, json={**DESIGN, "items": []}).status_code == 200
    assert team.architect.get(url).json()["design"]["items"] == []
    assert team.kim.get(url).status_code == 403
    assert team.kim.put(url, json=DESIGN).status_code == 403
    assert team.architect.delete(f"/plans/{plan_id}").status_code == 204


def test_a_design_is_checked_and_private(asha):
    url = f"/plans/{added(asha)['id']}/design"
    assert asha.put(url, json={**DESIGN, "northDeg": 10}).status_code == 400
    assert asha.put(url, json={**DESIGN, "finishes": {"room-1": "gold"}}).status_code == 400
    assert full_team().architect.get(url).status_code == 404
