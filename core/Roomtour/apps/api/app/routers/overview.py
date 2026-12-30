"""The Overview pages.

GET /overview: the numbers of one business, for its owner and admins.
GET /admin/overview: the numbers of the whole platform, for the Room Tour 3D admin.
"""

from datetime import date, datetime, timedelta
from typing import Annotated
from zoneinfo import ZoneInfo, available_timezones

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import Date, cast, func, select
from sqlalchemy.orm import Session

from app.ai_settings import needs_attention
from app.auth import current_user, role_of
from app.currencies import DOLLARS, decimals_of, total_in
from app.db import get_db
from app.models import Event, Lead, Membership, Organization, Plan, Role, User
from app.payment_models import Payment
from app.project_models import Project
from app.routers.auth import platform_admin
from app.routers.leads import approved_businesses

router = APIRouter(tags=["overview"])

Db = Annotated[Session, Depends(get_db)]
Days = Annotated[int, Query(ge=1, le=90)]
# The browser sends its own zone, so "a day" starts at midnight for this person.
Zone = Annotated[str, Query(max_length=64)]
TIMEZONES = available_timezones()
TOP_BUSINESSES = 5


def business_admin(user: Annotated[User, Depends(current_user)]) -> list[str]:
    """The approved businesses of an owner or an admin. Every other role is refused."""
    if role_of(user) not in (Role.OWNER, Role.ADMIN):
        raise HTTPException(403, "Only the owner or an admin can see the overview.")
    businesses = approved_businesses(user)
    if not businesses:
        raise HTTPException(403, "Your business is not approved yet.")
    return businesses


class Count(BaseModel):
    key: str
    count: int


class Window:
    """The last `days` days, counted in the time zone of the person, and the queries on them."""

    def __init__(self, db: Session, days: int, tz: str) -> None:
        if tz not in TIMEZONES:
            raise HTTPException(400, "Unknown time zone.")
        local_now = datetime.now(ZoneInfo(tz))
        self.db = db
        self.days = days
        self.first = local_now.date() - timedelta(days=days - 1)
        # The database does not know every zone name that a browser sends (Chrome still sends
        # "Asia/Calcutta"), so it gets only UTC and today's offset. Near a clock change a day
        # can be one hour off, which is fine for these numbers.
        self.offset = local_now.utcoffset() or timedelta(0)

    def day_of(self, column):
        return cast(func.timezone("UTC", column) + self.offset, Date)

    def in_window(self, column):
        return self.day_of(column) >= self.first

    def per_day(self, column, *where) -> dict[date, int]:
        day = self.day_of(column)
        rows = self.db.execute(select(day, func.count()).where(*where, day >= self.first).group_by(day)).all()
        return {row[0]: row[1] for row in rows}

    def dates(self) -> list[date]:
        return [self.first + timedelta(days=n) for n in range(self.days)]

    def grouped(self, column, *where) -> list[Count]:
        rows = self.db.execute(
            select(column, func.count()).where(*where).group_by(column).order_by(func.count().desc(), column)
        ).all()
        return [Count(key=key, count=count) for key, count in rows]


# --- One business ---


class Totals(BaseModel):
    plans: int
    ready_plans: int
    projects: int
    leads: int
    booked_leads: int
    visitors: int
    visits: int
    members: int


class Day(BaseModel):
    date: date
    plans: int
    leads: int
    visits: int


class OverviewOut(BaseModel):
    days: int
    totals: Totals
    plans_by_status: list[Count]
    leads_by_status: list[Count]
    members_by_role: list[Count]
    daily: list[Day]


@router.get("/overview")
def overview(
    db: Db,
    businesses: Annotated[list[str], Depends(business_admin)],
    days: Days = 30,
    tz: Zone = "UTC",
) -> OverviewOut:
    window = Window(db, days, tz)
    plans_in = Plan.organization_id.in_(businesses)
    leads_in = Lead.organization_id.in_(businesses)
    events_in = Event.organization_id.in_(businesses)
    members_in = Membership.organization_id.in_(businesses)
    is_visit = Event.action == "visit"

    plans, ready = db.execute(
        select(func.count(), func.count().filter(Plan.status == "ready")).where(plans_in)
    ).one()
    leads, booked = db.execute(
        select(func.count(), func.count().filter(Lead.status == "booked")).where(leads_in)
    ).one()
    visitors, visits = db.execute(
        select(func.count(Event.visitor_id.distinct()), func.count().filter(is_visit)).where(
            events_in, window.in_window(Event.created_at)
        )
    ).one()
    projects = db.scalar(
        select(func.count()).select_from(Project).where(Project.organization_id.in_(businesses))
    )
    members = db.scalar(select(func.count()).select_from(Membership).where(members_in))

    plans_per_day = window.per_day(Plan.created_at, plans_in)
    leads_per_day = window.per_day(Lead.created_at, leads_in)
    visits_per_day = window.per_day(Event.created_at, events_in, is_visit)

    return OverviewOut(
        days=days,
        totals=Totals(
            plans=plans,
            ready_plans=ready,
            projects=projects or 0,
            leads=leads,
            booked_leads=booked,
            visitors=visitors,
            visits=visits,
            members=members or 0,
        ),
        plans_by_status=window.grouped(Plan.status, plans_in),
        leads_by_status=window.grouped(Lead.status, leads_in),
        members_by_role=window.grouped(Membership.role, members_in),
        daily=[
            Day(
                date=day,
                plans=plans_per_day.get(day, 0),
                leads=leads_per_day.get(day, 0),
                visits=visits_per_day.get(day, 0),
            )
            for day in window.dates()
        ],
    )


# --- The whole platform ---


class PlatformTotals(BaseModel):
    businesses: int
    pending_businesses: int
    people: int
    new_people: int  # in the chosen days
    plans: int
    ready_plans: int
    projects: int
    leads: int
    visits: int  # in the chosen days
    payments: int  # paid, in the chosen days


class Revenue(BaseModel):
    currency: str  # the choice of the admin in Settings, else US dollars
    decimals: int  # of Razorpay. A browser can have another number for the same currency.
    amount: int  # smallest unit, for example cents
    left_out: int  # payments that `amount` does not include: their currency has no exchange rate now


class TopBusiness(BaseModel):
    id: str
    name: str
    city: str
    plans: int
    leads: int


class PlatformDay(BaseModel):
    date: date
    people: int
    businesses: int
    plans: int
    payments: int


class PlatformOverviewOut(BaseModel):
    days: int
    totals: PlatformTotals
    # Paid in the chosen days, in every currency, as one amount in the currency of the admin.
    revenue: Revenue
    businesses_by_status: list[Count]
    plans_by_status: list[Count]
    people_by_role: list[Count]
    top_businesses: list[TopBusiness]
    daily: list[PlatformDay]
    # The selected AI is not ready or its last answer was an error. The page "Plan reading" shows more.
    plan_reading_problem: bool


@router.get("/admin/overview")
def platform_overview(
    db: Db, admin: Annotated[User, Depends(platform_admin)], days: Days = 30, tz: Zone = "UTC"
) -> PlatformOverviewOut:
    window = Window(db, days, tz)
    currency = admin.currency or DOLLARS.code
    people_in = ~User.is_platform_admin
    paid = Payment.status == "paid"
    paid_now = paid & window.in_window(Payment.paid_at)

    businesses, pending = db.execute(
        select(
            func.count().filter(Organization.status == "approved"),
            func.count().filter(Organization.status == "pending"),
        )
    ).one()
    people, new_people = db.execute(
        select(func.count(), func.count().filter(window.in_window(User.created_at))).where(people_in)
    ).one()
    plans, ready = db.execute(select(func.count(), func.count().filter(Plan.status == "ready"))).one()
    projects = db.scalar(select(func.count()).select_from(Project).where(~Project.is_sample))
    leads = db.scalar(select(func.count()).select_from(Lead))
    visits = db.scalar(
        select(func.count()).where(Event.action == "visit", window.in_window(Event.created_at))
    )
    paid_in = db.execute(
        select(Payment.currency, func.sum(Payment.amount), func.count()).where(paid_now).group_by(Payment.currency)
    ).all()

    # A person in a business has the role of the business. A person with no business works alone.
    roles = window.grouped(Membership.role)
    alone = db.scalar(
        select(func.count()).where(people_in, ~select(Membership.user_id).where(Membership.user_id == User.id).exists())
    )
    if alone:
        roles = sorted([*roles, Count(key=Role.INDIVIDUAL.value, count=alone)], key=lambda row: -row.count)

    plan_count = select(func.count()).where(Plan.organization_id == Organization.id).scalar_subquery()
    lead_count = select(func.count()).where(Lead.organization_id == Organization.id).scalar_subquery()
    top = db.execute(
        select(Organization.id, Organization.name, Organization.city, plan_count, lead_count)
        .where(Organization.status == "approved")
        .order_by(plan_count.desc(), lead_count.desc(), Organization.name)
        .limit(TOP_BUSINESSES)
    ).all()

    people_per_day = window.per_day(User.created_at, people_in)
    businesses_per_day = window.per_day(Organization.created_at)
    plans_per_day = window.per_day(Plan.created_at)
    payments_per_day = window.per_day(Payment.paid_at, paid)
    businesses_by_status = window.grouped(Organization.status)
    plans_by_status = window.grouped(Plan.status)
    plan_reading_problem = needs_attention(db)

    db.commit()  # Do not keep a database connection while Razorpay answers.
    amount, no_rate = total_in(currency, {code: int(total) for code, total, _ in paid_in})

    return PlatformOverviewOut(
        days=days,
        totals=PlatformTotals(
            businesses=businesses,
            pending_businesses=pending,
            people=people,
            new_people=new_people,
            plans=plans,
            ready_plans=ready,
            projects=projects or 0,
            leads=leads or 0,
            visits=visits or 0,
            payments=sum(count for _, _, count in paid_in),
        ),
        revenue=Revenue(
            currency=currency,
            decimals=decimals_of(currency),
            amount=amount,
            left_out=sum(count for code, _, count in paid_in if code in no_rate),
        ),
        businesses_by_status=businesses_by_status,
        plans_by_status=plans_by_status,
        people_by_role=roles,
        top_businesses=[
            TopBusiness(id=id, name=name, city=city, plans=plans, leads=leads)
            for id, name, city, plans, leads in top
        ],
        daily=[
            PlatformDay(
                date=day,
                people=people_per_day.get(day, 0),
                businesses=businesses_per_day.get(day, 0),
                plans=plans_per_day.get(day, 0),
                payments=payments_per_day.get(day, 0),
            )
            for day in window.dates()
        ],
        plan_reading_problem=plan_reading_problem,
    )
