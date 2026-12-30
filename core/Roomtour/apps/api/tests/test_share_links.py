"""F19 and F11: a link that shows a home, and who can open it."""

import re
from datetime import timedelta

import pytest

from app import email_links, two_factor
from app.db import SessionLocal
from app.home_format import Home
from app.models import Plan, now
from app.project_models import ProjectUnit
from tests.access_helpers import add_project, full_team, refused, user_id
from tests.helpers import business_owner, client, login, member, signup
from tests.test_units_and_designs import DESIGN

PRIVATE = "This home is private."
WRONG_LINK = "This link does not work."


@pytest.fixture
def team():
    return full_team()


def share(who, project: str) -> dict:
    response = who.post(f"/projects/{project}/share-links")
    assert response.status_code == 200, response.text
    return response.json()


def set_access(who, project: str, access: str, *emails: str) -> None:
    body = {"access": access, "emails": list(emails)} if emails else {"access": access}
    assert who.put(f"/projects/{project}/access", json=body).status_code == 200


def open_link(who, link: dict):
    return who.get(f"/shared/{link['key']}")


def add_plan(who, project: str | None, name: str, status: str = "ready", days_ago: int = 0) -> str:
    """Straight in the database, because the reading of a plan has its own tests."""
    home = Home.model_validate({
        "sizesKnown": True,
        "rooms": [{"id": "room-1", "name": "Living", "type": "living", "corners": [[0, 0], [4, 0], [4, 3], [0, 3]],
                   "note": "Check the size of this room."}],
        "openings": [{"id": "door-1", "kind": "door", "x": 0, "y": 1, "width": 0.9, "main": True, "note": "Is this a door?"}],
        "northDeg": 90,
    })
    with SessionLocal() as db:
        plan = Plan(
            user_id=user_id(who), project_id=project, name=name, status=status, file_kind="pdf", file_hash="0" * 64,
            home=home.model_dump(mode="json"), created_at=now() - timedelta(days=days_ago),
        )
        db.add(plan)
        db.commit()
        return plan.id


def test_a_buyer_opens_the_link_of_an_agent_with_no_account(team):
    project = add_project(team.owner, people=(team.kim,))
    set_access(team.owner, project, "anyone")
    link = share(team.kim, project)

    response = open_link(client(), link)

    assert response.status_code == 200
    # Exactly these fields: no team, no email list, no internal id.
    assert response.json() == {
        "name": "Canary View",
        "address": "1 Sample Street",
        "is_sample": False,
        "organization_name": "Acme Homes",
        "referral_code": link["referral_code"],
        "plans": [],
        "for_team": None,
    }


def test_a_link_opens_the_finished_plans_of_its_project(team):
    project, other = add_project(team.owner, people=(team.kim,)), add_project(team.owner, name="Oak Park")
    set_access(team.owner, project, "anyone")
    add_plan(team.owner, project, "Type A", days_ago=2)
    newest = add_plan(team.owner, project, "Type B", days_ago=1)
    for status in ("reading", "check", "failed"):
        add_plan(team.owner, project, f"Not finished: {status}", status=status)
    add_plan(team.owner, other, "Of a different project")
    add_plan(team.owner, None, "In no project")

    plans = open_link(client(), share(team.kim, project)).json()["plans"]

    assert [plan["name"] for plan in plans] == ["Type B", "Type A"]
    # Exactly these fields: not who added the plan, and not its file.
    assert set(plans[0]) == {"id", "name", "home", "design", "price", "currency"}
    assert plans[0]["id"] == newest
    assert plans[0]["home"]["rooms"][0]["name"] == "Living"
    assert plans[0]["home"]["northDeg"] == 90


def test_a_buyer_sees_the_furniture_and_colours_that_the_business_saved(team):
    project = add_project(team.owner)
    set_access(team.owner, project, "anyone")
    plain = add_plan(team.owner, project, "Type A", days_ago=1)
    furnished = add_plan(team.owner, project, "Type B")
    link = share(team.owner, project)
    assert team.owner.put(f"/plans/{furnished}/design", json=DESIGN).status_code == 200

    plans = {plan["id"]: plan["design"] for plan in open_link(client(), link).json()["plans"]}

    assert plans == {plain: None, furnished: DESIGN}


def test_a_buyer_sees_a_price_only_when_all_units_of_the_plan_have_it(team):
    project = add_project(team.owner)
    set_access(team.owner, project, "anyone")
    same = add_plan(team.owner, project, "Type A", days_ago=1)
    mixed = add_plan(team.owner, project, "Type B")
    with SessionLocal() as db:
        for number, plan_id, price in [("1", same, 100), ("2", same, 100), ("3", mixed, 100), ("4", mixed, None)]:
            db.add(ProjectUnit(
                project_id=project, plan_id=plan_id, number=number, floor=0,
                price=price, currency=None if price is None else "INR",
            ))
        db.commit()

    plans = {p["id"]: (p["price"], p["currency"]) for p in open_link(client(), share(team.owner, project)).json()["plans"]}

    assert plans == {same: (100.0, "INR"), mixed: (None, None)}


def test_a_plan_from_before_the_walls_and_the_furniture_still_opens(team):
    project = add_project(team.owner)
    set_access(team.owner, project, "anyone")
    plan_id = add_plan(team.owner, project, "Type A")
    with SessionLocal() as db:
        plan = db.get_one(Plan, plan_id)
        plan.home = {key: value for key, value in plan.home.items() if key not in ("wallBlocks", "furniture")}
        db.commit()

    home = open_link(client(), share(team.owner, project)).json()["plans"][0]["home"]

    # The page reads both lists.
    assert (home["wallBlocks"], home["furniture"]) == ([], [])


def test_a_buyer_does_not_see_the_notes_for_the_person_who_checks_the_plan(team):
    project = add_project(team.owner)
    set_access(team.owner, project, "anyone")
    add_plan(team.owner, project, "Type A")

    home = open_link(client(), share(team.owner, project)).json()["plans"][0]["home"]

    assert home["rooms"][0]["note"] is None
    assert home["openings"][0]["note"] is None


def test_the_id_of_a_plan_opens_nothing_else(team):
    project = add_project(team.owner)
    set_access(team.owner, project, "anyone")
    add_plan(team.owner, project, "Type A")
    plan = open_link(client(), share(team.owner, project)).json()["plans"][0]["id"]

    for path in (f"/plans/{plan}", f"/plans/{plan}/original", f"/plans/{plan}/pages/1"):
        assert client().get(path).status_code == 401, path


def test_the_link_has_the_code_of_the_sender_and_a_long_random_part(team):
    project = add_project(team.owner, people=(team.kim, team.leo))
    kim, leo = share(team.kim, project), share(team.leo, project)

    assert kim["referral_code"] != leo["referral_code"]
    code, _, random_part = kim["key"].rpartition(".")
    assert code == kim["referral_code"]
    assert len(random_part) >= 24


def test_a_person_has_one_link_for_a_project_and_one_code_for_all_projects(team):
    first = add_project(team.owner, "First", people=(team.kim,))
    second = add_project(team.owner, "Second", people=(team.kim,))

    assert share(team.kim, first) == share(team.kim, first)
    assert share(team.kim, first)["key"] != share(team.kim, second)["key"]
    assert share(team.kim, first)["referral_code"] == share(team.kim, second)["referral_code"]


def test_each_business_has_one_code_for_all_its_links(team):
    first = add_project(team.owner, "First", people=(team.kim, team.leo))
    second = add_project(team.owner, "Second", people=(team.kim,))
    other = business_owner("other@example.com")

    code = share(team.kim, first)["organization_code"]

    assert re.fullmatch(r"[A-Z]{1,3}-[A-Z2-9]{4}", code)
    assert share(team.leo, first)["organization_code"] == share(team.kim, second)["organization_code"] == code
    assert share(other, add_project(other))["organization_code"] != code


def test_the_code_of_a_business_does_not_change_the_key(team):
    """The code stands behind the key, so each link from before still opens."""
    project = add_project(team.owner, people=(team.kim,))
    set_access(team.owner, project, "anyone")
    link = share(team.kim, project)

    assert link["organization_code"] not in link["key"]
    for end in ("", f"?org={link['organization_code']}", "?org=XYZ-9999", "?org="):
        shown = client().get(f"/shared/{link['key']}{end}")
        assert shown.status_code == 200, end
        assert shown.json()["referral_code"] == link["referral_code"]


def test_nobody_can_put_a_different_code_in_a_link(team):
    project = add_project(team.owner, people=(team.kim, team.leo))
    set_access(team.owner, project, "anyone")
    kim, leo = share(team.kim, project), share(team.leo, project)

    changed = kim["key"].replace(kim["referral_code"], leo["referral_code"])

    refused(client().get(f"/shared/{changed}"), 404, WRONG_LINK)


def test_who_can_share(team):
    project = add_project(team.owner, people=(team.kim,))
    url = f"/projects/{project}/share-links"

    for who in (team.owner, team.admin, team.architect, team.kim):
        assert who.post(url).status_code == 200
    refused(team.leo.post(url), 403, "You have no access to this project.")
    refused(client().post(url), 401, "Please sign in.")
    refused(
        business_owner("other@example.com").post(url), 404, "We cannot find this project."
    )


def test_private_closes_a_link_that_somebody_sent_before(team):
    project = add_project(team.owner, people=(team.maya, team.kim))
    set_access(team.maya, project, "anyone")
    link = share(team.kim, project)
    buyer = client()
    assert open_link(buyer, link).status_code == 200

    set_access(team.maya, project, "private")

    refused(open_link(buyer, link), 403, PRIVATE)  # The answer has no name in it.


CONFIRM_FIRST = "Confirm your email address to open this home."


@pytest.fixture
def codes(monkeypatch) -> list[tuple[str, str]]:
    """The address and the code of each email."""
    sent = []
    monkeypatch.setattr(
        two_factor,
        "send_email",
        lambda to, subject, text, html: sent.append((to, re.search(r"^(\d{6})$", text, re.M).group(1))),
    )
    return sent


def ask_code(who):
    return who.post("/auth/email-code")


def send_code(who, code):
    return who.post("/auth/email-code/confirm", json={"code": code})


def for_riley(team) -> str:
    project = add_project(team.owner)
    set_access(team.owner, project, "people", "Riley@Example.com")
    return share(team.owner, project)


def test_some_people_must_sign_in_with_an_address_of_the_list(team, codes):
    link = for_riley(team)
    riley, other = client(), client()
    signup(riley, "riley@example.com")
    signup(other, "someone@example.com")
    refused(open_link(client(), link), 401, "Sign in to open this home.")
    # The same answer for both, so it does not show who is in the list.
    for who in (riley, other):
        refused(open_link(who, link), 409, CONFIRM_FIRST)
        assert ask_code(who).status_code == 202
        assert send_code(who, codes[-1][1]).status_code == 204

    assert [to for to, _ in codes] == ["riley@example.com", "someone@example.com"]
    assert open_link(riley, link).status_code == 200
    refused(open_link(other, link), 403, "The builder shared this home with some people only.")
    refused(ask_code(riley), 409, "Your email address is confirmed already.")


def test_a_stranger_with_the_address_of_somebody_else_cannot_open_the_home(team, codes):
    link = for_riley(team)
    stranger = client()
    signup(stranger, "riley@example.com")
    ask_code(stranger)
    code = codes[-1][1]
    # The code goes to the mailbox of Riley, and the stranger can only guess.
    wrong = ("1" if code[0] != "1" else "2") + code[1:]
    assert [send_code(stranger, wrong).status_code for _ in range(6)] == [400] * 5 + [429]
    refused(open_link(stranger, link), 409, CONFIRM_FIRST)
    # The form of the buyer has the same rule.
    refused(stranger.post("/leads/receiver", json={"link": link["key"]}), 409, CONFIRM_FIRST)


def test_an_invitation_does_not_confirm_an_address(team):
    """The person who invites gives the link by hand, so a builder could invite any address."""
    link = for_riley(team)
    stranger = member(business_owner("other-owner@example.com"), "agent", "riley@example.com")
    refused(open_link(stranger, link), 409, CONFIRM_FIRST)


def test_a_code_confirms_only_the_account_that_asked_for_it(team, codes):
    link = for_riley(team)
    riley, other = client(), client()
    signup(riley, "riley@example.com")
    signup(other, "someone@example.com")
    ask_code(other)
    riley.cookies.set("tn_step", other.cookies["tn_step"])
    assert send_code(riley, codes[-1][1]).status_code == 410
    refused(open_link(riley, link), 409, CONFIRM_FIRST)
    # And nothing changed for the other account: its code is still open.
    assert send_code(other, codes[-1][1]).status_code == 204


def test_a_code_of_a_different_step_does_not_count(codes):
    who = client()
    signup(who, "riley@example.com")
    ask_code(who)
    assert who.post("/auth/login/code", json={"code": codes[-1][1]}).status_code == 410


def test_a_reset_link_also_opens_the_home(team, monkeypatch):
    link, emails = for_riley(team), []
    monkeypatch.setattr(email_links, "send_email", lambda to, subject, text, html: emails.append(text))
    signup(client(), "riley@example.com")
    client().post("/auth/forgot-password", json={"email": "riley@example.com"})
    token = re.search(r"#token=(\S+)", emails[0]).group(1)
    client().post("/auth/reset-password", json={"token": token, "password": "a-new-password-1"})
    riley = client()
    login(riley, "riley@example.com", "a-new-password-1")
    assert open_link(riley, link).status_code == 200


def test_the_team_can_open_a_private_link_and_a_different_builder_cannot(team):
    project = add_project(team.owner, people=(team.kim,))
    link = share(team.owner, project)

    assert open_link(team.kim, link).status_code == 200
    refused(open_link(team.leo, link), 403, PRIVATE)
    refused(open_link(business_owner("other@example.com"), link), 403, PRIVATE)


def test_the_page_tells_the_team_that_a_buyer_cannot_open_the_link(team):
    project = add_project(team.owner, people=(team.maya, team.kim))
    link = share(team.owner, project)

    def note(who):
        return open_link(who, link).json()["for_team"]

    closed = {"access": "private", "project_id": project}
    assert note(team.owner) == {**closed, "can_change": True}
    assert note(team.maya) == {**closed, "can_change": True}
    assert note(team.kim) == {**closed, "can_change": False}
    assert note(team.architect) == {**closed, "can_change": False}

    set_access(team.owner, project, "people", "riley@example.com")
    assert note(team.kim) == {"access": "people", "project_id": project, "can_change": False}

    set_access(team.owner, project, "anyone")
    assert note(team.owner) is None  # Everybody can open it, so there is nothing to say.


def test_a_buyer_does_not_see_the_note_for_the_team(team, codes):
    link = for_riley(team)
    riley = client()
    signup(riley, "riley@example.com")
    ask_code(riley)
    send_code(riley, codes[-1][1])

    assert open_link(riley, link).json()["for_team"] is None


def test_the_link_of_an_individual_has_no_code():
    ida = client()
    signup(ida, "ida@example.com")
    project = add_project(ida)
    set_access(ida, project, "anyone")
    link = share(ida, project)

    assert link["referral_code"] is None
    assert link["organization_code"] is None
    shown = open_link(client(), link).json()
    assert shown["organization_name"] is None
    assert shown["referral_code"] is None


@pytest.mark.parametrize("key", ["x", "KIM-AAAA.wrong", "a" * 500, "%00", "%27%20OR%201=1"])
def test_a_wrong_link(key):
    refused(client().get(f"/shared/{key}"), 404, WRONG_LINK)


def test_two_clicks_at_the_same_time_make_one_link(team):
    from concurrent.futures import ThreadPoolExecutor

    project = add_project(team.owner)
    cookies = dict(team.owner.cookies)

    def click(_):
        browser = client()
        browser.cookies.update(cookies)
        return browser.post(f"/projects/{project}/share-links")

    with ThreadPoolExecutor(8) as pool:
        answers = list(pool.map(click, range(8)))

    assert {answer.status_code for answer in answers} == {200}
    assert len({answer.json()["key"] for answer in answers}) == 1


def test_a_chat_app_cannot_cut_a_mark_off_the_end_of_a_link(team):
    for creator in (team.owner, team.maya, team.tom, team.admin):
        key = creator.post(f"/projects/{add_project(creator)}/share-links").json()["key"]
        assert re.fullmatch(r"[A-Z]{2,3}-[A-Z2-9]{4}\.[A-Za-z0-9]{24,}", key), key


def test_the_share_window_knows_if_buyers_see_the_sample_home(team):
    project = add_project(team.owner, people=(team.kim,))
    assert share(team.kim, project)["has_home"] is False
    add_plan(team.owner, project, "Not finished", status="check")
    assert share(team.kim, project)["has_home"] is False
    add_plan(team.owner, project, "Type A")
    assert share(team.kim, project)["has_home"] is True
