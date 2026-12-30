"""The staff of a business: the owner manages it, and the Room Tour 3D admin sees it."""

from uuid import uuid4

import pytest

from app.permissions import Action
from tests.access_helpers import Team, add_project, full_team, organization_id, refused, user_id
from tests.helpers import accept, admin_client, business_owner, client, invite, signup

OWNER_ONLY = "Nobody can change or remove the owner."
ADMIN_BY_OWNER = "Only the owner can add, change or remove an admin."
NOT_HERE = "This person is not in your business."


@pytest.fixture
def team() -> Team:
    return full_team()


def url(team: Team, who=None) -> str:
    base = f"/organizations/{organization_id(team.owner)}/members"
    return f"{base}/{user_id(who)}" if who else base


def by_email(people: list[dict]) -> dict[str, dict]:
    return {person["email"].split("@")[0]: person for person in people}


# --- What the pages show ---


def test_the_owner_sees_the_permissions_and_the_projects_of_each_person(team):
    add_project(team.owner, "Quay House", (team.maya, team.kim))
    add_project(team.tom, "Mill Court")
    people = by_email(team.owner.get(url(team)).json())

    assert people["architect"]["projects"] == ["Mill Court", "Quay House"]
    assert people["maya"]["projects"] == ["Quay House"]
    assert people["tom"]["projects"] == ["Mill Court"]
    assert people["leo"]["projects"] == []
    assert people["kim"]["actions"] == ["open_project", "share_link", "work_on_leads"]
    assert set(people["owner"]["actions"]) == {action.value for action in Action}


def test_an_executive_does_not_see_the_name_of_a_project_they_cannot_open(team):
    add_project(team.tom, "Mill Court", (team.kim,))
    assert by_email(team.maya.get(url(team)).json())["kim"]["projects"] == []


def test_the_owner_manages_everybody_and_an_admin_the_roles_that_an_admin_invites(team):
    def manageable(who) -> set[str]:
        return {name for name, person in by_email(who.get(url(team)).json()).items() if person["can_manage"]}

    assert manageable(team.owner) == {"admin2", "architect", "maya", "tom", "kim", "leo"}
    assert manageable(team.admin) == {"architect", "maya", "tom", "kim", "leo"}
    assert manageable(team.maya) == set()


def test_the_business_details(team):
    page = f"/organizations/{organization_id(team.owner)}"
    details = team.owner.get(page).json()
    assert (details["name"], details["city"], details["status"]) == ("Acme Homes", "Pune", "approved")
    assert details["owner_email"] == "owner@example.com"
    assert team.admin.get(page).status_code == 200
    assert team.kim.get(page).status_code == 403
    assert business_owner("other@example.com").get(page).status_code == 404


def test_the_twinnest_admin_sees_the_staff_of_a_business_but_no_projects(team):
    add_project(team.owner, "Quay House")
    page = f"/admin/businesses/{organization_id(team.owner)}"
    business = admin_client().get(page).json()

    assert (business["name"], business["owner_email"]) == ("Acme Homes", "owner@example.com")
    people = by_email(business["members"])
    assert len(people) == 7
    assert people["kim"]["role"] == "agent" and "share_link" in people["kim"]["actions"]
    assert "Quay House" not in str(business)

    assert client().get(page).status_code == 401
    assert team.owner.get(page).status_code == 403


def test_the_twinnest_admin_opens_a_business_that_waits_and_a_wrong_address():
    owner = business_owner(decision=None)
    admin = admin_client()
    assert len(admin.get(f"/admin/businesses/{organization_id(owner)}").json()["members"]) == 1
    refused(admin.get(f"/admin/businesses/{uuid4()}"), 404, "This business does not exist.")
    assert admin.get("/admin/businesses/1").status_code == 400


# --- Change a role ---


def test_a_new_role_works_at_once(team):
    add_project(team.owner, "Quay House")
    assert team.tom.get("/projects").json() == []
    assert team.owner.patch(url(team, team.tom), json={"role": "architect"}).status_code == 204
    assert team.tom.get("/auth/me").json()["role"] == "architect"
    assert len(team.tom.get("/projects").json()) == 1


@pytest.mark.parametrize("role", ["owner", "platform_admin", "buyer", "individual"])
def test_a_role_outside_the_staff_is_refused(team, role):
    message = "Choose admin, architect, executive or agent."
    refused(team.owner.patch(url(team, team.tom), json={"role": role}), 400, message)


@pytest.mark.parametrize("body", [{}, {"role": "boss"}, {"role": "agent", "name": "x"}])
def test_wrong_role_input(team, body):
    assert team.owner.patch(url(team, team.tom), json=body).status_code == 400


def test_a_lower_role_stops_the_invitations_it_may_not_make(team):
    admin_link, agent_link = (invite(team.admin, role).json()["id"] for role in ("architect", "agent"))
    team.owner.patch(url(team, team.admin), json={"role": "executive"})
    status = {row["id"]: row["status"] for row in team.owner.get("/invitations").json()}
    assert (status[admin_link], status[agent_link]) == ("revoked", "pending")


# --- Remove a person ---


def test_a_removed_person_loses_everything_of_the_business_at_once(team):
    add_project(team.owner, "Quay House", (team.kim,))
    assert team.owner.delete(url(team, team.kim)).status_code == 204

    assert "kim" not in by_email(team.owner.get(url(team)).json())
    me = team.kim.get("/auth/me").json()
    assert (me["role"], me["organization"]) == ("individual", None)
    assert team.kim.get("/projects").json() == []
    assert team.kim.get("/leads").status_code == 403


def test_a_removed_admin_cannot_come_back_with_a_link_they_made(team):
    token = invite(team.admin, "executive", "second@example.com").json()["token"]
    team.owner.delete(url(team, team.admin))
    assert accept(client(), token, "second@example.com").status_code == 410


def test_the_agents_of_a_removed_executive_stay(team):
    team.owner.delete(url(team, team.maya))
    people = by_email(team.owner.get(url(team)).json())
    assert {"kim", "leo"} <= set(people)
    assert people["kim"]["invited_by"] == "Ravi"


def test_a_lead_from_the_link_of_a_removed_person_reaches_the_owner(team):
    project = add_project(team.owner, "Quay House", (team.kim,))
    key = team.kim.post(f"/projects/{project}/share-links").json()["key"]
    team.owner.put(f"/projects/{project}/access", json={"access": "anyone"})
    team.owner.delete(url(team, team.kim))
    sent = client().post("/leads", json={"link": key, "name": "Buyer", "phone": "+91 99999 11111", "agreed": True})
    assert sent.status_code == 201
    assert [lead["name"] for lead in team.owner.get("/leads").json()] == ["Buyer"]


# --- Leave the business ---


def leave(team, who, business=None):
    return who.post(f"/organizations/{business or organization_id(team.owner)}/leave")


def test_a_person_leaves_and_works_alone_again(team):
    add_project(team.owner, "Quay House", (team.kim,))
    token = invite(team.admin, "executive", "second@example.com").json()["token"]
    for who in (team.kim, team.architect, team.maya, team.admin):
        assert who.post(f"/organizations/{organization_id(who)}/leave").status_code == 204
        me = who.get("/auth/me").json()
        assert (me["role"], me["organization"], me["organizations"]) == ("individual", None, [])
        assert who.get("/projects").json() == []
    assert set(by_email(team.owner.get(url(team)).json())) == {"owner", "tom", "leo"}
    # The same as after a removal: a link that they made does not work any more.
    assert accept(client(), token, "second@example.com").status_code == 410


def test_the_owner_and_a_stranger_cannot_leave(team):
    refused(leave(team, team.owner), 409, "The owner cannot leave the business.")
    other = business_owner("other@example.com")
    refused(leave(team, other), 404, "You are not in this business.")
    refused(leave(team, team.kim, uuid4()), 404, "You are not in this business.")
    assert leave(team, client(), organization_id(team.owner)).status_code == 401
    assert len(team.owner.get(url(team)).json()) == 7


def test_an_agent_leaves_only_one_of_two_businesses(team):
    other = business_owner("other@example.com")
    token = invite(other, "agent", "kim@example.com").json()["token"]
    assert team.kim.post("/invitations/join", json={"token": token}).status_code == 200
    assert leave(team, team.kim).status_code == 204
    me = team.kim.get("/auth/me").json()
    assert (me["role"], [one["id"] for one in me["organizations"]]) == ("agent", [organization_id(other)])


# --- Who can do it ---


def test_nobody_changes_or_removes_the_owner(team):
    refused(team.owner.patch(url(team, team.owner), json={"role": "agent"}), 409, OWNER_ONLY)
    refused(team.owner.delete(url(team, team.owner)), 409, OWNER_ONLY)


def test_an_admin_changes_and_removes_the_people_below(team):
    assert team.admin.patch(url(team, team.tom), json={"role": "architect"}).status_code == 204
    assert team.tom.get("/auth/me").json()["role"] == "architect"
    assert team.admin.delete(url(team, team.kim)).status_code == 204
    assert team.kim.get("/auth/me").json()["role"] == "individual"


def test_an_admin_does_not_touch_the_owner_or_an_admin(team):
    team.owner.patch(url(team, team.tom), json={"role": "admin"})
    for admin in (team.tom, team.admin):  # A different admin, and the same person.
        refused(team.admin.patch(url(team, admin), json={"role": "agent"}), 403, ADMIN_BY_OWNER)
        refused(team.admin.delete(url(team, admin)), 403, ADMIN_BY_OWNER)
        assert admin.get("/auth/me").json()["role"] == "admin"
    refused(team.admin.delete(url(team, team.owner)), 409, OWNER_ONLY)


def test_an_admin_makes_nobody_an_admin(team):
    refused(team.admin.patch(url(team, team.tom), json={"role": "admin"}), 403, ADMIN_BY_OWNER)
    assert team.tom.get("/auth/me").json()["role"] == "executive"


@pytest.mark.parametrize("name", ["architect", "maya", "kim"])
def test_the_other_roles_do_not_change_the_staff(team, name):
    who = getattr(team, name)
    assert who.patch(url(team, team.tom), json={"role": "agent"}).status_code == 403
    assert who.delete(url(team, team.tom)).status_code == 403


def test_a_person_of_a_different_business_is_not_found(team):
    other = business_owner("other@example.com")
    individual = client()
    signup(individual, "person@example.com")
    for who in (other, individual):
        refused(team.owner.patch(url(team, who), json={"role": "agent"}), 404, NOT_HERE)
        refused(team.owner.delete(url(team, who)), 404, NOT_HERE)
    assert other.delete(url(team, team.tom)).status_code == 404
    assert admin_client().delete(url(team, team.tom)).status_code == 404
