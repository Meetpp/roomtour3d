"""Sign-up, sign-in, sign-out, the own account and business approval.

Invitations are in invitations.py. Links by email and passwords are in passwords.py.
"""

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Cookie, Depends, HTTPException, Query, Request, Response
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import policy, schemas, two_factor
from app.config import settings
from app.db import get_db
from app.email_links import send_signup_email
from app.models import EmailLink, Membership, Organization, OrgStatus, Role, StepPurpose, User
from app.auth import (
    current_user,
    end_session,
    hash_password,
    role_of,
    start_session,
    verify_password,
)
from app.pagination import Paging, paginate, set_counts
from app.security import count_email, count_login, login_worked, sign_in_limit

router = APIRouter()

EMAIL_TAKEN = "An account with this email exists. Sign in instead."


def to_organization(organization: Organization) -> schemas.OrganizationOut:
    refused = organization.status == OrgStatus.REJECTED.value
    return schemas.OrganizationOut(
        id=organization.id,
        name=organization.name,
        status=organization.status,
        reason=organization.rejection_reason if refused else None,
    )


def to_me(user: User) -> schemas.Me:
    organizations = [to_organization(membership.organization) for membership in user.memberships]
    return schemas.Me(
        id=user.id,
        name=user.name,
        email=user.email,
        role=role_of(user),
        organization=organizations[0] if organizations else None,
        organizations=organizations,
    )


def drop_unconfirmed(db: Session, email: str) -> None:
    """Make an address free again if nobody confirmed it. The caller commits.

    Such an account never had a session, so it has only its links and its waiting business.
    """
    user = db.scalar(
        select(User).where(User.email == email, User.email_pending).with_for_update()
    )
    if user is None:
        return
    businesses = [membership.organization_id for membership in user.memberships]
    db.execute(delete(EmailLink).where(EmailLink.user_id == user.id))
    db.execute(delete(Membership).where(Membership.user_id == user.id))
    db.execute(delete(Organization).where(Organization.id.in_(businesses)))
    db.execute(delete(User).where(User.id == user.id))
    db.expunge(user)


def add_user(
    db: Session, *, name: str, email: str, password: str, account_type: str, pending: bool = False
) -> User:
    drop_unconfirmed(db, email)
    user = User(
        name=name,
        email=email,
        password_hash=hash_password(password),
        account_type=account_type,
        email_pending=pending,
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        raise HTTPException(409, EMAIL_TAKEN) from None
    return user


@router.post("/auth/signup", status_code=201)
@sign_in_limit
def signup(
    request: Request,
    body: schemas.SignupIn,
    response: Response,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
) -> schemas.Me | schemas.CheckEmail:
    policy.check(db, body.policy_version)
    if not settings.email_confirmation:
        user = new_account(db, body, pending=False)
        start_session(db, response, user)
        db.commit()
        return to_me(user)

    # The same answer for each address. The email says if there is an account already.
    count_email(body.email)
    try:
        new_account(db, body, pending=True)
        db.commit()
    except HTTPException:  # The address has an account.
        db.rollback()
    background.add_task(send_signup_email, body.email)
    response.status_code = 202
    return schemas.CheckEmail()


def new_account(db: Session, body: schemas.SignupIn, *, pending: bool) -> User:
    user = add_user(
        db,
        name=body.name,
        email=body.email,
        password=body.password,
        account_type=body.account_type,
        pending=pending,
    )
    policy.accept(db, user, body.policy_version)
    if body.account_type == "business" and body.business:
        organization = Organization(**body.business.model_dump())
        # The person who applies is the Owner.
        user.memberships.append(Membership(organization=organization, role=Role.OWNER.value))
    return user


@router.post("/auth/login")
@sign_in_limit
def login(
    request: Request, body: schemas.LoginIn, response: Response, db: Session = Depends(get_db)
) -> schemas.Me | schemas.CodeNeeded:
    count_login(body.email)
    user = db.scalar(select(User).where(User.email == body.email))
    if not verify_password(body.password, user.password_hash if user else None):
        raise HTTPException(401, "Wrong email or password.")
    login_worked(body.email)
    if user.email_pending and settings.email_confirmation:
        raise HTTPException(
            403,
            "Confirm your email address first. Open the link in our email, or sign up again to get a new one.",
        )
    # The setting was turned off after this sign-up. drop_unconfirmed must not find it any more.
    user.email_pending = False
    if two_factor.is_on(db):
        two_factor.send_code(db, response, user, StepPurpose.LOGIN)
        response.status_code = 202
        return schemas.CodeNeeded()
    start_session(db, response, user)
    db.commit()
    return to_me(user)


@router.post("/auth/logout", status_code=204)
def logout(
    response: Response,
    tn_session: str | None = Cookie(default=None, max_length=4096),
    db: Session = Depends(get_db),
) -> None:
    end_session(db, response, tn_session)


@router.get("/auth/me")
def me(user: User = Depends(current_user)) -> schemas.Me:
    return to_me(user)


@router.patch("/auth/me")
def change_name(
    body: schemas.ProfileIn, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> schemas.Me:
    user.name = body.name
    db.commit()
    return to_me(user)


def refused_business(
    user: User = Depends(current_user), db: Session = Depends(get_db)
) -> Organization:
    """The business of its owner, locked, if Room Tour 3D refused it."""
    if role_of(user) != Role.OWNER:
        raise HTTPException(403, "Only the owner of a business can do this.")
    organization = db.get_one(
        Organization, user.membership.organization_id, with_for_update=True, populate_existing=True
    )
    if organization.status != OrgStatus.REJECTED.value:
        raise HTTPException(409, "You can change these details only after a refusal.")
    return organization


@router.get("/auth/business")
def my_refused_business(
    organization: Organization = Depends(refused_business), db: Session = Depends(get_db)
) -> schemas.BusinessOut:
    return to_business(db, organization)


@router.put("/auth/business")
def send_business_again(
    body: schemas.BusinessIn,
    organization: Organization = Depends(refused_business),
    db: Session = Depends(get_db),
) -> schemas.BusinessOut:
    """The owner corrects the form, and the business waits for a decision again."""
    for field, value in body.model_dump().items():
        setattr(organization, field, value)
    organization.status = OrgStatus.PENDING.value
    db.commit()
    return to_business(db, organization)


def platform_admin(user: User = Depends(current_user)) -> User:
    if not user.is_platform_admin:
        raise HTTPException(403, "Only the Room Tour 3D admin can do this.")
    return user


def owner_of(db: Session, organization: Organization) -> User:
    return db.scalars(
        select(User)
        .join(Membership, Membership.user_id == User.id)
        .where(Membership.organization_id == organization.id, Membership.role == Role.OWNER.value)
    ).one()


def to_business(db: Session, organization: Organization) -> schemas.BusinessOut:
    owner = owner_of(db, organization)
    return schemas.BusinessOut(
        id=organization.id,
        name=organization.name,
        status=organization.status,
        reason=organization.rejection_reason,
        kind=organization.kind,
        project_count=organization.project_count,
        has_architect=organization.has_architect,
        country=organization.country,
        city=organization.city,
        phone=organization.phone,
        created_at=organization.created_at,
        owner_name=owner.name,
        owner_email=owner.email,
    )


@router.get("/admin/businesses", dependencies=[Depends(platform_admin)])
def businesses(
    response: Response,
    paging: Paging,
    status: OrgStatus = OrgStatus.PENDING,
    q: Annotated[str, Query(max_length=100)] = "",
    db: Session = Depends(get_db),
) -> list[schemas.BusinessOut]:
    """Oldest first. ?q= finds each word in the name, the city, or the name or email of the owner.

    X-Status-Counts counts each status for the same search, for the tabs of the screen.
    """
    query = (
        select(Organization)
        .join(Membership, Membership.organization_id == Organization.id)
        .join(User, User.id == Membership.user_id)
        .where(
            Membership.role == Role.OWNER.value,
            # Nobody knows yet if this person has the email address.
            User.email_pending.is_(False),
        )
    )
    for word in q.lower().split():
        query = query.where(
            or_(*(func.lower(field).contains(word, autoescape=True)
                  for field in (Organization.name, Organization.city, User.name, User.email)))
        )  # fmt: skip
    counts = db.execute(
        select(Organization.status, func.count()).where(Organization.id.in_(query.with_only_columns(Organization.id))).group_by(Organization.status)
    ).all()
    set_counts(response, {name: amount for name, amount in counts})
    query = query.where(Organization.status == status.value).order_by(Organization.created_at, Organization.id)
    found = paginate(db, response, paging, query)
    return [to_business(db, organization) for organization in found]


@router.post("/admin/businesses/{organization_id}/{decision}", dependencies=[Depends(platform_admin)])
def decide(
    organization_id: UUID,
    decision: Literal["approve", "reject"],
    body: schemas.DecisionIn | None = None,
    db: Session = Depends(get_db),
) -> schemas.BusinessOut:
    organization = db.get(Organization, str(organization_id), with_for_update=True)
    if organization is None:
        raise HTTPException(404, "This business does not exist.")
    if organization.status != OrgStatus.PENDING.value:
        raise HTTPException(409, "This business already has a decision.")
    if owner_of(db, organization).email_pending:
        raise HTTPException(409, "The owner did not confirm the email address yet.")
    approved = decision == "approve"
    if not approved and body is None:
        raise HTTPException(400, "Enter the reason. The owner needs it to correct the form.")
    organization.status = (OrgStatus.APPROVED if approved else OrgStatus.REJECTED).value
    organization.rejection_reason = None if approved else body.reason
    db.commit()
    return to_business(db, organization)
