"""Create, open, change and delete a project, and the plans in it. Also rename and delete a plan."""

from pathlib import Path

import pytest

from app.config import settings
from tests.access_helpers import add_project, full_team
from tests.test_plans import added, ai, asha  # noqa: F401  (fixtures)


def make(who, name="Canary View", address="") -> dict:
    response = who.post("/projects", json={"name": name, "address": address})
    assert response.status_code == 201, response.text
    return response.json()


def test_an_individual_creates_changes_and_deletes_a_project(asha):
    project = make(asha, "  My   flat ")
    assert project["name"] == "My flat" and project["address"] == ""
    assert [p["id"] for p in asha.get("/projects").json()] == [project["id"]]

    changed = asha.put(f"/projects/{project['id']}", json={"name": "Flat 3B", "address": "Pune"})
    assert changed.status_code == 200 and changed.json()["address"] == "Pune"

    assert asha.delete(f"/projects/{project['id']}").status_code == 204
    assert asha.get("/projects").json() == []
    assert asha.get(f"/projects/{project['id']}").status_code == 404


def test_wrong_input_is_refused(asha):
    assert asha.post("/projects", json={"name": ""}).status_code == 400
    assert asha.post("/projects", json={"name": "   "}).status_code == 400
    assert asha.post("/projects", json={"name": "x" * 101}).status_code == 400
    assert asha.post("/projects", json={"name": "A", "price": 1}).status_code == 400


def test_a_plan_joins_a_project_and_leaves_it(asha):
    project = make(asha)
    plan = added(asha)
    assert plan["projectId"] is None

    moved = asha.patch(f"/plans/{plan['id']}", json={"projectId": project["id"]})
    assert moved.status_code == 200 and moved.json()["projectId"] == project["id"]
    opened = asha.get(f"/projects/{project['id']}").json()
    assert [p["id"] for p in opened["plans"]] == [plan["id"]]

    # Deleting the project keeps the plan.
    assert asha.delete(f"/projects/{project['id']}").status_code == 204
    assert asha.get(f"/plans/{plan['id']}").json()["projectId"] is None


def test_a_plan_can_be_added_straight_into_a_project(asha):
    project = make(asha)
    from tests.test_plans import pdf

    response = asha.post(
        "/plans", data={"name": "Tower A", "projectId": project["id"]}, files={"file": ("plan.pdf", pdf())}
    )
    assert response.status_code == 202 and response.json()["projectId"] == project["id"]


def test_a_plan_cannot_join_the_project_of_somebody_else(asha):
    team = full_team()
    theirs = make(team.architect)
    plan = added(asha)
    response = asha.patch(f"/plans/{plan['id']}", json={"projectId": theirs["id"]})
    assert response.status_code == 404


def test_rename_and_delete_a_plan(asha):
    plan = added(asha)
    renamed = asha.patch(f"/plans/{plan['id']}", json={"name": " Block  A "})
    assert renamed.status_code == 200 and renamed.json()["name"] == "Block A"
    assert asha.patch(f"/plans/{plan['id']}", json={"name": ""}).status_code == 400

    folder = Path(settings.files_dir) / "plans" / plan["id"]
    assert folder.exists()
    assert asha.delete(f"/plans/{plan['id']}").status_code == 204
    assert not folder.exists()
    assert asha.get(f"/plans/{plan['id']}").status_code == 404
    assert asha.delete(f"/plans/{plan['id']}").status_code == 404


def test_roles_of_a_business():
    team = full_team()
    project = make(team.architect, "Canary View")
    # The whole business sees it; an agent cannot change it.
    assert project["id"] in [p["id"] for p in team.owner.get("/projects").json()]
    assert team.owner.put(f"/projects/{project['id']}", json={"name": "Canary"}).status_code == 200
    assert team.kim.post("/projects", json={"name": "Mine"}).status_code == 403


@pytest.mark.parametrize("who, status", [("owner", 204), ("admin", 204), ("architect", 403), ("maya", 403), ("kim", 403)])
def test_only_the_owner_and_an_admin_delete_a_project_of_a_business(who, status):
    team = full_team()
    # The architect made it, and the executive and the agent received it. It is still not theirs to delete.
    project = add_project(team.architect, people=(team.maya, team.kim))
    assert getattr(team, who).delete(f"/projects/{project}").status_code == status
    assert team.owner.get(f"/projects/{project}").status_code == (404 if status == 204 else 200)
