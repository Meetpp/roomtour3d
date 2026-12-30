"""Leads (F20): the "I am interested" form, and the lead list of a business."""

import re
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Annotated, Literal
from uuid import UUID

import phonenumbers
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import AfterValidator, AwareDatetime, BaseModel, Field, model_validator
from sqlalchemy import ColumnElement, and_, func, or_, select
from sqlalchemy.orm import aliased
from sqlalchemy.orm import Session, selectinload

from app import policy
from app.access import check_link, visitor
from app.account_rules import UserError
from app.auth import current_user, role_of
from app.config import settings
from app.db import get_db
from app.models import Event, Lead, LeadHistory, Membership, Organization, OrgStatus, Role, User, now
from app.permissions import Action, require
from app.project_models import Project, ShareLink
from app.schemas import Email, Input, Text
from app.pagination import Paging, paginate, set_counts
from app.security import limiter

router = APIRouter(tags=["leads"])

Db = Annotated[Session, Depends(get_db)]
Status = Literal["new", "discussion", "hold", "issue", "call_again", "booked"]
LIST_LIMIT = 200
# The most opened rooms and features that a lead shows.
LOOKED = 5
# A later date for a call or a booking is a typing mistake, such as the year 9999.
LATEST = timedelta(days=366)
# How long after the form a buyer can still accept the count of the visit.
LATE_ANSWER = timedelta(days=1)
# The names in apps/web/src/features/F4-F8/home.ts, only for the search. A test compares them.
SAMPLE_HOMES = {"bungalow-ahmedabad": "Garden bungalow", "flat-london": "Riverside flat"}


def _name(value: str) -> str:
    if sum(letter.isalpha() for letter in value) < 2:
        raise ValueError("not a name")
    return value


def _phone(value: str) -> str:
    """The web app sends the country code too, for example +919876543210, so the team can call any country."""
    try:
        number = phonenumbers.parse(value) if re.fullmatch(r"\+[0-9\s().-]+", value) else None
    except phonenumbers.NumberParseException:
        number = None
    if number is None or not phonenumbers.is_valid_number(number):
        raise UserError("This phone number is not correct. Check the digits and the country code.")
    return phonenumbers.format_number(number, phonenumbers.PhoneNumberFormat.E164)


class SharedFrom(Input):
    """Which home, and whose link: a share link (/s/<key>), or a sample home with the ID of a member."""

    link: Annotated[str, Field(pattern=r"^[A-Za-z0-9._-]{1,64}$")] | None = None
    # Too short for the ID of a project. A project opens only through its link.
    home_id: Annotated[str, Field(pattern="^[a-z0-9-]{1,30}$")] | None = None
    ref: UUID | None = None

    @model_validator(mode="after")
    def one_home(self):
        if bool(self.link) == bool(self.home_id) or (self.link and self.ref):
            raise ValueError("Send a link or a home.")
        return self


class InterestIn(SharedFrom):
    name: Annotated[Text(100), AfterValidator(_name)]
    # The team calls the buyer, so the phone number is required.
    phone: Annotated[Text(20), AfterValidator(_phone)]
    email: Email | None = None
    # The checkbox of the form (FR-20.2). Without it nothing is saved.
    agreed: bool = False
    # Only from a visitor who agreed to be counted (F13).
    visitor_id: UUID | None = None


class VisitorIn(Input):
    request_id: UUID
    visitor_id: UUID


class StatusIn(Input):
    status: Status
    call_at: AwareDatetime | None = None
    booked_on: date | None = None
    note: Text(500) | None = None


class HistoryOut(BaseModel):
    at: datetime
    status: str
    note: str | None
    by: str | None  # Nobody when the buyer sent the form.
    call_at: datetime | None
    booked_on: date | None


class LookedOut(BaseModel):
    """A room or a feature that a visitor opened, and how many times."""

    kind: Literal["feature", "room"]
    name: str
    clicks: int


class LeadOut(BaseModel):
    id: str
    home_id: str
    home_name: str | None  # Only of a project. The web app knows the names of the sample homes.
    name: str
    email: str | None
    phone: str | None
    owner: str | None
    business: str | None  # An agent can work for more than one.
    status: str
    call_at: datetime | None
    booked_on: date | None
    booking_id: str | None  # Its booking record (F14).
    booking_locked: bool  # Both sides confirmed the record, so the lead stays booked.
    # The most opened first. Null when the buyer did not agree to be counted.
    looked: list[LookedOut] | None
    history: list[HistoryOut]


# How many times each (kind, name) was opened.
Clicks = Counter[tuple[str, str]]


def looked_at(clicks: Clicks, limit: int) -> list[LookedOut]:
    top = sorted(clicks.items(), key=lambda item: (-item[1], item[0]))[:limit]
    return [LookedOut(kind=kind, name=name, clicks=count) for (kind, name), count in top]


def looks_of(db: Session, user: User, leads: Iterable[Lead]) -> dict[tuple[str, str], Clicks]:
    """What each buyer opened in the home of the lead, from the visits that this person may see."""
    visitors = {lead.visitor_id for lead in leads if lead.visitor_id}
    looks: dict[tuple[str, str], Clicks] = {}
    if not visitors:
        return looks
    rows = db.execute(
        select(Event.visitor_id, Event.home_id, Event.target_type, Event.target, func.count())
        .where(
            visible_to(user, Event),
            Event.visitor_id.in_(visitors),
            Event.action == "click",
            Event.target_type.in_(("feature", "room")),
        )
        .group_by(Event.visitor_id, Event.home_id, Event.target_type, Event.target)
    )
    for visitor_id, home_id, kind, name, count in rows:
        looks.setdefault((visitor_id, home_id), Counter())[kind, name] = count
    return looks


def _out(lead: Lead, names: dict[str, str], looks: dict[tuple[str, str], Clicks]) -> LeadOut:
    return LeadOut(
        id=lead.id,
        home_id=lead.home_id,
        home_name=names.get(lead.home_id),
        name=lead.name,
        email=lead.email,
        phone=lead.phone,
        owner=lead.member.name if lead.member else None,
        business=lead.organization.name if lead.organization else None,
        status=lead.status,
        call_at=lead.call_at,
        booked_on=lead.booked_on,
        booking_id=lead.booking.id if lead.booking else None,
        booking_locked=_is_locked(lead),
        looked=looked_at(looks.get((lead.visitor_id, lead.home_id), Counter()), LOOKED) if lead.visitor_id else None,
        history=[
            HistoryOut(
                at=item.created_at,
                status=item.status,
                note=item.note,
                by=item.person.name if item.person else None,
                call_at=item.call_at,
                booked_on=item.booked_on,
            )
            for item in lead.history
        ],
    )


def approved_businesses(user: User) -> list[str]:
    return [
        membership.organization_id
        for membership in user.memberships
        if membership.organization.status == OrgStatus.APPROVED.value
    ]


def project_names(db: Session, user: User, home_ids: Iterable[str]) -> dict[str, str]:
    """The names of the projects in this list, only those of the businesses of this person."""
    rows = db.execute(
        select(Project.id, Project.name).where(
            Project.id.in_(set(home_ids)), Project.organization_id.in_(approved_businesses(user))
        )
    )
    return {id: name for id, name in rows}


@dataclass
class Shared:
    """Where a visit or a lead belongs. With no business, nobody can see it."""

    home_id: str
    organization_id: str | None
    member_id: str | None


def find_shared(db: Session, body: SharedFrom, user: User | None) -> Shared:
    if body.link:
        link = db.get(ShareLink, body.link)
        if link is None:
            raise HTTPException(404, "This link does not work.")
        project = db.get_one(Project, link.project_id)
        check_link(db, user, project)  # The same rule as for opening the home.
        return Shared(project.id, project.organization_id, link.user_id)
    member = _receiver(db, body.ref)
    return Shared(
        body.home_id, member.organization_id if member else None, member.user_id if member else None
    )


def _receiver(db: Session, ref: UUID | None) -> Membership | None:
    """Only for the sample homes at /homes: the member in the address, or the owner in the settings."""
    # A sample home belongs to nobody, so for an agent of more businesses the first one counts.
    member = db.scalar(
        select(Membership)
        .join(Organization)
        .where(Membership.user_id == str(ref), Organization.status == OrgStatus.APPROVED.value)
        .order_by(Membership.created_at)
        .limit(1)
    )
    if member is None:
        email = settings.sample_homes_owner.strip().lower()
        user = db.scalar(select(User).where(User.email == email)) if email else None
        member = user.membership if user else None
    return member


# open: the form shows. own: a person of this business looks. closed: nobody would see the lead.
Receiver = Literal["open", "own", "closed"]


def receiver_of(shared: Shared, user: User | None) -> Receiver:
    if shared.organization_id is None:
        return "closed"
    own = user and any(mine.organization_id == shared.organization_id for mine in user.memberships)
    return "own" if own else "open"


@router.post("/leads/receiver")
def lead_receiver(
    body: SharedFrom, db: Db, user: Annotated[User | None, Depends(visitor)]
) -> dict[str, Receiver]:
    """The page asks this first, so it never collects a name and a phone number for nobody."""
    return {"receiver": receiver_of(find_shared(db, body, user), user)}


@router.post("/leads", status_code=201)
@limiter.limit("30/minute")
def send_interest(
    request: Request, body: InterestIn, db: Db, user: Annotated[User | None, Depends(visitor)]
) -> dict[str, str]:
    """Open to everybody, so the answer never says if this person is already a lead."""
    if not body.agreed:
        raise HTTPException(400, "Agree that the sales team can contact you. Without it, we save nothing.")
    shared = find_shared(db, body, user)
    receiver = receiver_of(shared, user)
    if receiver == "closed":
        raise HTTPException(400, "This home has no sales team, so your request was not saved.")
    if receiver == "own":
        raise HTTPException(400, "You work for the builder of this home, so you cannot ask for a call.")
    # Two sends at the same moment must not make two leads.
    db.execute(select(func.pg_advisory_xact_lock(func.hashtext(f"leads:{shared.home_id}"))))
    same = [
        column == value
        for column, value in ((Lead.email, body.email), (Lead.phone, body.phone))
        if value
    ]
    lead = db.scalar(
        select(Lead).where(Lead.home_id == shared.home_id, or_(*same)).order_by(Lead.created_at).limit(1)
    )
    visitor_id = str(body.visitor_id) if body.visitor_id else None
    note = None
    if lead is None:
        lead = Lead(
            home_id=shared.home_id,
            organization_id=shared.organization_id,
            member_id=shared.member_id,
            name=body.name,
            email=body.email,
            phone=body.phone,
            visitor_id=visitor_id,
        )
        db.add(lead)
        db.flush()
    else:
        # Anybody can type the email of another person here. So fill what is empty, never
        # replace a contact, and write a different value in the history for the team.
        new = [
            value
            for value, known in ((body.name, lead.name), (body.email, lead.email), (body.phone, lead.phone))
            if value and known and value != known
        ]
        note = f"Also gave: {', '.join(new)}" if new else None
        lead.email = lead.email or body.email
        lead.phone = lead.phone or body.phone
        lead.visitor_id = lead.visitor_id or visitor_id
        lead.updated_at = now()
    asked = LeadHistory(lead_id=lead.id, status="interested", note=note)
    db.add(asked)
    policy.agree_to_contact(db, visitor_id)
    db.commit()
    # The ID of this one request, new each time, so it does not say if the lead was there before.
    return {"status": "received", "request_id": asked.id}


@router.post("/leads/visitor")
@limiter.limit("30/minute")
def connect_visitor(request: Request, body: VisitorIn, db: Db) -> dict[str, str]:
    """The buyer accepted the count of the visit after the form. Open to everybody, and the answer is always the same."""
    lead = db.scalar(
        select(Lead)
        .join(LeadHistory, LeadHistory.lead_id == Lead.id)
        .where(
            LeadHistory.id == str(body.request_id),
            LeadHistory.status == "interested",
            LeadHistory.created_at > now() - LATE_ANSWER,
        )
    )
    # Never replace a visitor who is known.
    if lead and lead.visitor_id is None:
        lead.visitor_id = str(body.visitor_id)
        db.commit()
    return {"status": "received"}


def visible_to(user: User, table: type[Lead] | type[Event] | type[Membership] = Lead) -> ColumnElement[bool]:
    """The leads, events or team members this person may see. One rule for both pages."""
    member_id = table.user_id if table is Membership else table.member_id
    businesses = approved_businesses(user)
    if not businesses:
        raise HTTPException(403, "Your account cannot see this page.")
    in_business = table.organization_id.in_(businesses)
    role = role_of(user)
    if role in (Role.OWNER, Role.ADMIN):
        return in_business
    if role is Role.EXECUTIVE:
        agents = select(Membership.user_id).where(
            Membership.organization_id.in_(businesses),
            Membership.invited_by == user.id,
            Membership.role == Role.AGENT.value,
        )
        return in_business & or_(member_id == user.id, member_id.in_(agents))
    if role is Role.AGENT:
        return in_business & (member_id == user.id)
    raise HTTPException(403, "Your role cannot see this page.")


def _search(user: User, text: str) -> ColumnElement[bool]:
    """Each word is in the name, email, phone, home (name or id) or owner. A number also finds a phone without spaces."""
    owner = aliased(User)
    home = select(Project.name).where(
        Project.id == Lead.home_id, Project.organization_id.in_(approved_businesses(user))
    ).scalar_subquery()
    owner_name = select(owner.name).where(owner.id == Lead.member_id).scalar_subquery()
    digits = re.sub(r"[\s().-]", "", text.strip())
    if re.fullmatch(r"\+?\d{3,}", digits):
        number = digits.lstrip("+")
        # A local number often has a 0 in front, but it is saved with the country code: 098765 43210 is +919876543210.
        local = number.lstrip("0")
        return Lead.phone.contains(local if len(local) >= 7 else number, autoescape=True)
    # A short word such as "2" is in almost every phone number and ID, so it looks only at the names.
    words = [
        or_(Lead.home_id.in_([id for id, name in SAMPLE_HOMES.items() if word in name.lower()]),
            *(func.lower(func.coalesce(field, "")).contains(word, autoescape=True)
              for field in (Lead.name, Lead.email, home, owner_name,
                            *((Lead.phone, Lead.home_id) if len(word) >= 3 else ()))))
        for word in text.lower().split()
    ]  # fmt: skip
    return and_(*words)


def _is_locked(lead: Lead) -> bool:
    return bool(lead.booking and lead.booking.buyer_confirmed_at)


@router.get("/leads")
def list_leads(
    db: Db,
    user: Annotated[User, Depends(current_user)],
    response: Response,
    paging: Paging,
    status: Status | None = None,
    q: Annotated[str, Query(max_length=100)] = "",
) -> list[LeadOut]:
    """Last changed first. X-Status-Counts counts each status for the same search."""
    found = visible_to(user)
    if q.strip():
        found = found & _search(user, q)
    counts = db.execute(select(Lead.status, func.count()).where(found).group_by(Lead.status)).all()
    set_counts(response, {name: amount for name, amount in counts})
    query = (
        select(Lead)
        .where(found & (Lead.status == status) if status else found)
        .options(
            selectinload(Lead.history).selectinload(LeadHistory.person),
            selectinload(Lead.member),
            selectinload(Lead.organization),
        )
        .order_by(Lead.updated_at.desc(), Lead.id)
    )
    leads = paginate(db, response, paging, query, old_limit=LIST_LIMIT)
    names = project_names(db, user, (lead.home_id for lead in leads))
    looks = looks_of(db, user, leads)
    return [_out(lead, names, looks) for lead in leads]


@router.get("/leads/{lead_id}")
def one_lead(lead_id: UUID, db: Db, user: Annotated[User, Depends(current_user)]) -> LeadOut:
    """For a link to one lead, which can be on any page of the list."""
    lead = db.scalar(select(Lead).where(Lead.id == str(lead_id), visible_to(user)))
    if lead is None:
        raise HTTPException(404, "This lead does not exist.")
    return _out(lead, project_names(db, user, [lead.home_id]), looks_of(db, user, [lead]))


@router.patch("/leads/{lead_id}")
def change_status(
    lead_id: UUID, body: StatusIn, db: Db, user: Annotated[User, Depends(current_user)]
) -> LeadOut:
    # The same 404 for a lead that does not exist and one that this person may not see.
    lead = db.scalar(select(Lead).where(Lead.id == str(lead_id), visible_to(user)).with_for_update())
    if lead is None:
        raise HTTPException(404, "This lead does not exist.")
    if body.status == "call_again":
        if body.call_at is None:
            raise HTTPException(400, "Choose a date and a time for the call.")
        if body.call_at < now().replace(second=0, microsecond=0):
            raise HTTPException(400, "This time is in the past. Choose a later one.")
        if body.call_at > now() + LATEST:
            raise HTTPException(400, "Choose a date in the next 12 months.")
    # The lead and its locked record must say the same. A note is always possible.
    if _is_locked(lead):
        if body.status not in ("booked", lead.status):
            raise HTTPException(409, "The booking record of this lead is locked, so the lead stays booked.")
        if lead.status == "booked" and body.booked_on != lead.booked_on:
            raise HTTPException(409, "The booking record of this lead is locked, so the booking date stays.")
    # A lead that is booked already keeps the choice, so an agent can still add a note.
    if body.status == "booked" and lead.status != "booked":
        require(role_of(user), Action.CREATE_BOOKING)
    if body.status == "booked" and body.booked_on is None:
        raise HTTPException(400, "Choose the booking date.")
    if body.status == "booked" and body.booked_on > (now() + LATEST).date():
        raise HTTPException(400, "Choose a date in the next 12 months.")
    call_at = body.call_at if body.status == "call_again" else None
    booked_on = body.booked_on if body.status == "booked" else None
    # With no change there is nothing to write in the history.
    if body.note or (body.status, call_at, booked_on) != (lead.status, lead.call_at, lead.booked_on):
        lead.status, lead.call_at, lead.booked_on, lead.updated_at = body.status, call_at, booked_on, now()
        db.add(
            LeadHistory(
                lead_id=lead.id,
                status=body.status,
                note=body.note,
                call_at=call_at,
                booked_on=booked_on,
                changed_by=user.id,
            )
        )
        db.commit()
        db.refresh(lead)
    return _out(lead, project_names(db, user, [lead.home_id]), looks_of(db, user, [lead]))
