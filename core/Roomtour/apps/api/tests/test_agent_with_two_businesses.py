"""An agent works for more than one builder with one account. All other roles stay in one business."""

from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Membership
from tests.access_helpers import add_project, organization_id, refused, user_id
from tests.helpers import BUSINESS, business_owner, client, decide, admin_client, invite, join, login, lookup, member, signup
from tests.test_leads import names, send

AGENT = "agent@example.com"
OTHER = "You are in another business already. Only an agent can work for more than one."


def owner_of(name: str, email: str):
    owner = client()
    made = signup(owner, email, "business", business={**BUSINESS, "name": name}).json()
    assert decide(admin_client(), made["organization"]["id"], "approve").status_code == 200
    return owner


@pytest.fixture
def two():
    """Builder A, builder B, and an agent of both."""
    a, b = owner_of("Builder A", "a@example.com"), owner_of("Builder B", "b@example.com")
    agent = member(a, "agent", AGENT)
    token = invite(b, "agent", AGENT).json()["token"]
    assert lookup(client(), token).json()["has_account"] is True
    assert join(agent, token).status_code == 200
    return a, b, agent


def staff(owner) -> set[str]:
    people = owner.get(f"/organizations/{organization_id(owner)}/members").json()
    return {person["email"] for person in people}


def test_the_agent_sees_the_projects_of_both_with_the_name_of_the_builder(two):
    a, b, agent = two
    add_project(a, "Quay House", (agent,))
    add_project(b, "Mill Court", (agent,))
    add_project(b, "Secret Court")
    me = agent.get("/auth/me").json()
    assert (me["role"], [business["name"] for business in me["organizations"]]) == ("agent", ["Builder A", "Builder B"])
    projects = {project["name"]: project["organization_name"] for project in agent.get("/projects").json()}
    assert projects == {"Quay House": "Builder A", "Mill Court": "Builder B"}


def test_a_builder_never_sees_the_projects_the_leads_or_the_work_of_the_other(two):
    a, b, agent = two
    project_a, project_b = add_project(a, "Quay House", (agent,)), add_project(b, "Mill Court", (agent,))
    for project, buyer in ((project_a, "Ana"), (project_b, "Ben")):
        key = agent.post(f"/projects/{project}/share-links").json()["key"]
        owner = a if project == project_a else b
        assert owner.put(f"/projects/{project}/access", json={"access": "anyone"}).status_code == 200
        assert send(home_id=None, link=key, name=buyer, email=f"{buyer}@example.com").status_code == 201

    assert (names(agent), names(a), names(b)) == ({"Ana", "Ben"}, {"Ana"}, {"Ben"})
    leads = {lead["name"]: (lead["business"], lead["home_name"]) for lead in agent.get("/leads").json()}
    assert leads == {"Ana": ("Builder A", "Quay House"), "Ben": ("Builder B", "Mill Court")}
    assert [project["name"] for project in a.get("/projects").json()] == ["Quay House"]

    # Also not in the team page of the other builder.
    [person] = [p for p in a.get(f"/organizations/{organization_id(a)}/members").json() if p["email"] == AGENT]
    assert person["projects"] == ["Quay House"]
    assert "Builder B" not in str(person) and "Mill Court" not in str(person)
    since = {"since": "2020-01-01T00:00:00Z"}
    assert "Mill Court" not in a.get("/activity", params=since).text
    assert "Ben" not in a.get("/activity", params=since).text

    # And no builder can change a lead of the other.
    [lead_b] = b.get("/leads").json()
    assert a.patch(f"/leads/{lead_b['id']}", json={"status": "hold"}).status_code == 404


def test_the_codes_of_the_agent_are_different_for_each_builder(two):
    a, b, agent = two
    codes = {
        agent.post(f"/projects/{add_project(owner, people=(agent,))}/share-links").json()["referral_code"]
        for owner in (a, b)
    }
    assert len(codes) == 2


def test_a_removal_from_one_business_keeps_the_other(two):
    a, b, agent = two
    add_project(a, "Quay House", (agent,))
    add_project(b, "Mill Court", (agent,))
    assert a.delete(f"/organizations/{organization_id(a)}/members/{user_id(agent)}").status_code == 204
    assert AGENT not in staff(a) and AGENT in staff(b)
    assert [project["name"] for project in agent.get("/projects").json()] == ["Mill Court"]
    assert agent.get("/auth/me").json()["organization"]["name"] == "Builder B"


def test_an_agent_of_two_businesses_cannot_get_a_different_role(two):
    a, _, agent = two
    url = f"/organizations/{organization_id(a)}/members/{user_id(agent)}"
    refused(a.patch(url, json={"role": "executive"}), 409, "This person can only be an agent.")
    assert a.patch(url, json={"role": "agent"}).status_code == 204


@pytest.mark.parametrize("first, second", [("agent", "executive"), ("executive", "agent"), ("admin", "admin")])
def test_all_other_roles_stay_in_one_business(first, second):
    a, b = owner_of("Builder A", "a@example.com"), owner_of("Builder B", "b@example.com")
    person = member(a, first, "p@example.com")
    # Builder B gets no hint that this person works for somebody else.
    invitation = invite(b, second, "p@example.com")
    assert invitation.status_code == 201
    refused(join(person, invitation.json()["token"]), 409, OTHER)
    assert staff(b) == {"b@example.com"}


def test_an_owner_cannot_join_another_business():
    a, b = owner_of("Builder A", "a@example.com"), owner_of("Builder B", "b@example.com")
    refused(join(a, invite(b, "agent", "a@example.com").json()["token"]), 409, OTHER)


def test_a_removed_person_can_come_back():
    a = owner_of("Builder A", "a@example.com")
    person = member(a, "executive", "p@example.com")
    a.delete(f"/organizations/{organization_id(a)}/members/{user_id(person)}")
    assert join(person, invite(a, "architect", "p@example.com").json()["token"]).json()["role"] == "architect"


def test_a_link_is_only_for_its_email_and_works_one_time():
    a = owner_of("Builder A", "a@example.com")
    right, wrong = client(), client()
    signup(right, "right@example.com")
    signup(wrong, "wrong@example.com")
    token = invite(a, "agent", "right@example.com").json()["token"]
    refused(join(wrong, token), 403, "Sign in with the email address that this invitation was made for.")
    assert join(client(), token).status_code == 401
    assert join(right, token).status_code == 200
    assert join(right, token).status_code == 410
    refused(invite(a, "agent", "right@example.com"), 409, "This person is in your team already.")


def test_the_twinnest_admin_cannot_join():
    a = owner_of("Builder A", "a@example.com")
    token = invite(a, "agent", "admin@example.com").json()["token"]
    refused(join(admin_client(), token), 403, "The Room Tour 3D admin cannot join a business.")


def test_a_new_role_and_a_second_business_at_the_same_time_do_not_mix():
    a, b = owner_of("Builder A", "a@example.com"), owner_of("Builder B", "b@example.com")
    url = f"/organizations/{organization_id(a)}/members"
    for turn in range(5):
        email = f"race{turn}@example.com"
        person = member(a, "agent", email)
        token = invite(b, "agent", email).json()["token"]
        path = f"{url}/{user_id(person)}"
        with ThreadPoolExecutor(2) as pool:
            role = pool.submit(a.patch, path, json={"role": "executive"})
            second = pool.submit(join, person, token)
        assert sorted([role.result().status_code, second.result().status_code]) in ([200, 409], [204, 409])
        with SessionLocal() as db:
            roles = db.scalars(select(Membership.role).where(Membership.user_id == user_id(person))).all()
        assert sorted(roles) in (["agent", "agent"], ["executive"])
    assert login(client(), "race0@example.com").status_code == 200
