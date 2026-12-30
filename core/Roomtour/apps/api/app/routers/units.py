"""The answers of "Add a plan" and the units of a project (F17).

One plan makes all units of a floor or a building. Each second unit is a mirror of the first one.
"""

import uuid
from collections.abc import Iterator
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path
from pydantic import Field, model_validator
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.access import ProjectAccess, ProjectFor
from app.db import get_db
from app.models import BookingRecord, Plan
from app.permissions import Action
from app.project_models import ProjectDetails, ProjectUnit
from app.schemas import Input

router = APIRouter(prefix="/projects/{project_id}", tags=["units"])

Db = Annotated[Session, Depends(get_db)]
CanOpen = Annotated[ProjectAccess, Depends(ProjectFor(Action.OPEN_PROJECT))]
CanEdit = Annotated[ProjectAccess, Depends(ProjectFor(Action.EDIT_PLAN))]
CanSetPrice = Annotated[ProjectAccess, Depends(ProjectFor(Action.SET_ACCESS_AND_PRICE))]
UnitId = Annotated[uuid.UUID, Path()]

MAX_FLOORS = 60
MAX_UNITS = 2000  # In one project.
Floor = Annotated[int, Field(ge=0, lt=MAX_FLOORS)]
Number = Annotated[str, Field(max_length=20, pattern=r"^[^\x00-\x1f]*$")]
Currency = Annotated[str, Field(pattern="^[A-Z]{3}$")]


class DetailsOut(Input):
    propertyType: Literal["flats", "houses", "commercial", "mixed"]
    level: Literal["unit", "floor", "building"]
    floors: Annotated[int, Field(ge=1, le=MAX_FLOORS)]


class DetailsIn(DetailsOut):
    planId: uuid.UUID
    floor: Floor | None = None
    unitsPerFloor: Annotated[int, Field(ge=1, le=12)] | None = None
    unitNumber: Number | None = None

    @model_validator(mode="after")
    def fits(self) -> "DetailsIn":
        if self.level != "building" and self.floor is None:
            raise ValueError("Give the floor.")
        if self.level != "unit" and self.unitsPerFloor is None:
            raise ValueError("Give the number of units on each floor.")
        if self.floor is not None and self.floor >= self.floors:
            raise ValueError("The floor is higher than the building.")
        if self.propertyType == "mixed" and self.level == "building" and self.floors < 2:
            raise ValueError("A building with shops and homes needs 2 floors or more.")
        return self


class UnitOut(Input):
    id: str
    number: str
    floor: int
    mirrored: bool
    planId: str | None
    price: float | None
    currency: str | None
    # Its booking record (F14). draft: not both sides confirmed yet.
    booking: Literal["draft", "confirmed"] | None


class UnitsOut(Input):
    details: DetailsOut | None
    units: list[UnitOut]


class UnitIn(Input):
    number: Number
    floor: Floor


class PriceIn(Input):
    # Empty: all units of the project.
    unitId: uuid.UUID | None = None
    # Empty: takes the price away.
    price: Annotated[float, Field(ge=0, le=10**11)] | None
    currency: Currency


def _out(db: Session, project_id: str) -> UnitsOut:
    details = db.get(ProjectDetails, project_id)
    units = db.execute(
        select(ProjectUnit, BookingRecord.id, BookingRecord.buyer_confirmed_at)
        .outerjoin(BookingRecord, BookingRecord.unit_id == ProjectUnit.id)
        .where(ProjectUnit.project_id == project_id)
        # "102" comes before "1001".
        .order_by(ProjectUnit.floor, func.length(ProjectUnit.number), ProjectUnit.number)
    )
    return UnitsOut(
        details=details
        and DetailsOut(propertyType=details.property_type, level=details.level, floors=details.floors),
        units=[
            UnitOut(
                id=unit.id, number=unit.number, floor=unit.floor, mirrored=unit.mirrored, planId=unit.plan_id,
                price=None if unit.price is None else float(unit.price), currency=unit.currency,
                booking=None if booking is None else "confirmed" if confirmed_at else "draft",
            )
            for unit, booking, confirmed_at in units
        ],
    )  # fmt: skip


def _places(body: DetailsIn) -> Iterator[tuple[int, int]]:
    """The floor and the place on it, from 1, for each unit of the plan."""
    if body.level == "building":
        # Shops take the ground floor.
        floors = range(1 if body.propertyType == "mixed" else 0, body.floors)
    else:
        floors = range(body.floor or 0, (body.floor or 0) + 1)
    for floor in floors:
        for place in range(1, (1 if body.level == "unit" else body.unitsPerFloor or 1) + 1):
            yield floor, place


def _free(number: str, taken: set[str]) -> str:
    """A second building of the project has the same numbers, so its units get "101-2"."""
    free, count = number, 1
    while free in taken:
        count += 1
        free = f"{number}-{count}"
    taken.add(free)
    return free


def _unit(db: Session, project_id: str, unit_id: uuid.UUID) -> ProjectUnit:
    unit = db.get(ProjectUnit, str(unit_id))
    if unit is None or unit.project_id != project_id:
        raise HTTPException(404, "We cannot find this unit.")
    return unit


def _not_booked(db: Session, unit: ProjectUnit) -> None:
    """A booked unit stays, with its number. Without this, a second buyer can get a record of the same home."""
    if db.scalar(select(BookingRecord.id).where(BookingRecord.unit_id == unit.id)):
        raise HTTPException(409, f"Unit {unit.number} has a booking record, so nobody can change or delete it.")


def _number_is_free(db: Session, project_id: str, number: str, but: str | None = None) -> None:
    other = db.scalar(
        select(ProjectUnit.id).where(ProjectUnit.project_id == project_id, ProjectUnit.number == number)
    )
    if other and other != but:
        raise HTTPException(409, f"The project already has a unit {number}. Give a different number.")


@router.get("/units")
def list_units(at: CanOpen, db: Db) -> UnitsOut:
    return _out(db, at.project.id)


@router.put("/details")
def save_details(body: DetailsIn, at: CanEdit, db: Db) -> UnitsOut:
    """A second try makes no second set of units: a plan makes its units one time."""
    project_id, plan_id = at.project.id, str(body.planId)
    # Two saves at the same time wait for each other.
    db.refresh(at.project, with_for_update=True)
    if db.scalar(select(Plan.project_id).where(Plan.id == plan_id)) != project_id:
        raise HTTPException(404, "This plan is not in the project.")

    db.merge(
        ProjectDetails(
            project_id=project_id, property_type=body.propertyType, level=body.level, floors=body.floors
        )
    )
    units = db.execute(
        select(ProjectUnit.number, ProjectUnit.plan_id).where(ProjectUnit.project_id == project_id)
    ).all()
    if all(unit.plan_id != plan_id for unit in units):
        places = list(_places(body))
        if len(units) + len(places) > MAX_UNITS:
            raise HTTPException(400, f"A project can have {MAX_UNITS} units.")
        taken = {unit.number for unit in units}
        own = " ".join((body.unitNumber or "").split()) if body.level == "unit" else ""
        if own:
            _number_is_free(db, project_id, own)
        for floor, place in places:
            number = own or _free(f"{floor or 'G'}{place:02d}", taken)
            db.add(
                ProjectUnit(
                    project_id=project_id, plan_id=plan_id, number=number, floor=floor, mirrored=place % 2 == 0
                )
            )
    db.commit()
    return _out(db, project_id)


@router.put("/units/{unit_id}")
def change_unit(unit_id: UnitId, body: UnitIn, at: CanEdit, db: Db) -> UnitsOut:
    db.refresh(at.project, with_for_update=True)
    unit = _unit(db, at.project.id, unit_id)
    _not_booked(db, unit)
    number = " ".join(body.number.split())
    if not number:
        raise HTTPException(400, "Give the unit a number.")
    _number_is_free(db, at.project.id, number, but=unit.id)
    details = db.get(ProjectDetails, at.project.id)
    if details and body.floor >= details.floors:
        raise HTTPException(400, "The floor is higher than the building.")
    unit.number, unit.floor = number, body.floor
    db.commit()
    return _out(db, at.project.id)


@router.delete("/units/{unit_id}")
def delete_unit(unit_id: UnitId, at: CanEdit, db: Db) -> UnitsOut:
    # A new booking record takes the same lock.
    db.refresh(at.project, with_for_update=True)
    unit = _unit(db, at.project.id, unit_id)
    _not_booked(db, unit)
    db.delete(unit)
    db.commit()
    return _out(db, at.project.id)


@router.put("/prices")
def set_price(body: PriceIn, at: CanSetPrice, db: Db) -> UnitsOut:
    """The price of one unit, or of all units."""
    which = ProjectUnit.project_id == at.project.id
    if body.unitId:
        which = ProjectUnit.id == _unit(db, at.project.id, body.unitId).id
    price = None if body.price is None else round(Decimal(str(body.price)), 2)
    db.execute(
        update(ProjectUnit)
        .where(which)
        .values(price=price, currency=None if body.price is None else body.currency)
    )
    db.commit()
    return _out(db, at.project.id)
