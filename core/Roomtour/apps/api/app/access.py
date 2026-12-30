"""Which projects, people and links a person can reach.

An endpoint for a project needs one line. It checks the sign-in, the business, the
project and the role, in this order, and it refuses by itself:

    from app.access import ProjectAccess, ProjectFor
    from app.permissions import Action

    @router.put("/projects/{project_id}/plan")
    def save_plan(at: ProjectAccess = Depends(ProjectFor(Action.EDIT_PLAN))):
        at.project, at.user, at.role

The rules of the roles are in permissions.py. The tests find an endpoint with no check.
"""

from dataclasses import dataclass
from uuid import UUID

from fastapi import Cookie, Depends, HTTPException
from sqlalchemy import Select, and_, or_, select
from sqlalchemy.orm import Session

from app.auth import current_user, signed_in
from app.db import get_db
from app.models import Membership, Organization, OrgStatus, Role, User
from app.permissions import Action, require
from app.project_models import LinkAccess, Project, ProjectEmail, ProjectPerson


def member_role(db: Session, user: User, organization_id: str) -> Role | None:
    """The role in this business. None: not a member, or the business is not approved."""
    role = db.scalar(
        select(Membership.role)
        .join(Organization, Organization.id == Membership.organization_id)
        .where(
            Membership.user_id == user.id,
            Membership.organization_id == organization_id,
            Organization.status == OrgStatus.APPROVED.value,
        )
    )
    return Role(role) if role else None


def project_role(db: Session, user: User, project: Project) -> Role | None:
    """The role of this person for this project. None: the project is not of their business."""
    if project.organization_id is None:
        return Role.INDIVIDUAL if project.owner_user_id == user.id else None
    return member_role(db, user, project.organization_id)


def visible_projects(user: User) -> Select[tuple[Project]]:
    """The projects that this person can open. The only place with this rule."""
    received = (
        select(ProjectPerson)
        .where(ProjectPerson.project_id == Project.id, ProjectPerson.user_id == user.id)
        .correlate(Project)  # The project of the outer query. Without it: any project.
        .exists()
    )
    sees_all = Membership.role.in_([Role.OWNER.value, Role.ADMIN.value, Role.ARCHITECT.value])
    made_or_received = and_(
        Membership.role == Role.EXECUTIVE.value, or_(Project.created_by == user.id, received)
    )
    only_received = and_(Membership.role == Role.AGENT.value, received)
    of_my_business = (
        select(Membership)
        .join(Organization, Organization.id == Membership.organization_id)
        .where(
            Membership.user_id == user.id,
            Membership.organization_id == Project.organization_id,
            Organization.status == OrgStatus.APPROVED.value,
            or_(sees_all, made_or_received, only_received),
        )
        .correlate(Project)
        .exists()
    )
    return select(Project).where(or_(Project.owner_user_id == user.id, of_my_business))


def can_open(db: Session, user: User, project_id: str) -> bool:
    return db.scalar(visible_projects(user).where(Project.id == project_id)) is not None


@dataclass
class ProjectAccess:
    user: User
    role: Role
    project: Project


class ProjectFor:
    """Depends(ProjectFor(Action.X)): the project, if this person may do X on it."""

    def __init__(self, *actions: Action) -> None:
        self.actions = actions

    def __call__(
        self,
        project_id: UUID,
        user: User = Depends(current_user),
        db: Session = Depends(get_db),
    ) -> ProjectAccess:
        project = db.get(Project, str(project_id))
        role = project_role(db, user, project) if project else None
        if role is None:
            # The same answer for "missing" and "of a different builder".
            raise HTTPException(404, "We cannot find this project.")
        if not can_open(db, user, project.id):
            raise HTTPException(403, "You have no access to this project.")
        require(role, *self.actions)
        return ProjectAccess(user, role, project)


@dataclass
class OrganizationAccess:
    user: User
    role: Role
    organization_id: str


class OrganizationFor:
    """Depends(OrganizationFor(Action.X)): the business, if this person may do X in it."""

    def __init__(self, *actions: Action) -> None:
        self.actions = actions

    def __call__(
        self,
        organization_id: UUID,
        user: User = Depends(current_user),
        db: Session = Depends(get_db),
    ) -> OrganizationAccess:
        role = member_role(db, user, str(organization_id))
        if role is None:
            raise HTTPException(404, "We cannot find this business.")
        require(role, *self.actions)
        return OrganizationAccess(user, role, str(organization_id))


def people_below(db: Session, user: User, organization_id: str) -> set[str]:
    """The ids of the people whose leads and numbers this person may see, with their own id.

    The owner and the admins: everybody. An executive: also the agents they invited.
    An agent: only themselves. An architect: nobody.
    """
    role = member_role(db, user, organization_id)
    members = select(Membership.user_id).where(Membership.organization_id == organization_id)
    if role in (Role.OWNER, Role.ADMIN):
        return set(db.scalars(members))
    if role == Role.EXECUTIVE:
        mine = members.where(
            Membership.invited_by == user.id, Membership.role == Role.AGENT.value
        )
        return {user.id, *db.scalars(mine)}
    if role == Role.AGENT:
        return {user.id}
    return set()


def visitor(
    tn_session: str | None = Cookie(default=None), db: Session = Depends(get_db)
) -> User | None:
    """The signed-in person, or None. For a page that also opens with no sign-in."""
    try:
        return signed_in(tn_session, db)
    except HTTPException:
        return None


def check_link(db: Session, user: User | None, project: Project) -> None:
    """Refuse a visitor of a share link, if the access of the project does not permit it."""
    if project.access == LinkAccess.ANYONE.value:
        return
    if user and can_open(db, user, project.id):
        return
    if project.access == LinkAccess.PEOPLE.value:
        if user is None:
            raise HTTPException(401, "Sign in to open this home.")
        # Before the look in the list, so the answer does not show who is in it.
        if not user.email_confirmed:
            # 409 and not 403: the page then offers the code (POST /auth/email-code).
            raise HTTPException(409, "Confirm your email address to open this home.")
        if db.get(ProjectEmail, (project.id, user.email)):
            return
        raise HTTPException(403, "The builder shared this home with some people only.")
    raise HTTPException(403, "This home is private.")
