"""F19: who sees which project, and who changes the people and the access."""

import pytest

from tests.access_helpers import add_project, full_team, me, organization_id, refused, user_id
from tests.helpers import admin_client, business_owner, client, signup

NO_ACCESS = "You have no access to this project."
NOT_FOUND = "We cannot find this project."


@pytest.fixture
def team():
    return full_team()


def names(who) -> set[str]:
    response = who.get("/projects")
    assert response.status_code == 200, response.text
    return {project["name"] for project in response.json()}


def cannot(role: str) -> str:
    return f"Your role ({role}) cannot do this."


# --- Which projects a person sees ---


def test_each_role_sees_only_its_projects(team):
    add_project(team.maya, "Made by Maya")
    add_project(team.owner, "Given to Tom and Kim", people=(team.tom, team.kim))
    add_project(business_owner("other@example.com"), "Other builder")

    everything = {"Made by Maya", "Given to Tom and Kim"}
    assert names(team.owner) == everything
    assert names(team.admin) == everything
    assert names(team.architect) == everything
    assert names(team.maya) == {"Made by Maya"}
    assert names(team.tom) == {"Given to Tom and Kim"}
    assert names(team.kim) == {"Given to Tom and Kim"}
    assert names(team.leo) == set()


def test_an_individual_sees_only_their_own_homes():
    ida, noah = client(), client()
    signup(ida, "ida@example.com")
    signup(noah, "noah@example.com")
    add_project(ida, "Home of Ida")

    assert names(ida) == {"Home of Ida"}
    assert names(noah) == set()


def test_the_twinnest_admin_sees_no_project(team):
    add_project(team.owner)

    assert names(admin_client()) == set()


def test_projects_need_a_sign_in():
    refused(client().get("/projects"), 401, "Please sign in.")


def test_a_project_tells_the_person_what_they_can_do(team):
    add_project(team.owner, people=(team.kim,))

    assert set(team.kim.get("/projects").json()[0]["actions"]) == {
        "open_project", "share_link", "work_on_leads",
    }


def test_a_business_loses_its_projects_when_it_is_not_approved(team):
    from app.db import SessionLocal
    from app.models import Organization

    project = add_project(team.owner)
    with SessionLocal() as db:
        db.get_one(Organization, organization_id(team.owner)).status = "rejected"
        db.commit()

    assert names(team.owner) == set()
    refused(team.owner.get(f"/projects/{project}/people"), 404, NOT_FOUND)


# --- The page "People and access" ---


def test_the_page_shows_the_people_and_who_can_be_chosen(team):
    project = add_project(team.owner, people=(team.tom, team.kim))

    page = team.owner.get(f"/projects/{project}/people").json()

    assert page["project"]["name"] == "Canary View"
    assert page["project"]["access"] == "private"  # A new project is private.
    assert [person["email"] for person in page["executives"]] == ["tom@example.com"]
    assert [person["email"] for person in page["agents"]] == ["kim@example.com"]
    assert {person["email"] for person in page["can_choose_executives"]} == {
        "maya@example.com", "tom@example.com",
    }
    assert {person["email"] for person in page["can_choose_agents"]} == {
        "kim@example.com", "leo@example.com",
    }


def test_who_can_open_the_page(team):
    project = add_project(team.owner, people=(team.kim,))
    url = f"/projects/{project}/people"

    refused(client().get(url), 401, "Please sign in.")
    refused(business_owner("other@example.com").get(url), 404, NOT_FOUND)
    refused(team.maya.get(url), 403, NO_ACCESS)
    refused(team.leo.get(url), 403, NO_ACCESS)
    refused(team.kim.get(url), 403, cannot("Agent"))


def test_the_architect_does_not_see_the_email_addresses_of_buyers(team):
    project = add_project(team.owner)
    body = {"access": "people", "emails": ["buyer@example.com"]}
    assert team.owner.put(f"/projects/{project}/access", json=body).status_code == 200

    assert team.owner.get(f"/projects/{project}/people").json()["emails"] == ["buyer@example.com"]
    assert team.architect.get(f"/projects/{project}/people").json()["emails"] == []


# --- Choose the people ---


def test_the_architect_gives_a_project_to_an_executive_and_the_executive_to_an_agent(team):
    project = add_project(team.owner)

    chosen = team.architect.put(
        f"/projects/{project}/executives", json={"user_ids": [user_id(team.maya)]}
    )
    assert [person["email"] for person in chosen.json()["executives"]] == ["maya@example.com"]
    assert names(team.maya) == {"Canary View"}

    chosen = team.maya.put(f"/projects/{project}/agents", json={"user_ids": [user_id(team.kim)]})
    assert [person["email"] for person in chosen.json()["agents"]] == ["kim@example.com"]
    assert names(team.kim) == {"Canary View"}
    assert names(team.maya) == {"Canary View"}  # The executives do not change.


def test_a_person_who_is_removed_loses_the_project_at_once(team):
    project = add_project(team.owner, people=(team.maya, team.kim))

    team.owner.put(f"/projects/{project}/agents", json={"user_ids": []})

    assert names(team.kim) == set()
    assert names(team.maya) == {"Canary View"}


def test_the_wrong_role_cannot_choose_people(team):
    project = add_project(team.owner, people=(team.maya, team.kim))
    executives, agents = f"/projects/{project}/executives", f"/projects/{project}/agents"

    refused(team.maya.put(executives, json={"user_ids": []}), 403, cannot("Executive"))
    refused(team.architect.put(agents, json={"user_ids": []}), 403, cannot("Architect"))
    refused(team.kim.put(agents, json={"user_ids": []}), 403, cannot("Agent"))
    assert names(team.maya) == names(team.kim) == {"Canary View"}  # Nothing changed.


def test_only_a_person_of_this_business_with_the_correct_role_can_be_chosen(team):
    project = add_project(team.owner)
    other = business_owner("other@example.com")
    stranger = user_id(other)
    url = f"/projects/{project}/executives"
    message = "Choose executives of your own business."

    refused(team.owner.put(url, json={"user_ids": [user_id(team.kim)]}), 400, message)
    refused(team.owner.put(url, json={"user_ids": [stranger]}), 400, message)
    assert team.owner.put(url, json={"user_ids": ["x"]}).status_code == 400
    assert team.owner.put(url, json={"user_ids": [], "role": "owner"}).status_code == 400


def test_the_same_person_two_times_is_one_person(team):
    project = add_project(team.owner)
    maya = user_id(team.maya)

    chosen = team.owner.put(f"/projects/{project}/executives", json={"user_ids": [maya, maya]})

    assert len(chosen.json()["executives"]) == 1


# --- Who can open the link ---


def test_who_can_change_the_access(team):
    project = add_project(team.owner, people=(team.maya, team.kim))
    url = f"/projects/{project}/access"

    for who in (team.owner, team.admin, team.maya):
        assert who.put(url, json={"access": "anyone"}).json()["project"]["access"] == "anyone"
        assert who.put(url, json={"access": "private"}).json()["project"]["access"] == "private"
    refused(team.architect.put(url, json={"access": "anyone"}), 403, cannot("Architect"))
    refused(team.kim.put(url, json={"access": "anyone"}), 403, cannot("Agent"))
    refused(team.tom.put(url, json={"access": "anyone"}), 403, NO_ACCESS)
    refused(business_owner("other@example.com").put(url, json={"access": "anyone"}), 404, NOT_FOUND)
    assert team.owner.get(url.replace("access", "people")).json()["project"]["access"] == "private"


def test_an_individual_sets_the_access_of_their_own_home():
    ida = client()
    signup(ida, "ida@example.com")
    project = add_project(ida)

    page = ida.put(f"/projects/{project}/access", json={"access": "anyone"}).json()

    assert page["project"]["access"] == "anyone"
    assert page["executives"] == page["can_choose_executives"] == []


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"access": "public"},
        {"access": "people"},
        {"access": "people", "emails": []},
        {"access": "people", "emails": ["no-at-sign"]},
        {"access": "people", "emails": [f"b{n}@example.com" for n in range(101)]},
        {"access": "anyone", "price": 5},
    ],
)
def test_wrong_access_input(team, body):
    project = add_project(team.owner)

    assert team.owner.put(f"/projects/{project}/access", json=body).status_code == 400
    assert team.owner.get("/projects").json()[0]["access"] == "private"


def test_the_email_list_has_each_address_one_time_and_stays_when_the_link_is_private(team):
    project = add_project(team.owner)
    url = f"/projects/{project}/access"

    body = {"access": "people", "emails": ["One@Example.com", "one@example.com", "two@example.com"]}
    assert team.owner.put(url, json=body).json()["emails"] == ["one@example.com", "two@example.com"]
    assert team.owner.put(url, json={"access": "private"}).json()["emails"] == [
        "one@example.com", "two@example.com",
    ]


def test_a_wrong_project_address_is_a_project_that_does_not_exist(team):
    for url in ("/projects/new", "/projects/x/people"):
        refused(team.owner.get(url), 404, NOT_FOUND)
    missing = "/projects/00000000-0000-0000-0000-000000000000/people"
    refused(team.owner.get(missing), 404, NOT_FOUND)


# --- The team page ---


def test_the_team_page_shows_each_person_their_role_and_who_invited_them(team):
    people = team.owner.get(f"/organizations/{organization_id(team.owner)}/members").json()

    assert len(people) == 7
    by_email = {person["email"]: person for person in people}
    assert by_email["owner@example.com"]["role"] == "owner"
    assert by_email["owner@example.com"]["invited_by"] is None
    assert by_email["kim@example.com"]["role"] == "agent"
    assert by_email["kim@example.com"]["invited_by"] == me(team.maya)["name"]


def test_an_executive_sees_only_themselves_and_the_agents_they_invited(team):
    url = f"/organizations/{organization_id(team.owner)}/members"

    assert {person["email"] for person in team.maya.get(url).json()} == {
        "maya@example.com", "kim@example.com", "leo@example.com",
    }
    assert {person["email"] for person in team.tom.get(url).json()} == {"tom@example.com"}


def test_who_cannot_open_the_team_page(team):
    url = f"/organizations/{organization_id(team.owner)}/members"
    not_found = "We cannot find this business."

    refused(team.kim.get(url), 403, cannot("Agent"))
    refused(team.architect.get(url), 403, cannot("Architect"))
    refused(business_owner("other@example.com").get(url), 404, not_found)
    refused(admin_client().get(url), 404, not_found)


# --- Whose leads a person may see. F20 and F13 use this. ---


def test_no_agent_sees_the_leads_of_a_different_agent(team):
    from app.access import people_below
    from app.db import SessionLocal
    from app.models import User

    organization = organization_id(team.owner)

    def sees(who) -> set[str]:
        with SessionLocal() as db:
            return people_below(db, db.get_one(User, user_id(who)), organization)

    kim, leo, maya, tom = map(user_id, (team.kim, team.leo, team.maya, team.tom))
    assert sees(team.kim) == {kim}
    assert sees(team.leo) == {leo}
    assert sees(team.maya) == {maya, kim, leo}
    assert sees(team.tom) == {tom}
    assert sees(team.architect) == set()
    assert sees(team.owner) == sees(team.admin) >= {kim, leo, maya, tom}
    assert sees(business_owner("other@example.com")) == set()
