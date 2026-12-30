"""The rules of the roles, checked against the table of the FRD, section 1.

FRD_TABLE is a copy of the requirement. If a test fails, correct the code.
Change the table only when the requirement changes.
"""

import pytest
from fastapi import HTTPException

from app.models import Membership, Organization, OrgStatus, Role, User
from app.permissions import Action, can, can_invite, require
from app.routers.invitations import CAN_INVITE
from app.routers.leads import visible_to

BUSINESS_ROLES = (Role.OWNER, Role.ADMIN, Role.ARCHITECT, Role.EXECUTIVE, Role.AGENT)

# Order of the columns: owner, admin, architect, executive, agent.
FRD_TABLE = {
    Action.OPEN_PROJECT: "yes yes yes yes yes",
    Action.SHARE_LINK: "yes yes yes yes yes",
    Action.WORK_ON_LEADS: "yes yes no  yes yes",
    Action.TRY_INTERIOR: "yes yes yes yes no",
    Action.EDIT_PLAN: "yes yes yes yes no",
    Action.CHOOSE_EXECUTIVES: "yes yes yes no  no",
    Action.CHOOSE_AGENTS: "yes yes no  yes no",
    Action.SET_ACCESS_AND_PRICE: "yes yes no  yes no",
    Action.CREATE_BOOKING: "yes yes no  yes no",
    Action.SEE_ACTIVITY_OF_OTHERS: "yes yes no  yes no",
    Action.INVITE_AGENT: "yes yes no  yes no",
    Action.INVITE_EXECUTIVE_OR_ARCHITECT: "yes yes no  no  no",
    Action.INVITE_ADMIN: "yes no  no  no  no",
    # Not in the FRD. The review of 2026-12-26 missed it for the admin.
    Action.MANAGE_STAFF: "yes yes no  no  no",
    # Not in the FRD. The tester proposed it on 2026-12-25 (BUG36).
    Action.DELETE_PROJECT: "yes yes no  no  no",
}

CELLS = [
    pytest.param(role, action, answer == "yes", id=f"{role.value}-{action.value}")
    for action, answers in FRD_TABLE.items()
    for role, answer in zip(BUSINESS_ROLES, answers.split(), strict=True)
]


@pytest.mark.parametrize(("role", "action", "allowed"), CELLS)
def test_business_role_follows_the_frd(role, action, allowed):
    assert can(role, action) is allowed


def test_a_new_action_needs_a_row_in_the_frd_table():
    assert set(FRD_TABLE) == set(Action)


def test_individual_uses_the_tools_for_their_own_home_but_has_no_team_and_no_leads():
    allowed = {action for action in Action if can(Role.INDIVIDUAL, action)}

    assert allowed == {
        Action.OPEN_PROJECT,
        Action.SHARE_LINK,
        Action.TRY_INTERIOR,
        Action.EDIT_PLAN,
        Action.DELETE_PROJECT,
        Action.SET_ACCESS_AND_PRICE,
    }


@pytest.mark.parametrize("role", [Role.BUYER, Role.PLATFORM_ADMIN])
def test_a_role_outside_a_business_has_no_rights_in_a_project(role):
    assert [action for action in Action if can(role, action)] == []


def test_require_lets_an_allowed_role_continue():
    require(Role.EXECUTIVE, Action.EDIT_PLAN)


def test_require_with_two_actions_needs_only_one_of_them():
    require(Role.ARCHITECT, Action.CHOOSE_AGENTS, Action.CHOOSE_EXECUTIVES)

    with pytest.raises(HTTPException):
        require(Role.AGENT, Action.CHOOSE_AGENTS, Action.CHOOSE_EXECUTIVES)


@pytest.mark.parametrize(
    ("role", "action", "message"),
    [
        (Role.AGENT, Action.EDIT_PLAN, "Your role (Agent) cannot do this."),
        (Role.ARCHITECT, Action.WORK_ON_LEADS, "Your role (Architect) cannot do this."),
        (Role.PLATFORM_ADMIN, Action.OPEN_PROJECT, "Your role (Room Tour 3D admin) cannot do this."),
    ],
)
def test_require_refuses_and_tells_the_role(role, action, message):
    with pytest.raises(HTTPException) as refusal:
        require(role, action)

    assert (refusal.value.status_code, refusal.value.detail) == (403, message)


@pytest.mark.parametrize(
    ("inviter", "invited"),
    [
        (Role.OWNER, {Role.ADMIN, Role.ARCHITECT, Role.EXECUTIVE, Role.AGENT}),
        (Role.ADMIN, {Role.ARCHITECT, Role.EXECUTIVE, Role.AGENT}),
        (Role.EXECUTIVE, {Role.AGENT}),
        (Role.ARCHITECT, set()),
        (Role.AGENT, set()),
        (Role.INDIVIDUAL, set()),
        (Role.BUYER, set()),
        (Role.PLATFORM_ADMIN, set()),
    ],
)
def test_who_can_invite_whom(inviter, invited):
    assert {role for role in Role if can_invite(inviter, role)} == invited


def test_the_invitations_use_the_same_rules():
    for inviter in Role:
        assert set(CAN_INVITE.get(inviter, ())) == {new for new in Role if can_invite(inviter, new)}


@pytest.mark.parametrize("role", BUSINESS_ROLES)
def test_the_leads_use_the_same_rule(role):
    business = Organization(id="1", status=OrgStatus.APPROVED.value)
    person = User(id="1", memberships=[Membership(role=role.value, organization=business)])
    if can(role, Action.WORK_ON_LEADS):
        visible_to(person)
    else:
        with pytest.raises(HTTPException) as refused:
            visible_to(person)
        assert refused.value.status_code == 403
