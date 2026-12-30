"""Invitations: create, list the history, revoke, renew and accept.

A row is never deleted. Revoke and renew only mark it, so the history stays complete.
"""

from datetime import timedelta
from uuid import UUID

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app import policy, schemas
from app.auth import current_user, hash_token, new_token, role_of, start_session
from app.db import get_db
from app.invitation_email import send_invitation_email
from app.models import Invitation, Membership, Organization, OrgStatus, Role, User, now
from app.routers.auth import add_user, to_me
from app.pagination import Paging, paginate, set_counts
from app.security import sign_in_limit

router = APIRouter()

INVITE_LIFETIME = timedelta(days=7)
HISTORY_LIMIT = 500

# Who can invite whom. To confirm with the roles and permissions part.
CAN_INVITE: dict[Role, tuple[Role, ...]] = {
    Role.OWNER: (Role.ADMIN, Role.ARCHITECT, Role.EXECUTIVE, Role.AGENT),
    Role.ADMIN: (Role.ARCHITECT, Role.EXECUTIVE, Role.AGENT),
    Role.EXECUTIVE: (Role.AGENT,),
}
# These roles see every invitation of their business. The others see only their own.
SEES_ALL = (Role.OWNER, Role.ADMIN)


def inviter(user: User = Depends(current_user)) -> User:
    """A signed-in person whose role can invite, in an approved business."""
    if role_of(user) not in CAN_INVITE:
        raise HTTPException(403, "Your role cannot invite people.")
    if user.membership.organization.status != OrgStatus.APPROVED.value:
        raise HTTPException(403, "Your business is not approved yet.")
    return user


def status_of(invitation: Invitation) -> schemas.InvitationStatus:
    if invitation.used_at:
        return "accepted"
    if invitation.replaced:
        return "replaced"
    if invitation.revoked_at:
        return "revoked"
    return "expired" if invitation.expires_at <= now() else "pending"


def to_out(invitation: Invitation, user: User) -> schemas.InvitationOut:
    status = status_of(invitation)
    allowed = invitation.role in CAN_INVITE.get(role_of(user), ())
    return schemas.InvitationOut(
        id=invitation.id,
        name=invitation.name,
        email=invitation.email,
        role=invitation.role,
        status=status,
        invited_by_name=invitation.inviter.name,
        created_at=invitation.created_at,
        expires_at=invitation.expires_at,
        accepted_at=invitation.used_at,
        revoked_at=invitation.revoked_at,
        revoked_by_name=invitation.revoker.name if invitation.revoker else None,
        can_revoke=allowed and status == "pending",
        can_renew=allowed and status in ("pending", "expired", "revoked"),
    )


def check_address(
    db: Session, organization_id: str, email: str, *, renewing: str | None = None
) -> None:
    """Refuse a person of this team, or an address that already has a pending invitation.

    It says nothing about an account in another business: that is not the affair of this one.

    Call it before a new link. The lock stops two requests from passing at the same time.
    """
    db.get(Organization, organization_id, with_for_update=True)
    in_team = (
        select(User.id)
        .join(Membership, Membership.user_id == User.id)
        .where(User.email == email, Membership.organization_id == organization_id)
    )
    if db.scalar(in_team):
        raise HTTPException(409, "This person is in your team already.")
    pending = select(Invitation.id).where(
        Invitation.organization_id == organization_id,
        Invitation.email == email,
        Invitation.used_at.is_(None),
        Invitation.revoked_at.is_(None),
        Invitation.replaced.is_(False),
        Invitation.expires_at > now(),
    )
    if renewing:
        pending = pending.where(Invitation.id != renewing)
    if db.scalar(pending.limit(1)):
        raise HTTPException(409, "This email has a pending invitation. Renew or revoke that one.")


def new_link(
    db: Session, user: User, *, name: str | None, email: str | None, role: str
) -> schemas.InviteCreated:
    token = new_token()
    invitation = Invitation(
        token_hash=hash_token(token),
        organization_id=user.membership.organization_id,
        name=name,
        email=email,
        role=role,
        invited_by=user.id,
        expires_at=now() + INVITE_LIFETIME,
    )
    db.add(invitation)
    db.commit()
    # After the commit: a slow mail server must not hold the lock of the business.
    # Old rows have no email, so their new link goes by hand.
    email_sent = email is not None and send_invitation_email(
        to=email,
        name=name or "there",
        business=invitation.organization.name,
        inviter=user.name,
        role=Role(role),
        token=token,
        expires_at=invitation.expires_at,
    )
    return schemas.InviteCreated(
        id=invitation.id,
        token=token,
        role=role,
        expires_at=invitation.expires_at,
        email_sent=email_sent,
    )


def own_invitation(db: Session, user: User, invitation_id: UUID) -> Invitation:
    """The invitation, locked, if this person may change it."""
    invitation = db.scalar(
        select(Invitation).where(Invitation.id == str(invitation_id)).with_for_update()
    )
    hidden = invitation is None or (
        invitation.organization_id != user.membership.organization_id
        or (role_of(user) not in SEES_ALL and invitation.invited_by != user.id)
    )
    if hidden:
        raise HTTPException(404, "This invitation does not exist.")
    if invitation.role not in CAN_INVITE[role_of(user)]:
        raise HTTPException(403, "Your role cannot change an invitation for this role.")
    return invitation


@router.post("/invitations", status_code=201)
@sign_in_limit
def invite(
    request: Request,
    body: schemas.InviteIn,
    user: User = Depends(inviter),
    db: Session = Depends(get_db),
) -> schemas.InviteCreated:
    if body.role not in CAN_INVITE[role_of(user)]:
        raise HTTPException(403, "Your role cannot invite this role.")
    check_address(db, user.membership.organization_id, body.email)
    return new_link(db, user, name=body.name, email=body.email, role=body.role.value)


def status_column():
    """status_of() as SQL, so the server can filter and count by it."""
    return case(
        (Invitation.used_at.is_not(None), "accepted"),
        (Invitation.replaced, "replaced"),
        (Invitation.revoked_at.is_not(None), "revoked"),
        (Invitation.expires_at <= now(), "expired"),
        else_="pending",
    )


@router.get("/invitations")
def history(
    response: Response,
    paging: Paging,
    status: schemas.InvitationStatus | None = None,
    role: Literal["admin", "architect", "executive", "agent"] | None = None,
    q: Annotated[str, Query(max_length=100)] = "",
    user: User = Depends(inviter),
    db: Session = Depends(get_db),
) -> list[schemas.InvitationOut]:
    """Newest first. ?status=, ?role= and ?q= (name or email) filter; X-Status-Counts counts each status."""
    found = Invitation.organization_id == user.membership.organization_id
    if role:
        found = found & (Invitation.role == role)
    if role_of(user) not in SEES_ALL:
        found = found & (Invitation.invited_by == user.id)
    for word in q.lower().split():
        found = found & or_(
            func.lower(func.coalesce(Invitation.name, "")).contains(word, autoescape=True),
            func.coalesce(Invitation.email, "").contains(word, autoescape=True),
        )
    state = status_column()
    counts = db.execute(select(state, func.count()).where(found).group_by(state)).all()
    set_counts(response, {name: amount for name, amount in counts})
    query = (
        select(Invitation)
        .options(selectinload(Invitation.inviter), selectinload(Invitation.revoker))
        .where(found & (state == status) if status else found)
        .order_by(Invitation.created_at.desc(), Invitation.id)
    )
    rows = paginate(db, response, paging, query, old_limit=HISTORY_LIMIT)
    return [to_out(invitation, user) for invitation in rows]


@router.post("/invitations/{invitation_id}/revoke")
def revoke(
    invitation_id: UUID,
    user: User = Depends(inviter),
    db: Session = Depends(get_db),
) -> schemas.InvitationOut:
    invitation = own_invitation(db, user, invitation_id)
    if status_of(invitation) != "pending":
        raise HTTPException(409, "Only a pending invitation can be revoked.")
    invitation.revoked_at = now()
    invitation.revoked_by = user.id
    db.commit()
    return to_out(invitation, user)


@router.post("/invitations/{invitation_id}/renew", status_code=201)
@sign_in_limit
def renew(
    request: Request,
    invitation_id: UUID,
    user: User = Depends(inviter),
    db: Session = Depends(get_db),
) -> schemas.InviteCreated:
    """A new link for the same person. The old row stays in the history as replaced."""
    old = own_invitation(db, user, invitation_id)
    if status_of(old) not in ("pending", "expired", "revoked"):
        raise HTTPException(409, "This invitation cannot be renewed.")
    if old.email:
        check_address(db, old.organization_id, old.email, renewing=old.id)
    old.replaced = True
    return new_link(db, user, name=old.name, email=old.email, role=old.role)


def usable_invitation(db: Session, token: str, *, lock: bool = False) -> Invitation:
    invitation = db.get(Invitation, hash_token(token), with_for_update=lock)
    if invitation is None:
        raise HTTPException(404, "This invite link is not valid.")
    if status_of(invitation) != "pending":
        raise HTTPException(
            410, "This invite link was used, cancelled or has expired. Ask for a new one."
        )
    return invitation


@router.post("/invitations/lookup")
@sign_in_limit
def invitation_info(
    request: Request, body: schemas.InviteToken, db: Session = Depends(get_db)
) -> schemas.InviteInfo:
    invitation = usable_invitation(db, body.token)
    return schemas.InviteInfo(
        organization_name=invitation.organization.name,
        role=invitation.role,
        name=invitation.name,
        email=invitation.email,
        invited_by_name=invitation.inviter.name,
        expires_at=invitation.expires_at,
        has_account=db.scalar(
            select(User.id).where(User.email == invitation.email, User.email_pending.is_(False))
        )
        is not None,
    )


@router.post("/invitations/accept", status_code=201)
@sign_in_limit
def accept(
    request: Request,
    body: schemas.AcceptIn,
    response: Response,
    db: Session = Depends(get_db),
) -> schemas.Me:
    # The row lock stops two people from using one link at the same time.
    invitation = usable_invitation(db, body.token, lock=True)
    if invitation.email and body.email != invitation.email:
        raise HTTPException(403, "Use the email address that this invitation was made for.")
    user = add_user(
        db, name=body.name, email=body.email, password=body.password, account_type="business"
    )
    policy.accept(db, user, body.policy_version)
    enter(user, invitation)
    start_session(db, response, user)
    db.commit()
    return to_me(user)


@router.post("/invitations/join")
def join(
    body: schemas.InviteToken,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> schemas.Me:
    """For a person who has an account: an agent of another business, or a person with none."""
    # The lock stops two invitations, or a new role, at the same time. change_role takes it too.
    db.refresh(user, with_for_update=True)
    invitation = usable_invitation(db, body.token, lock=True)
    if invitation.email and user.email != invitation.email:
        raise HTTPException(403, "Sign in with the email address that this invitation was made for.")
    if user.is_platform_admin:
        raise HTTPException(403, "The Room Tour 3D admin cannot join a business.")
    if any(mine.organization_id == invitation.organization_id for mine in user.memberships):
        raise HTTPException(409, "You are in this business already.")
    roles = {invitation.role, *(mine.role for mine in user.memberships)}
    if user.memberships and roles != {Role.AGENT.value}:
        raise HTTPException(
            409, "You are in another business already. Only an agent can work for more than one."
        )
    enter(user, invitation)
    db.commit()
    return to_me(user)


def enter(user: User, invitation: Invitation) -> None:
    """Put this person in the business of the invitation. The caller commits."""
    user.memberships.append(
        Membership(
            organization=invitation.organization,
            role=invitation.role,
            invited_by=invitation.invited_by,
        )
    )
    invitation.used_at = now()
    invitation.accepted_user_id = user.id
