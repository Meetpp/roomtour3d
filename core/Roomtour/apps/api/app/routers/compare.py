"""F12: the units that a buyer can compare, behind one link and on the page "Compare" of an account.

One link opens the units of its own project. It also opens the other projects of the same business
that the sender of the link can open and that are set to "Anyone with the link". So a link never
shows a private project, a project for some people only, or a project that the sender did not get.
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.access import can_open, check_link, visible_projects, visitor
from app.auth import current_user
from app.db import get_db
from app.models import Plan, User, now
from app.project_models import LinkAccess, OpenedLink, Project, ProjectDetails, ProjectUnit, ShareLink
from app.routers.share import SharedPlan, finished, finished_plans, link_of

router = APIRouter(tags=["compare"])

Db = Annotated[Session, Depends(get_db)]
Key = Annotated[str, Path(max_length=1000)]
Visitor = Annotated[User | None, Depends(visitor)]
Me = Annotated[User, Depends(current_user)]

MOST_BUILDINGS = 30  # Of one link, the newest first.
MOST_LINKS = 50  # Of one account, the last opened first.


class UnitToCompare(BaseModel):
    # A plan with no units (F17) is one unit itself. Then this is the id of the plan.
    id: str
    name: str
    floor: int | None
    # The unit is a mirror of its plan.
    mirrored: bool
    plan_id: str
    price: float | None
    currency: str | None


class BuildingToCompare(BaseModel):
    id: str
    # The link that opens the plans of this building.
    link: str
    name: str
    address: str
    is_sample: bool
    floors: int | None
    units: list[UnitToCompare]


class BuilderToCompare(BaseModel):
    """Two units on one screen always have the same builder."""

    # Empty: a person who works alone.
    name: str | None
    buildings: list[BuildingToCompare]


def opened(db: Session, user: User | None, key: str) -> tuple[ShareLink, Project]:
    link = link_of(db, key)
    project = db.get_one(Project, link.project_id)
    check_link(db, user, project)
    return link, project


def other_projects(link: ShareLink, project: Project, sender: User):
    """What the sender can share too. After the sender leaves the business, this finds nothing."""
    return visible_projects(sender).where(
        Project.organization_id == project.organization_id,
        Project.access == LinkAccess.ANYONE.value,
        Project.is_sample == project.is_sample,
        Project.id != project.id,
    )


def projects_of(db: Session, link: ShareLink, project: Project) -> list[Project]:
    if project.organization_id is None:
        return [project]
    others = (
        other_projects(link, project, db.get_one(User, link.user_id))
        .where(finished(Project.id).correlate(Project).exists())
        .order_by(Project.created_at.desc(), Project.id)
        .limit(MOST_BUILDINGS - 1)
    )
    return [project, *db.scalars(others)]


def buildings(db: Session, link: ShareLink, projects: list[Project]) -> list[BuildingToCompare]:
    """Only the units with a finished plan: without one there is nothing to compare."""
    ids = [project.id for project in projects]
    ready = (Plan.status == "ready") & Plan.home.is_not(None) & Plan.project_id.in_(ids)
    units: dict[str, list[UnitToCompare]] = {id_: [] for id_ in ids}
    with_units = set()
    for unit in db.scalars(
        select(ProjectUnit)
        .join(Plan, Plan.id == ProjectUnit.plan_id)
        .where(ready, ProjectUnit.project_id == Plan.project_id)
        .order_by(ProjectUnit.floor, func.length(ProjectUnit.number), ProjectUnit.number)
    ):
        with_units.add(unit.plan_id)
        units[unit.project_id].append(
            UnitToCompare(
                id=unit.id, name=unit.number, floor=unit.floor, mirrored=unit.mirrored, plan_id=unit.plan_id,
                price=None if unit.price is None else float(unit.price), currency=unit.currency,
            )
        )  # fmt: skip
    for id_, project_id, name, floor in db.execute(
        select(Plan.id, Plan.project_id, Plan.name, Plan.home["unitFloor"].as_integer())
        .where(ready)
        .order_by(Plan.created_at.desc(), Plan.id)
    ):
        if id_ not in with_units:
            units[project_id].append(
                UnitToCompare(
                    id=id_, name=name, floor=floor, mirrored=False, plan_id=id_, price=None, currency=None
                )
            )
    floors = dict(
        db.execute(
            select(ProjectDetails.project_id, ProjectDetails.floors).where(ProjectDetails.project_id.in_(ids))
        ).all()
    )
    return [
        BuildingToCompare(
            id=project.id, link=link.key, name=project.name, address=project.address,
            is_sample=project.is_sample, floors=floors.get(project.id), units=units[project.id],
        )
        for project in projects
        if units[project.id]
    ]  # fmt: skip


@router.get("/shared/{key}/units")
def units_of_link(key: Key, user: Visitor, db: Db) -> BuilderToCompare:
    """Small, because a building can have many units. The plan of a unit has its own endpoint below."""
    link, project = opened(db, user, key)
    return BuilderToCompare(
        name=project.organization.name if project.organization else None,
        buildings=buildings(db, link, projects_of(db, link, project)),
    )


@router.get("/shared/{key}/plans/{plan_id}")
def plan_of_link(key: Key, plan_id: UUID, user: Visitor, db: Db) -> SharedPlan:
    link, project = opened(db, user, key)
    plan = db.get(Plan, str(plan_id))
    of_link = plan is not None and (
        plan.project_id == project.id
        or (
            project.organization_id is not None
            and plan.project_id is not None
            and db.scalar(
                other_projects(link, project, db.get_one(User, link.user_id)).where(Project.id == plan.project_id)
            )
            is not None
        )
    )
    found = finished_plans(db, plan.project_id, plan.id) if of_link else []
    if not found:
        # The same answer for "missing" and "not behind this link".
        raise HTTPException(404, "We cannot find this unit.")
    return found[0]


@router.put("/my-links/{key}", status_code=204)
def keep_link(key: Key, user: Me, db: Db) -> None:
    """The account keeps a link that the buyer opened, so "Compare" finds its units on each device."""
    link, project = opened(db, user, key)
    # The team opens its own links too. They are not homes that this person looks for.
    if can_open(db, user, project.id):
        return
    statement = insert(OpenedLink).values(user_id=user.id, link_key=link.key, opened_at=now())
    db.execute(
        statement.on_conflict_do_update(
            index_elements=["user_id", "link_key"], set_={"opened_at": statement.excluded.opened_at}
        )
    )
    db.commit()


@router.get("/my-links/units")
def my_units(user: Me, db: Db) -> list[BuilderToCompare]:
    """The units behind all links that this person opened, one group for each builder."""
    links = db.execute(
        select(ShareLink, Project)
        .join(OpenedLink, OpenedLink.link_key == ShareLink.key)
        .join(Project, Project.id == ShareLink.project_id)
        .where(OpenedLink.user_id == user.id)
        .order_by(OpenedLink.opened_at.desc(), ShareLink.key)
        .limit(MOST_LINKS)
    ).all()
    groups: dict[str, BuilderToCompare] = {}
    seen: set[str] = set()
    for link, project in links:
        try:
            check_link(db, user, project)
        except HTTPException:
            continue  # The builder closed this project after the visit.
        new = [each for each in projects_of(db, link, project) if each.id not in seen]
        seen.update(each.id for each in new)
        found = buildings(db, link, new)
        if not found:
            continue
        # A person who works alone has no business, so each project of theirs is its own group.
        group = groups.setdefault(
            project.organization_id or project.id,
            BuilderToCompare(name=project.organization.name if project.organization else None, buildings=[]),
        )
        group.buildings.extend(found)
    return list(groups.values())
