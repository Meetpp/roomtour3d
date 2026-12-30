"""Visits and clicks on a shared home, and the numbers of the Activity page (F13)."""

import hashlib
from collections import Counter
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import and_, func, select, union
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.access import visitor
from app.auth import current_user
from app.db import get_db
from app.models import Event, Lead, Membership, Plan, Role, User
from app.routers.leads import (
    LookedOut,
    SharedFrom,
    find_shared,
    looked_at,
    project_names,
    receiver_of,
    visible_to,
)

router = APIRouter(tags=["activity"])

Db = Annotated[Session, Depends(get_db)]
# The endpoint is open to everybody, so it accepts only known features, and short plain room names.
Feature = Literal[
    "sunlight", "airflow", "weather", "vastu", "furniture", "colours", "floor_view", "area"
]
# Buttons of the share page. They show interest, but they are not features of the home.
Action = Literal["copy_link", "whatsapp", "walk_inside", "pictures", "clip"]
HomeId = Annotated[str, Field(pattern="^[a-z0-9-]{1,60}$")]
# Room names come from the plan of each home, so a new room needs no change here.
RoomName = Annotated[str, Field(pattern=r"^[\p{L}\p{N}][\p{L}\p{M}\p{N} '&./()-]{0,39}$")]
MOST_ACTIVE = 5
LONGEST_LIST = 6
# The rooms and features in the row of one visitor.
LOOKED = 3
# The people who share links. An architect or a buyer does not.
SHARING = [role.value for role in (Role.OWNER, Role.ADMIN, Role.EXECUTIVE, Role.AGENT)]


class EventsIn(SharedFrom):
    visitor_id: UUID
    visit_id: UUID
    # Every click, in order. An empty list only counts the visit.
    clicks: Annotated[list[Feature], Field(max_length=50)] = []
    rooms: Annotated[list[RoomName], Field(max_length=50)] = []
    actions: Annotated[list[Action], Field(max_length=50)] = []
    # The plans of a share link that the visitor opened. A buyer sees each plan as one unit.
    plans: Annotated[list[UUID], Field(max_length=50)] = []


@router.post("/events", status_code=202)
def save_events(
    body: EventsIn, db: Db, user: Annotated[User | None, Depends(visitor)]
) -> dict[str, str]:
    """The web app calls this only after the visitor agrees. It sends clicks in groups."""
    shared = find_shared(db, body, user)
    # The business looks at its own homes too. That is not interest of a buyer.
    if receiver_of(shared, user) == "open":
        same = {
            "home_id": shared.home_id,
            "organization_id": shared.organization_id,
            "member_id": shared.member_id,
            "visitor_id": str(body.visitor_id),
            "visit_id": str(body.visit_id),
        }
        # Each group repeats the visit, and so does a refresh. The unique index keeps the first one.
        db.execute(
            insert(Event).values(action="visit", target_type="home", **same).on_conflict_do_nothing()
        )
        db.add_all(Event(action="click", target_type="feature", target=name, **same) for name in body.clicks)
        db.add_all(Event(action="click", target_type="room", target=name, **same) for name in body.rooms)
        db.add_all(Event(action="click", target_type="action", target=name, **same) for name in body.actions)
        if body.plans:
            # Only a plan of this project. The endpoint is open to everybody.
            opened = select(Plan.id).where(
                Plan.project_id == shared.home_id, Plan.id.in_({str(id) for id in body.plans})
            )
            db.add_all(
                Event(action="view", target_type="plan", target=id, **same) for id in db.scalars(opened).all()
            )
        db.commit()
    return {"status": "received"}


class FeatureOut(BaseModel):
    id: str
    clicks: int


class ActionOut(BaseModel):
    id: str
    clicks: int


class VisitorOut(BaseModel):
    code: str
    name: str | None  # Only of a person who sent the form.
    home_id: str
    home_name: str | None
    owner: str | None
    opens: int
    clicks: int  # On features, rooms and buttons.
    looked: list[LookedOut]  # The most opened first.
    likes_first: bool  # The first one has clearly more clicks than the second.
    call: Literal["asked", "booked", "none"]


class RoomOut(BaseModel):
    name: str
    clicks: int


class HomeOut(BaseModel):
    id: str
    name: str | None  # Only of a project. The web app knows the names of the sample homes.


class TopHomeOut(HomeOut):
    opens: int


class TopUnitOut(BaseModel):
    id: str
    name: str
    home_name: str | None
    opens: int


class PersonOut(BaseModel):
    id: str
    name: str


class ResultOut(PersonOut):
    visitors: int
    opens: int
    interested: int
    booked: int


class ActivityOut(BaseModel):
    # The choices of the two filters. They do not depend on the filters themselves.
    homes: list[HomeOut]
    people: list[PersonOut]
    visitors: int
    link_opens: int
    interested: int
    features: list[FeatureOut]
    actions: list[ActionOut]
    # The next four have the highest number first.
    rooms: list[RoomOut]
    top_homes: list[TopHomeOut]
    top_units: list[TopUnitOut]
    results: list[ResultOut]
    most_active: list[VisitorOut]


def _visitor(rows: list, lead: Lead | None, visitor_id: str, home_names: dict[str, str]) -> VisitorOut:
    clicks, places, opens = Counter(), Counter(), 0
    for row in rows:
        places[(row.home_id, row.owner)] += row.count
        if row.action == "visit":
            opens += row.count
        else:
            clicks[(row.target_type, row.target)] += row.count
    home_id, owner = places.most_common(1)[0][0]
    # A button such as "Copy the link" is not a thing that a person likes about a home.
    liked = Counter({key: count for key, count in clicks.items() if key[0] != "action"})
    looked = looked_at(liked, LOOKED)
    # One tap says nothing yet, and two taps on two rooms neither.
    likes_first = bool(looked) and looked[0].clicks >= 2 * (looked[1].clicks if len(looked) > 1 else 1)
    return VisitorOut(
        code=hashlib.sha256(visitor_id.encode()).hexdigest()[:4].upper(),
        name=lead.name if lead else None,
        home_id=home_id,
        home_name=home_names.get(home_id),
        owner=owner,
        opens=opens,
        clicks=clicks.total(),
        looked=looked,
        likes_first=likes_first,
        call="none" if lead is None else "booked" if lead.status == "booked" else "asked",
    )


@router.get("/activity")
def activity(
    db: Db,
    user: Annotated[User, Depends(current_user)],
    # The browser sends the start, because only it knows when "today" began for this person.
    since: AwareDatetime,
    home_id: HomeId | None = None,
    member_id: UUID | None = None,
) -> ActivityOut:
    mine, my_leads = visible_to(user, Event), visible_to(user, Lead)
    homes = db.scalars(union(select(Event.home_id).where(mine), select(Lead.home_id).where(my_leads))).all()
    home_names = project_names(db, user, homes)
    # Everybody who can share, also with no visits yet, and a person who has visits from an earlier role.
    members = union(
        select(Membership.user_id).where(visible_to(user, Membership), Membership.role.in_(SHARING)),
        select(Event.member_id).where(mine),
        select(Lead.member_id).where(my_leads),
    )
    people = db.scalars(select(User).where(User.id.in_(members)).order_by(User.name, User.id)).all()

    # A filter only makes the visible part smaller, so a wrong ID never shows another business.
    if home_id:
        mine, my_leads = mine & (Event.home_id == home_id), my_leads & (Lead.home_id == home_id)
    if member_id:
        mine = mine & (Event.member_id == str(member_id))
        my_leads = my_leads & (Lead.member_id == str(member_id))
    mine, my_leads_now = mine & (Event.created_at >= since), my_leads & (Lead.created_at >= since)
    is_visit = Event.action == "visit"
    is_click = Event.action == "click"
    amount = func.count().desc()

    visitors, opens = db.execute(
        select(func.count(Event.visitor_id.distinct()), func.count().filter(is_visit)).where(mine)
    ).one()
    features = db.execute(
        select(Event.target, func.count().label("clicks"))
        .where(mine, is_click, Event.target_type == "feature")
        .group_by(Event.target)
        .order_by(amount, Event.target)
    ).all()
    actions = db.execute(
        select(Event.target, func.count().label("clicks"))
        .where(mine, is_click, Event.target_type == "action")
        .group_by(Event.target)
        .order_by(amount, Event.target)
    ).all()
    rooms = db.execute(
        select(Event.target, func.count())
        .where(mine, is_click, Event.target_type == "room")
        .group_by(Event.target)
        .order_by(amount, Event.target)
        .limit(LONGEST_LIST)
    ).all()
    top_homes = db.execute(
        select(Event.home_id, func.count())
        .where(mine, is_visit)
        .group_by(Event.home_id)
        .order_by(amount, Event.home_id)
        .limit(LONGEST_LIST)
    ).all()
    # A visitor can go back to the same unit. It counts one time for each visit.
    unit_opens = func.count(Event.visit_id.distinct())
    top_units = db.execute(
        select(Plan.id, Plan.name, Event.home_id, unit_opens.label("opens"))
        .join(Plan, and_(Plan.id == Event.target, Plan.project_id == Event.home_id))
        .where(mine, Event.action == "view", Event.target_type == "plan")
        .group_by(Plan.id, Plan.name, Event.home_id)
        .order_by(unit_opens.desc(), Plan.name, Plan.id)
        .limit(LONGEST_LIST)
    ).all()
    visits_of = {
        id: (people_count, opened)
        for id, people_count, opened in db.execute(
            select(Event.member_id, func.count(Event.visitor_id.distinct()), func.count().filter(is_visit))
            .where(mine)
            .group_by(Event.member_id)
        )
    }
    leads_of = {
        id: (asked, booked)
        for id, asked, booked in db.execute(
            select(Lead.member_id, func.count(), func.count().filter(Lead.status == "booked"))
            .where(my_leads_now)
            .group_by(Lead.member_id)
        )
    }
    results = []
    for person in people:
        if member_id and person.id != str(member_id):
            continue
        (seen, opened), (asked, booked) = visits_of.get(person.id, (0, 0)), leads_of.get(person.id, (0, 0))
        results.append(
            ResultOut(
                id=person.id, name=person.name, visitors=seen, opens=opened, interested=asked, booked=booked
            )
        )
    results.sort(key=lambda result: (-result.opens, -result.interested))
    top = db.scalars(
        select(Event.visitor_id)
        .where(mine)
        .group_by(Event.visitor_id)
        .order_by(
            func.count().filter(is_click).desc(), func.count().filter(is_visit).desc(), Event.visitor_id
        )
        .limit(MOST_ACTIVE)
    ).all()
    rows = db.execute(
        select(
            Event.visitor_id,
            Event.home_id,
            User.name.label("owner"),
            Event.action,
            Event.target_type,
            Event.target,
            func.count().label("count"),
        )
        .outerjoin(User, User.id == Event.member_id)
        .where(mine, is_visit | is_click, Event.visitor_id.in_(top))
        .group_by(Event.visitor_id, Event.home_id, User.id, Event.action, Event.target_type, Event.target)
        .order_by(Event.home_id, Event.target_type, Event.target)
    ).all()
    names = {
        lead.visitor_id: lead
        for lead in db.scalars(
            select(Lead).where(my_leads, Lead.visitor_id.in_(top)).order_by(Lead.updated_at)
        )
    }
    return ActivityOut(
        homes=[HomeOut(id=id, name=home_names.get(id)) for id in sorted(homes)],
        people=[PersonOut(id=person.id, name=person.name) for person in people],
        visitors=visitors,
        link_opens=opens,
        interested=db.scalar(select(func.count()).select_from(Lead).where(my_leads_now)),
        features=[FeatureOut(id=row.target, clicks=row.clicks) for row in features],
        actions=[ActionOut(id=row.target, clicks=row.clicks) for row in actions],
        rooms=[RoomOut(name=name, clicks=clicks) for name, clicks in rooms],
        top_homes=[TopHomeOut(id=id, name=home_names.get(id), opens=opened) for id, opened in top_homes],
        top_units=[
            TopUnitOut(id=row.id, name=row.name, home_name=home_names.get(row.home_id), opens=row.opens)
            for row in top_units
        ],
        results=results,
        most_active=[
            _visitor([row for row in rows if row.visitor_id == id], names.get(id), id, home_names)
            for id in top
        ],
    )
