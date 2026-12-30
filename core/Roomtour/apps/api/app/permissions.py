"""Who can do what. This is the only file that decides about roles (FRD, section 1).

This file answers "what may this role do?". It does not answer "is this project
theirs?". An endpoint needs both, so use ProjectFor from app/access.py. It does
both checks in one line.
"""

from enum import Enum

from fastapi import HTTPException

from app.models import Role


class Action(str, Enum):
    """One name for each row of the permission table in the FRD."""

    OPEN_PROJECT = "open_project"
    SHARE_LINK = "share_link"
    WORK_ON_LEADS = "work_on_leads"
    TRY_INTERIOR = "try_interior"
    EDIT_PLAN = "edit_plan"
    DELETE_PROJECT = "delete_project"
    CHOOSE_EXECUTIVES = "choose_executives"
    CHOOSE_AGENTS = "choose_agents"
    SET_ACCESS_AND_PRICE = "set_access_and_price"
    CREATE_BOOKING = "create_booking"
    SEE_ACTIVITY_OF_OTHERS = "see_activity_of_others"
    INVITE_AGENT = "invite_agent"
    INVITE_EXECUTIVE_OR_ARCHITECT = "invite_executive_or_architect"
    INVITE_ADMIN = "invite_admin"
    MANAGE_STAFF = "manage_staff"


# A role that is not in a row is refused. The Room Tour 3D admin and a buyer are in no
# row: the admin approves the businesses and sees their staff, and a buyer only opens shared links.
# An individual works on their own homes, with no team and no leads.
CAN: dict[Action, set[Role]] = {
    Action.OPEN_PROJECT: {
        Role.OWNER, Role.ADMIN, Role.ARCHITECT, Role.EXECUTIVE, Role.AGENT, Role.INDIVIDUAL,
    },
    Action.SHARE_LINK: {
        Role.OWNER, Role.ADMIN, Role.ARCHITECT, Role.EXECUTIVE, Role.AGENT, Role.INDIVIDUAL,
    },
    Action.WORK_ON_LEADS: {Role.OWNER, Role.ADMIN, Role.EXECUTIVE, Role.AGENT},
    Action.TRY_INTERIOR: {
        Role.OWNER, Role.ADMIN, Role.ARCHITECT, Role.EXECUTIVE, Role.INDIVIDUAL,
    },
    Action.EDIT_PLAN: {
        Role.OWNER, Role.ADMIN, Role.ARCHITECT, Role.EXECUTIVE, Role.INDIVIDUAL,
    },
    Action.DELETE_PROJECT: {Role.OWNER, Role.ADMIN, Role.INDIVIDUAL},
    Action.CHOOSE_EXECUTIVES: {Role.OWNER, Role.ADMIN, Role.ARCHITECT},
    Action.CHOOSE_AGENTS: {Role.OWNER, Role.ADMIN, Role.EXECUTIVE},
    Action.SET_ACCESS_AND_PRICE: {
        Role.OWNER, Role.ADMIN, Role.EXECUTIVE, Role.INDIVIDUAL,
    },
    Action.CREATE_BOOKING: {Role.OWNER, Role.ADMIN, Role.EXECUTIVE},
    Action.SEE_ACTIVITY_OF_OTHERS: {Role.OWNER, Role.ADMIN, Role.EXECUTIVE},
    Action.INVITE_AGENT: {Role.OWNER, Role.ADMIN, Role.EXECUTIVE},
    Action.INVITE_EXECUTIVE_OR_ARCHITECT: {Role.OWNER, Role.ADMIN},
    Action.INVITE_ADMIN: {Role.OWNER},
    # Only for the roles that this person can also invite: see can_manage().
    Action.MANAGE_STAFF: {Role.OWNER, Role.ADMIN},
}

# The action that a person needs to invite each role. Nobody can invite an owner.
INVITE_ACTION: dict[Role, Action] = {
    Role.ADMIN: Action.INVITE_ADMIN,
    Role.ARCHITECT: Action.INVITE_EXECUTIVE_OR_ARCHITECT,
    Role.EXECUTIVE: Action.INVITE_EXECUTIVE_OR_ARCHITECT,
    Role.AGENT: Action.INVITE_AGENT,
}

ROLE_NAME: dict[Role, str] = {
    Role.PLATFORM_ADMIN: "Room Tour 3D admin",
    Role.OWNER: "Owner",
    Role.ADMIN: "Admin",
    Role.ARCHITECT: "Architect",
    Role.EXECUTIVE: "Executive",
    Role.AGENT: "Agent",
    Role.BUYER: "Buyer",
    Role.INDIVIDUAL: "Individual",
}


def can(role: Role, action: Action) -> bool:
    """True if this role may do this action."""
    return role in CAN[action]


def require(role: Role, *actions: Action) -> None:
    """Continue if the role may do one of the actions. If not, refuse with 403 and the reason."""
    if not any(can(role, action) for action in actions):
        raise HTTPException(403, f"Your role ({ROLE_NAME[role]}) cannot do this.")


def can_invite(role: Role, new_role: Role) -> bool:
    """True if a person with `role` may invite somebody as `new_role`."""
    action = INVITE_ACTION.get(new_role)
    return action is not None and can(role, action)


def can_manage(role: Role, other: Role) -> bool:
    """True if a person with `role` may change the role of an `other`, or remove them."""
    return can(role, Action.MANAGE_STAFF) and can_invite(role, other)
