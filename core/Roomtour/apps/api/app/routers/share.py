"""F19 and F11: make a link for a project, open it, and keep the own copy of a buyer in the account."""

import hashlib
import re
import secrets
import unicodedata
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.access import ProjectAccess, ProjectFor, can_open, check_link, project_role, visitor
from app.auth import current_user
from app.db import get_db
from app.home_format import Home
from app.models import HomeCopy, Organization, Plan, PlanStatus, User
from app.permissions import Action, can
from app.project_models import (
    AccountCopy,
    LinkAccess,
    PlanDesign,
    Project,
    ProjectUnit,
    ReferralCode,
    ShareLink,
)
from app.routers.designs import Design
from app.routers.homes import HomeId, Key, Strict, _find, _hash

router = APIRouter()

KEY = re.compile(r"[A-Za-z0-9._-]{1,64}")
CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # Not 0, O, 1 and I: they look the same.
MOST_PLANS = 20


class LinkOut(BaseModel):
    key: str
    referral_code: str | None
    # It stands behind the key, as ?org=..., to show whose link it is. The key alone decides what opens.
    organization_code: str | None
    # False: nobody finished a plan of this project yet, so a buyer sees the sample home.
    has_home: bool


class SharedPlan(BaseModel):
    # An own copy of the buyer (F7) belongs to this id. It opens no plan without a sign-in.
    id: str
    name: str
    home: Home
    # What the business saved with "Save to this home". Empty: nobody saved a design yet.
    design: dict[str, Any] | None
    # The price of its units (F17). Empty: nobody set it, or the units of the plan have different prices.
    price: float | None
    currency: str | None


class ForTeam(BaseModel):
    """The team can always open a link, so the page must say that a buyer cannot."""

    access: LinkAccess
    project_id: str
    can_change: bool


class SharedHome(BaseModel):
    """All that a visitor of a link sees. Never add the team, the emails or an internal id, except in `for_team`."""
    # Empty for a buyer, and when everybody can open the link.
    for_team: ForTeam | None

    name: str
    address: str
    is_sample: bool
    organization_name: str | None
    referral_code: str | None
    # Newest first. Empty: nobody finished a plan of this project yet.
    plans: list[SharedPlan]


def first_letters(name: str) -> str:
    plain = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Za-z]", "", plain)[:3].upper() or "TN"


def new_code(name: str) -> str:
    """A short code that a person can read, for example KIM-4F7Q."""
    return f"{first_letters(name)}-{''.join(secrets.choice(CODE_LETTERS) for _ in range(4))}"


def organization_code(organization: Organization) -> str:
    """The code of a business, for example NOR-7K2M. It comes from the ID, so it is always the same and needs no table."""
    digest = hashlib.sha256(organization.id.encode()).digest()
    return f"{first_letters(organization.name)}-{''.join(CODE_LETTERS[byte % len(CODE_LETTERS)] for byte in digest[:4])}"


def referral_code(db: Session, user: User, organization_id: str) -> str:
    """The code of this person in this business. The first call makes it."""
    mine = select(ReferralCode.code).where(
        ReferralCode.user_id == user.id, ReferralCode.organization_id == organization_id
    )
    for _ in range(5):
        code = db.scalar(mine)
        if code:
            return code
        # Nothing happens if the code is taken, or if a second click made one. Then look again.
        db.execute(
            insert(ReferralCode)
            .values(code=new_code(user.name), user_id=user.id, organization_id=organization_id)
            .on_conflict_do_nothing()
        )
    raise HTTPException(503, "We cannot make a link now. Try again.")


@router.post("/projects/{project_id}/share-links")
def share(
    at: ProjectAccess = Depends(ProjectFor(Action.SHARE_LINK)),
    db: Session = Depends(get_db),
) -> LinkOut:
    organization_id = at.project.organization_id
    code = referral_code(db, at.user, organization_id) if organization_id else None
    # The code is part of the key, and we look up the full key. So nobody can change the
    # code in a link to take the lead of a different person.
    # Only letters and digits at the end: a chat app can cut a "-" off a link.
    key = ".".join(filter(None, [code, secrets.token_hex(16)]))
    db.execute(
        insert(ShareLink)
        .values(key=key, project_id=at.project.id, user_id=at.user.id, referral_code=code)
        .on_conflict_do_nothing()
    )
    db.commit()
    link = db.scalars(
        select(ShareLink).where(
            ShareLink.project_id == at.project.id, ShareLink.user_id == at.user.id
        )
    ).one()
    has_home = db.scalar(select(finished(at.project.id).exists()))
    organization = db.get(Organization, organization_id) if organization_id else None
    return LinkOut(
        key=link.key,
        referral_code=link.referral_code,
        organization_code=organization_code(organization) if organization else None,
        has_home=has_home,
    )


def finished(project_id):
    return select(Plan).where(
        Plan.project_id == project_id, Plan.status == PlanStatus.READY.value, Plan.home.is_not(None)
    )


def plan_prices(db: Session, project_id: str) -> dict[str, tuple[float, str]]:
    """The one price of each plan. A buyer compares plans, so a plan with two prices shows none."""
    found: dict[str, set] = {}
    units = db.execute(
        select(ProjectUnit.plan_id, ProjectUnit.price, ProjectUnit.currency).where(
            ProjectUnit.project_id == project_id, ProjectUnit.plan_id.is_not(None)
        )
    )
    for plan_id, price, currency in units:
        found.setdefault(plan_id, set()).add(None if price is None else (float(price), currency))
    return {plan_id: next(iter(all_)) for plan_id, all_ in found.items() if len(all_) == 1 and None not in all_}


def finished_plans(db: Session, project_id: str, only: str | None = None) -> list[SharedPlan]:
    """`only`: the id of one plan."""
    prices = plan_prices(db, project_id)
    chosen = finished(project_id)
    if only:
        chosen = chosen.where(Plan.id == only)
    plans = db.execute(
        chosen
        .add_columns(PlanDesign.design)
        .outerjoin(PlanDesign, PlanDesign.plan_id == Plan.id)
        .order_by(Plan.created_at.desc(), Plan.id)
        .limit(MOST_PLANS)
    )
    return [
        SharedPlan(
            id=plan.id,
            name=plan.name,
            home=without_notes(plan.home),
            # A field that nobody set is not in the answer, the same as in designs.py.
            design=Design.model_validate(design).model_dump(exclude_none=True) if design else None,
            price=prices.get(plan.id, (None, None))[0],
            currency=prices.get(plan.id, (None, None))[1],
        )
        for plan, design in plans
    ]


def without_notes(saved: dict) -> Home:
    """The notes are questions for the person who checks the plan, not for a buyer."""
    home = Home.model_validate(saved)
    for part in (*home.rooms, *home.openings):
        part.note = None
    return home


def for_team(db: Session, user: User | None, project: Project) -> ForTeam | None:
    if user is None or project.access == LinkAccess.ANYONE.value or not can_open(db, user, project.id):
        return None
    role = project_role(db, user, project)
    can_change = role is not None and can(role, Action.SET_ACCESS_AND_PRICE)
    return ForTeam(access=LinkAccess(project.access), project_id=project.id, can_change=can_change)


def link_of(db: Session, key: str) -> ShareLink:
    link = db.get(ShareLink, key) if KEY.fullmatch(key) else None
    if link is None:
        raise HTTPException(404, "This link does not work.")
    return link


@router.get("/shared/{key}")
def open_link(
    key: Annotated[str, Path(max_length=1000)],
    user: User | None = Depends(visitor),
    db: Session = Depends(get_db),
) -> SharedHome:
    link = link_of(db, key)
    project = db.get_one(Project, link.project_id)
    check_link(db, user, project)
    return SharedHome(
        name=project.name,
        address=project.address,
        is_sample=project.is_sample,
        organization_name=project.organization.name if project.organization else None,
        referral_code=link.referral_code,
        plans=finished_plans(db, project.id),
        for_team=for_team(db, user, project),
    )


class CopyKey(Strict):
    id: uuid.UUID
    editKey: Key


class MyCopy(CopyKey):
    consent: bool


class MyCopyOut(Strict):
    # Empty: this person saved no copy of this home.
    saved: MyCopy | None


@router.get("/my-copies/{home_id}")
def my_copy(home_id: HomeId, user: User = Depends(current_user), db: Session = Depends(get_db)) -> MyCopyOut:
    """The newest copy of this home that the person saved, on this device or on a different one."""
    newest = db.execute(
        select(HomeCopy.id, HomeCopy.consent, AccountCopy.edit_key)
        .join(AccountCopy, AccountCopy.copy_id == HomeCopy.id)
        .where(AccountCopy.user_id == user.id, HomeCopy.home_id == home_id)
        .order_by(HomeCopy.updated_at.desc())
        .limit(1)
    ).first()
    return MyCopyOut(saved=MyCopy(id=newest.id, editKey=newest.edit_key, consent=newest.consent) if newest else None)


@router.put("/my-copies/{home_id}", status_code=204)
def keep_copy(
    home_id: HomeId, body: CopyKey, user: User = Depends(current_user), db: Session = Depends(get_db)
) -> None:
    """After a save: the account of the person keeps the copy. Only a person with its key can do this."""
    copy = _find(db, home_id, body.id)
    if not secrets.compare_digest(copy.edit_key_hash, _hash(body.editKey)):
        raise HTTPException(403, "Only the owner of this copy can change it.")
    db.execute(
        insert(AccountCopy)
        .values(user_id=user.id, copy_id=copy.id, edit_key=body.editKey)
        .on_conflict_do_nothing()
    )
    db.commit()
