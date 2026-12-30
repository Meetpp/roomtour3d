"""F19: the projects of a person, their people, the link access, and the staff of a business."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.access import (
    OrganizationAccess,
    OrganizationFor,
    ProjectAccess,
    ProjectFor,
    people_below,
    project_role,
    visible_projects,
)
from app.auth import current_user
from app.db import get_db
from app.models import Invitation, Membership, Organization, Role, User, now
from app.permissions import Action, can, can_invite, can_manage
from app.project_models import LinkAccess, Project, ProjectEmail, ProjectPerson
from app.pagination import Paging, paginate, slice_page
from app.routers.auth import platform_admin, to_business
from app.schemas import BusinessOut, Email, Input

router = APIRouter()


class ProjectOut(BaseModel):
    id: str
    name: str
    address: str
    access: LinkAccess
    is_sample: bool
    organization_name: str | None
    actions: list[Action]  # What this person can do in this project.


class PersonOut(BaseModel):
    id: str
    name: str
    email: str


class PeopleOut(BaseModel):
    project: ProjectOut
    emails: list[str]
    executives: list[PersonOut]
    agents: list[PersonOut]
    can_choose_executives: list[PersonOut]
    can_choose_agents: list[PersonOut]


class MemberOut(PersonOut):
    role: Role
    invited_by: str | None
    actions: list[Action]  # What the role can do.


class TeamMemberOut(MemberOut):
    projects: list[str]  # Names of the projects that this person and the reader can open.
    can_manage: bool  # The reader can change the role, or remove this person.


class BusinessStaffOut(BusinessOut):
    members: list[MemberOut]


class RoleIn(Input):
    role: Role


class PeopleIn(Input):
    user_ids: Annotated[list[UUID], Field(max_length=200)]


class AccessIn(Input):
    access: LinkAccess
    emails: Annotated[list[Email], Field(max_length=100)] = []

    @model_validator(mode="after")
    def some_people_need_an_address(self):
        if self.access == LinkAccess.PEOPLE and not self.emails:
            raise ValueError("Add one email address or more.")
        return self


def to_project(project: Project, role: Role) -> ProjectOut:
    return ProjectOut(
        id=project.id,
        name=project.name,
        address=project.address,
        access=project.access,
        is_sample=project.is_sample,
        organization_name=project.organization.name if project.organization else None,
        actions=[action for action in Action if can(role, action)],
    )


def to_person(user: User) -> PersonOut:
    return PersonOut(id=user.id, name=user.name, email=user.email)


def people_page(db: Session, at: ProjectAccess) -> PeopleOut:
    project = at.project

    def with_role(role: Role) -> list[User]:
        if project.organization_id is None:
            return []
        return list(
            db.scalars(
                select(User)
                .join(Membership, Membership.user_id == User.id)
                .where(
                    Membership.organization_id == project.organization_id,
                    Membership.role == role.value,
                )
                .order_by(User.name, User.email)
            )
        )

    chosen = set(
        db.scalars(select(ProjectPerson.user_id).where(ProjectPerson.project_id == project.id))
    )
    executives, agents = with_role(Role.EXECUTIVE), with_role(Role.AGENT)
    emails = select(ProjectEmail.email).where(ProjectEmail.project_id == project.id)
    return PeopleOut(
        project=to_project(project, at.role),
        # The addresses of buyers go only to a person who can change the list.
        emails=list(db.scalars(emails.order_by(ProjectEmail.email)))
        if can(at.role, Action.SET_ACCESS_AND_PRICE)
        else [],
        executives=[to_person(user) for user in executives if user.id in chosen],
        agents=[to_person(user) for user in agents if user.id in chosen],
        can_choose_executives=[to_person(user) for user in executives]
        if can(at.role, Action.CHOOSE_EXECUTIVES)
        else [],
        can_choose_agents=[to_person(user) for user in agents]
        if can(at.role, Action.CHOOSE_AGENTS)
        else [],
    )


def choose(db: Session, at: ProjectAccess, role: Role, body: PeopleIn) -> PeopleOut:
    """Replace the executives, or the agents, of a project."""
    # The row lock makes two changes at the same time wait for each other.
    db.refresh(at.project, with_for_update=True)
    allowed = set(
        db.scalars(
            select(Membership.user_id).where(
                Membership.organization_id == at.project.organization_id,
                Membership.role == role.value,
            )
        )
    )
    wanted = {str(user_id) for user_id in body.user_ids}
    if not wanted <= allowed:
        raise HTTPException(400, f"Choose {role.value}s of your own business.")
    db.execute(
        delete(ProjectPerson).where(
            ProjectPerson.project_id == at.project.id, ProjectPerson.user_id.in_(allowed)
        )
    )
    db.add_all(ProjectPerson(project_id=at.project.id, user_id=user_id) for user_id in wanted)
    db.commit()
    return people_page(db, at)


@router.get("/projects")
def projects(
    response: Response,
    paging: Paging,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> list[ProjectOut]:
    """Newest first. With ?page=, one page; X-Total-Count has the number of all of them."""
    query = visible_projects(user).order_by(Project.created_at.desc(), Project.id)
    found = paginate(db, response, paging, query)
    return [to_project(project, project_role(db, user, project)) for project in found]


@router.get("/projects/{project_id}/people")
def people(
    at: ProjectAccess = Depends(
        ProjectFor(Action.CHOOSE_EXECUTIVES, Action.CHOOSE_AGENTS, Action.SET_ACCESS_AND_PRICE)
    ),
    db: Session = Depends(get_db),
) -> PeopleOut:
    return people_page(db, at)


@router.put("/projects/{project_id}/executives")
def choose_executives(
    body: PeopleIn,
    at: ProjectAccess = Depends(ProjectFor(Action.CHOOSE_EXECUTIVES)),
    db: Session = Depends(get_db),
) -> PeopleOut:
    return choose(db, at, Role.EXECUTIVE, body)


@router.put("/projects/{project_id}/agents")
def choose_agents(
    body: PeopleIn,
    at: ProjectAccess = Depends(ProjectFor(Action.CHOOSE_AGENTS)),
    db: Session = Depends(get_db),
) -> PeopleOut:
    return choose(db, at, Role.AGENT, body)


@router.put("/projects/{project_id}/access")
def set_access(
    body: AccessIn,
    at: ProjectAccess = Depends(ProjectFor(Action.SET_ACCESS_AND_PRICE)),
    db: Session = Depends(get_db),
) -> PeopleOut:
    db.refresh(at.project, with_for_update=True)
    at.project.access = body.access.value
    if body.access == LinkAccess.PEOPLE:
        db.execute(delete(ProjectEmail).where(ProjectEmail.project_id == at.project.id))
        db.add_all(ProjectEmail(project_id=at.project.id, email=email) for email in set(body.emails))
    db.commit()
    return people_page(db, at)


# --- The staff of a business ---


def staff(db: Session, organization_id: str) -> list[tuple[User, MemberOut]]:
    """Each person of the business, in the order in which they joined."""
    rows = db.execute(
        select(User, Membership)
        .join(Membership, Membership.user_id == User.id)
        .where(Membership.organization_id == organization_id)
        .order_by(Membership.created_at, Membership.user_id)
    ).all()
    inviters = {membership.invited_by for _, membership in rows} - {None}
    names = dict(db.execute(select(User.id, User.name).where(User.id.in_(inviters))).all())
    return [
        (
            user,
            MemberOut(
                **to_person(user).model_dump(),
                role=membership.role,
                invited_by=names.get(membership.invited_by),
                actions=[action for action in Action if can(Role(membership.role), action)],
            ),
        )
        for user, membership in rows
    ]


@router.get("/admin/businesses/{organization_id}", dependencies=[Depends(platform_admin)])
def business_with_staff(organization_id: UUID, db: Session = Depends(get_db)) -> BusinessStaffOut:
    """For the Room Tour 3D admin. It has no projects: this role cannot open them."""
    organization = db.get(Organization, str(organization_id))
    if organization is None:
        raise HTTPException(404, "This business does not exist.")
    return BusinessStaffOut(
        **to_business(db, organization).model_dump(),
        members=[member for _, member in staff(db, organization.id)],
    )


# The people who can invite somebody are the people who have a team page.
@router.get("/organizations/{organization_id}")
def business(
    at: OrganizationAccess = Depends(OrganizationFor(Action.INVITE_AGENT)),
    db: Session = Depends(get_db),
) -> BusinessOut:
    return to_business(db, db.get_one(Organization, at.organization_id))


@router.get("/organizations/{organization_id}/members")
def members(
    response: Response,
    paging: Paging,
    at: OrganizationAccess = Depends(OrganizationFor(Action.INVITE_AGENT)),
    db: Session = Depends(get_db),
) -> list[TeamMemberOut]:
    """In the order in which they joined. With ?page=, one page; X-Total-Count has all of them."""
    def open_to(user: User) -> dict[str, str]:
        # ponytail: one query for each person. Join them if a team gets hundreds of people.
        mine = visible_projects(user).where(Project.organization_id == at.organization_id)
        return {project.id: project.name for project in db.scalars(mine.order_by(Project.name))}

    readable = open_to(at.user)
    seen = people_below(db, at.user, at.organization_id)
    # A team is small, so the page is cut in memory, before the projects of each person are read.
    shown = slice_page(response, paging, [(user, member) for user, member in staff(db, at.organization_id) if user.id in seen])
    return [
        TeamMemberOut(
            **member.model_dump(),
            projects=[name for id, name in open_to(user).items() if id in readable],
            can_manage=can_manage(at.role, member.role),
        )
        for user, member in shown
    ]


ADMIN_BY_OWNER = "Only the owner can add, change or remove an admin."


def managed(db: Session, at: OrganizationAccess, user_id: UUID) -> Membership:
    """The membership of this person, locked, if somebody may change it."""
    membership = db.scalar(
        select(Membership)
        .where(
            Membership.user_id == str(user_id), Membership.organization_id == at.organization_id
        )
        .with_for_update()
    )
    if membership is None:
        raise HTTPException(404, "This person is not in your business.")
    # Each business has exactly one owner. to_business() depends on it.
    if membership.role == Role.OWNER.value:
        raise HTTPException(409, "Nobody can change or remove the owner.")
    if not can_manage(at.role, Role(membership.role)):
        raise HTTPException(403, ADMIN_BY_OWNER)
    return membership


def cancel_invitations(db: Session, at: OrganizationAccess, user_id: str, role: Role | None) -> None:
    """Stop the open links of a person that `role` may not make. None: all of them.

    Without this, a removed admin comes back with a link that they made before.
    """
    pending = select(Invitation).where(
        Invitation.organization_id == at.organization_id,
        Invitation.invited_by == user_id,
        Invitation.used_at.is_(None),
        Invitation.revoked_at.is_(None),
        Invitation.replaced.is_(False),
        Invitation.expires_at > now(),
    )
    for invitation in db.scalars(pending.with_for_update()):
        if role is None or not can_invite(role, Role(invitation.role)):
            invitation.revoked_at = now()
            invitation.revoked_by = at.user.id


@router.patch("/organizations/{organization_id}/members/{user_id}", status_code=204)
def change_role(
    user_id: UUID,
    body: RoleIn,
    at: OrganizationAccess = Depends(OrganizationFor(Action.MANAGE_STAFF)),
    db: Session = Depends(get_db),
) -> None:
    if body.role == Role.ADMIN and not can_invite(at.role, Role.ADMIN):
        raise HTTPException(403, ADMIN_BY_OWNER)
    if not can_invite(at.role, body.role):
        raise HTTPException(400, "Choose admin, architect, executive or agent.")
    # The same lock as in join(): the person can accept an invitation at this moment.
    person = db.get(User, str(user_id), with_for_update=True)
    membership = managed(db, at, user_id)
    if body.role != Role.AGENT and len(person.memberships) > 1:
        raise HTTPException(409, "This person can only be an agent.")
    membership.role = body.role.value
    cancel_invitations(db, at, membership.user_id, body.role)
    db.commit()


@router.delete("/organizations/{organization_id}/members/{user_id}", status_code=204)
def remove_member(
    user_id: UUID,
    at: OrganizationAccess = Depends(OrganizationFor(Action.MANAGE_STAFF)),
    db: Session = Depends(get_db),
) -> None:
    """The account stays, with no business. Leads and share links stay with the business."""
    take_out(db, at, managed(db, at, user_id))


def take_out(db: Session, at: OrganizationAccess, membership: Membership) -> None:
    cancel_invitations(db, at, membership.user_id, None)
    of_business = select(Project.id).where(Project.organization_id == at.organization_id)
    db.execute(
        delete(ProjectPerson).where(
            ProjectPerson.user_id == membership.user_id, ProjectPerson.project_id.in_(of_business)
        )
    )
    db.delete(membership)
    db.commit()


@router.post("/organizations/{organization_id}/leave", status_code=204)
def leave_business(
    organization_id: UUID, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> None:
    """The same as remove_member, but a person does it for themselves. No role is needed, only the membership."""
    membership = db.scalar(
        select(Membership)
        .where(Membership.user_id == user.id, Membership.organization_id == str(organization_id))
        .with_for_update()
    )
    if membership is None:
        raise HTTPException(404, "You are not in this business.")
    # Each business has exactly one owner, and only the owner can manage the admins.
    if membership.role == Role.OWNER.value:
        raise HTTPException(409, "The owner cannot leave the business.")
    take_out(db, OrganizationAccess(user, Role(membership.role), str(organization_id)), membership)
