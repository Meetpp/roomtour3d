"""Booking records (F14): what the buyer and the builder agreed about one home.

The record is a copy that nobody can edit: there is no endpoint for it. The builder confirms the
room sizes, then the buyer confirms on the same device. After that the record also cannot be
deleted: the API answers 409, and a trigger in the database refuses it too (app/models.py).
"""

import hashlib
import json
from collections.abc import Iterable
from datetime import datetime, timezone
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, available_timezones

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import ColumnElement, and_, case, func, or_, select
from sqlalchemy.orm import Session

from app import booking_payments, razorpay
from app.auth import current_user, role_of
from app.config import settings
from app.credits import spend
from app.currencies import CODES, decimals_of
from app.db import get_db
from app.home_format import Home
from app.models import BookingRecord, Lead, LeadHistory, Plan, PlanStatus, User, new_id, now
from app.pagination import Paging, paginate, set_counts
from app.payment_models import BookingPayment
from app.permissions import Action, require
from app.prices import Action as Costs
from app.project_models import Project, ProjectUnit
from app.routers.billing import OrderOut, ResultIn
from app.routers.leads import visible_to
from app.schemas import Input, Text
from app.security import costly_limit

router = APIRouter(tags=["bookings"])

Db = Annotated[Session, Depends(get_db)]
Me = Annotated[User, Depends(current_user)]
LIST_LIMIT = 200
# builder: waits for the builder. buyer: waits for the buyer. confirmed: locked.
Status = Literal["builder", "buyer", "confirmed"]


class BookingIn(Input):
    unit_id: UUID
    # The name on the record. The buyer typed the name of the lead in a hurry.
    buyer: Text(100)
    price: Annotated[float, Field(ge=0.01, le=10**11)]
    currency: Annotated[str, Field(pattern="^[A-Z]{3}$")]


class BuyerIn(Input):
    # The checkbox of the buyer.
    agreed: Literal[True]
    time_zone: Annotated[str, Field(max_length=60)]


class AmountIn(Input):
    # In whole units, as the page shows it: 10000 or 10000.50. The currency is the one of the record.
    amount: Annotated[float, Field(ge=1, le=10**11)]


class BookingPaymentOut(BaseModel):
    amount: float
    currency: str
    paid_at: datetime
    reference: str


class UnitChoice(BaseModel):
    id: str
    number: str
    floor: int
    price: float | None
    currency: str | None
    # Why this unit cannot have a record. Null: it can.
    blocked: Literal["no_plan", "taken"] | None


class ChoicesOut(BaseModel):
    project: str
    units: list[UnitChoice]


class BookingRow(BaseModel):
    id: str
    lead_id: str
    status: Status
    project: str
    unit: str
    floor: int
    buyer: str
    price: float
    currency: str
    created_at: datetime
    buyer_confirmed_at: datetime | None
    time_zone: str | None
    # Of a sample project, so the page can say it.
    is_sample: bool


class BookingOut(BookingRow):
    address: str
    builder: str
    mirrored: bool
    home: Home
    # The price of the unit on the day of the record. The agreed price can be different.
    unit_price: float | None
    unit_currency: str | None
    builder_confirmed_at: datetime | None
    builder_confirmed_by: str | None
    hash: str | None
    # False: a value in the database is not the one that both confirmed.
    unchanged: bool | None
    # The test payment of the booking amount. It is not a part of the locked record.
    payment: BookingPaymentOut | None
    payments_ready: bool


def _hash(record: BookingRecord) -> str:
    """The same values always give the same hash: sorted names, and times in UTC."""

    def moment(value: datetime | None) -> str | None:
        return value and value.astimezone(timezone.utc).isoformat()

    values: dict[str, Any] = {
        "id": record.id,
        "organization_id": record.organization_id,
        "lead_id": record.lead_id,
        "unit_id": record.unit_id,
        "agreed": record.agreed,
        "created_by": record.created_by,
        "created_at": moment(record.created_at),
        "builder_confirmed_at": moment(record.builder_confirmed_at),
        "builder_confirmed_by": record.builder_confirmed_by,
        "buyer_confirmed_at": moment(record.buyer_confirmed_at),
        "time_zone": record.time_zone,
    }
    text = json.dumps(values, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(text.encode()).hexdigest()


def _samples(db: Session, records: Iterable[BookingRecord]) -> set[str]:
    """The IDs of the records that belong to a sample project."""
    return set(
        db.scalars(
            select(BookingRecord.id)
            .join(Lead, Lead.id == BookingRecord.lead_id)
            .join(Project, Project.id == Lead.home_id)
            .where(BookingRecord.id.in_([record.id for record in records]), Project.is_sample)
        )
    )


def _row(record: BookingRecord, samples: set[str]) -> dict[str, Any]:
    agreed = record.agreed
    if record.buyer_confirmed_at:
        status = "confirmed"
    else:
        status = "buyer" if record.builder_confirmed_at else "builder"
    return dict(
        id=record.id, lead_id=record.lead_id, status=status, project=agreed["project"], unit=agreed["unit"],
        floor=agreed["floor"], buyer=agreed["buyer"], price=float(agreed["price"]), currency=agreed["currency"],
        created_at=record.created_at, buyer_confirmed_at=record.buyer_confirmed_at, time_zone=record.time_zone, is_sample=record.id in samples,
    )  # fmt: skip


def _out(db: Session, record: BookingRecord) -> BookingOut:
    agreed = record.agreed
    paid = booking_payments.paid_for(db, record.id)
    return BookingOut(
        **_row(record, _samples(db, [record])),
        address=agreed["address"],
        builder=agreed["builder"],
        mirrored=agreed["mirrored"],
        home=agreed["home"],
        unit_price=agreed.get("unit_price"),
        unit_currency=agreed.get("unit_currency"),
        builder_confirmed_at=record.builder_confirmed_at,
        builder_confirmed_by=record.builder_confirmed_by,
        hash=record.hash,
        unchanged=_hash(record) == record.hash if record.hash else None,
        payment=paid
        and BookingPaymentOut(
            amount=paid.amount / 10 ** decimals_of(paid.currency),
            currency=paid.currency,
            paid_at=paid.paid_at,
            reference=paid.razorpay_payment_id,
        ),
        payments_ready=razorpay.is_ready(),
    )


def _lead(db: Session, user: User, lead_id: UUID) -> tuple[Lead, Project]:
    require(role_of(user), Action.CREATE_BOOKING)
    lead = db.scalar(select(Lead).where(Lead.id == str(lead_id), visible_to(user)))
    if lead is None:
        raise HTTPException(404, "This lead does not exist.")
    project = db.get(Project, lead.home_id)
    if project is None or project.organization_id != lead.organization_id:
        raise HTTPException(400, "This lead is about a sample home. A booking record needs a home of a project.")
    return lead, project


def _record(db: Session, user: User, booking_id: UUID, lock: bool = False) -> BookingRecord:
    """The same 404 for a record that does not exist and one that this person may not see."""
    require(role_of(user), Action.CREATE_BOOKING)
    query = (
        select(BookingRecord)
        .join(Lead, Lead.id == BookingRecord.lead_id)
        .where(BookingRecord.id == str(booking_id), visible_to(user))
    )
    # Two confirmations at the same time wait for each other.
    record = db.scalar(query.with_for_update(of=BookingRecord) if lock else query)
    if record is None:
        raise HTTPException(404, "This booking record does not exist.")
    return record


def _can_be_agreed(plan: Plan | None) -> bool:
    """A record needs checked rooms with real sizes."""
    home = plan.home if plan and plan.status == PlanStatus.READY.value else None
    return bool(home and home.get("rooms") and home.get("sizesKnown"))


@router.get("/leads/{lead_id}/units")
def units_for_booking(lead_id: UUID, db: Db, user: Me) -> ChoicesOut:
    """The units of the project of this lead, for the form "Create booking record"."""
    _, project = _lead(db, user, lead_id)
    rows = db.execute(
        select(ProjectUnit, Plan)
        .outerjoin(Plan, Plan.id == ProjectUnit.plan_id)
        .where(ProjectUnit.project_id == project.id)
        .order_by(ProjectUnit.floor, func.length(ProjectUnit.number), ProjectUnit.number)
    ).all()
    taken = set(
        db.scalars(select(BookingRecord.unit_id).where(BookingRecord.unit_id.in_([unit.id for unit, _ in rows])))
    )
    return ChoicesOut(
        project=project.name,
        units=[
            UnitChoice(
                id=unit.id, number=unit.number, floor=unit.floor, currency=unit.currency,
                price=None if unit.price is None else float(unit.price),
                blocked="taken" if unit.id in taken else None if _can_be_agreed(plan) else "no_plan",
            )
            for unit, plan in rows
        ],
    )  # fmt: skip


@router.post("/leads/{lead_id}/booking", status_code=201)
def create_booking(lead_id: UUID, body: BookingIn, db: Db, user: Me) -> BookingOut:
    lead, project = _lead(db, user, lead_id)
    # Two people, or two clicks, wait for each other.
    db.refresh(project, with_for_update=True)
    mine = db.scalar(select(BookingRecord).where(BookingRecord.lead_id == lead.id))
    if mine:
        if mine.unit_id == str(body.unit_id):
            return _out(db, mine)
        raise HTTPException(409, f"This lead already has a booking record, for unit {mine.agreed['unit']}.")
    unit = db.get(ProjectUnit, str(body.unit_id))
    if unit is None or unit.project_id != project.id:
        raise HTTPException(404, "We cannot find this unit.")
    if db.scalar(select(BookingRecord.id).where(BookingRecord.unit_id == unit.id)):
        raise HTTPException(409, f"Unit {unit.number} already has a booking record.")
    plan = db.get(Plan, unit.plan_id) if unit.plan_id else None
    if not _can_be_agreed(plan):
        raise HTTPException(400, f"Unit {unit.number} has no finished plan with sizes. Finish its plan first.")
    record = BookingRecord(
        organization_id=lead.organization_id,
        lead_id=lead.id,
        unit_id=unit.id,
        created_by=user.id,
        agreed={
            "project": project.name,
            "address": project.address,
            "unit": unit.number,
            "floor": unit.floor,
            "mirrored": unit.mirrored,
            "price": f"{Decimal(str(body.price)):.2f}",
            "currency": body.currency,
            "unit_price": None if unit.price is None else f"{unit.price:.2f}",
            "unit_currency": unit.currency,
            "buyer": body.buyer,
            "builder": lead.organization.name,
            "plan": plan.name,
            "plan_file_hash": plan.file_hash,
            "home": plan.home,
        },
    )
    db.add(record)
    # One time for each lead: a draft can be deleted and made again.
    spend(db, user, Costs.BOOKING_RECORD, lead.id)
    db.commit()
    return _out(db, record)


def _search(text: str) -> ColumnElement[bool]:
    """Each word is in the name of the buyer, the project or the unit ("Unit 606")."""
    agreed = BookingRecord.agreed
    fields = (agreed["buyer"].as_string(), agreed["project"].as_string(), "unit " + agreed["unit"].as_string())
    return and_(
        True,
        *(or_(*(func.lower(field).contains(word, autoescape=True) for field in fields)) for word in text.lower().split()),
    )


@router.get("/bookings")
def list_bookings(
    db: Db,
    user: Me,
    response: Response,
    paging: Paging,
    status: Status | None = None,
    q: Annotated[str, Query(max_length=100)] = "",
) -> list[BookingRow]:
    """The records of the leads that this person sees. The newest first. X-Status-Counts is for the same search."""
    require(role_of(user), Action.CREATE_BOOKING)
    found = visible_to(user) & _search(q)
    state = case(
        (BookingRecord.buyer_confirmed_at.is_not(None), "confirmed"),
        (BookingRecord.builder_confirmed_at.is_not(None), "buyer"),
        else_="builder",
    )
    states = select(state.label("state")).join(Lead, Lead.id == BookingRecord.lead_id).where(found).subquery()
    counts = db.execute(select(states.c.state, func.count()).group_by(states.c.state)).all()
    set_counts(response, {name: amount for name, amount in counts})
    query = (
        select(BookingRecord)
        .join(Lead, Lead.id == BookingRecord.lead_id)
        .where(found & (state == status) if status else found)
        .order_by(BookingRecord.created_at.desc(), BookingRecord.id)
    )
    records = paginate(db, response, paging, query, old_limit=LIST_LIMIT)
    samples = _samples(db, records)
    return [BookingRow(**_row(record, samples)) for record in records]


@router.get("/bookings/{booking_id}")
def one_booking(booking_id: UUID, db: Db, user: Me) -> BookingOut:
    return _out(db, _record(db, user, booking_id))


@router.post("/bookings/{booking_id}/builder")
def confirm_as_builder(booking_id: UUID, db: Db, user: Me) -> BookingOut:
    """All room sizes with one button. A second click changes nothing."""
    record = _record(db, user, booking_id, lock=True)
    if record.builder_confirmed_at is None:
        record.builder_confirmed_at, record.builder_confirmed_by = now(), user.name
        db.commit()
    return _out(db, record)


@router.post("/bookings/{booking_id}/buyer")
def confirm_as_buyer(booking_id: UUID, body: BuyerIn, db: Db, user: Me) -> BookingOut:
    """Locks the record and books the lead. A second click changes nothing."""
    if body.time_zone not in available_timezones():
        raise HTTPException(400, "We do not know this time zone.")
    record = _record(db, user, booking_id, lock=True)
    if record.buyer_confirmed_at:
        return _out(db, record)
    if record.builder_confirmed_at is None:
        raise HTTPException(409, "The builder must confirm the room sizes first.")
    record.buyer_confirmed_at, record.time_zone = now(), body.time_zone
    record.hash = _hash(record)
    lead = db.get_one(Lead, record.lead_id, with_for_update=True)
    # The day on the calendar of the buyer, not the day in UTC.
    day = record.buyer_confirmed_at.astimezone(ZoneInfo(body.time_zone)).date()
    lead.status, lead.booked_on, lead.call_at, lead.updated_at = "booked", day, None, now()
    db.add(
        LeadHistory(
            lead_id=lead.id, status="booked", booked_on=day, changed_by=user.id,
            note=f"Booking record of unit {record.agreed['unit']}",
        )
    )  # fmt: skip
    db.commit()
    return _out(db, record)


@router.delete("/bookings/{booking_id}", status_code=204)
def delete_booking(booking_id: UUID, db: Db, user: Me) -> None:
    """Only a draft, for example with a wrong price. Then the person creates a new one."""
    record = _record(db, user, booking_id, lock=True)
    if record.buyer_confirmed_at:
        raise HTTPException(409, "Both sides confirmed this booking record. Nobody can change or delete it.")
    db.delete(record)
    db.commit()


@router.post("/bookings/{booking_id}/payment", status_code=201)
@costly_limit
def start_payment(request: Request, booking_id: UUID, body: AmountIn, db: Db, user: Me) -> OrderOut:
    """A Razorpay order for the booking amount. Test mode only: app/razorpay.py refuses a live key."""
    record = _record(db, user, booking_id)
    if record.buyer_confirmed_at is None:
        raise HTTPException(409, "Both sides must confirm the record before a payment.")
    if booking_payments.paid_for(db, record.id):
        raise HTTPException(409, "The booking amount is already paid.")
    currency = record.agreed["currency"]
    if currency not in CODES:
        raise HTTPException(400, f"Razorpay does not take {currency}.")
    asked = Decimal(str(body.amount))
    if asked > Decimal(record.agreed["price"]):
        raise HTTPException(400, "The booking amount cannot be more than the agreed price.")
    amount = asked * 10 ** decimals_of(currency)
    if amount != int(amount):
        raise HTTPException(400, f"This amount has too many decimals for {currency}.")
    payment = BookingPayment(
        id=new_id(), booking_id=record.id, user_id=user.id, amount=int(amount), currency=currency
    )
    name = f"Booking amount, unit {record.agreed['unit']}"
    buyer = db.get_one(Lead, record.lead_id)
    email, phone = buyer.email, buyer.phone
    db.commit()  # Do not keep a database connection while Razorpay answers.
    payment.razorpay_order_id = razorpay.create_order(payment.id, payment.amount, currency)
    db.add(payment)
    db.commit()
    return OrderOut(
        key_id=settings.razorpay_key_id,
        order_id=payment.razorpay_order_id,
        name=name,
        amount=payment.amount,
        currency=currency,
        email=email,
        phone=phone,
    )


@router.post("/bookings/{booking_id}/payment/verify")
def verify_booking_payment(booking_id: UUID, body: ResultIn, db: Db, user: Me) -> BookingOut:
    """The browser reports a payment. 402: Razorpay did not take the money."""
    record = _record(db, user, booking_id)
    payment = db.scalar(
        select(BookingPayment).where(
            BookingPayment.razorpay_order_id == body.order_id, BookingPayment.booking_id == record.id
        )
    )
    if payment is None:
        raise HTTPException(404, "This payment does not exist.")
    if not razorpay.is_genuine(payment.razorpay_order_id, body.payment_id, body.signature):
        raise HTTPException(400, "This payment result is not genuine.")
    if not booking_payments.confirm(db, payment, body.payment_id):
        raise HTTPException(402, "Razorpay did not take this payment.")
    return _out(db, record)
