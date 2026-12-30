"""The furniture, finishes and colours that a business saves for its plan (F7).

A buyer never changes this design. A buyer saves an own copy: see homes.py.
"""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter
from pydantic import Field
from sqlalchemy.dialects.postgresql import insert

from app.models import now
from app.project_models import PlanDesign
from app.routers.homes import Colour, Finish, Item, Name, RoomLook, Strict, Wall
from app.routers.plans import Db, PlanId, PlanUser, _find

router = APIRouter(prefix="/plans", tags=["designs"])


class Design(Strict):
    """The parts of a buyer copy that are design. The address, north and the floors come from the plan."""

    wallColours: Annotated[dict[Name, Colour], Field(max_length=2000)]
    finishes: Annotated[dict[Name, Finish], Field(max_length=500)]
    items: Annotated[list[Item], Field(max_length=600)]
    closed: Annotated[list[Name], Field(max_length=1000)]
    rooms: Annotated[dict[Name, RoomLook], Field(max_length=500)]
    walls: Annotated[dict[Name, Wall], Field(max_length=2000)]


class DesignOut(Strict):
    # Empty: nobody saved a design yet.
    design: Design | None
    updatedAt: datetime | None


@router.get("/{plan_id}/design", response_model_exclude_unset=True)
def read_design(plan_id: PlanId, user: PlanUser, db: Db) -> DesignOut:
    saved = db.get(PlanDesign, _find(db, user, plan_id).id)
    return DesignOut(
        design=Design.model_validate(saved.design) if saved else None,
        updatedAt=saved.updated_at if saved else None,
    )


@router.put("/{plan_id}/design", response_model_exclude_unset=True)
def save_design(plan_id: PlanId, body: Design, user: PlanUser, db: Db) -> DesignOut:
    """Each person of the business who can work on plans. The plan itself does not change."""
    plan = _find(db, user, plan_id)
    values = dict(design=body.model_dump(exclude_none=True), updated_by=user.id, updated_at=now())
    # Two people can save the first design at the same time.
    db.execute(
        insert(PlanDesign)
        .values(plan_id=plan.id, **values)
        .on_conflict_do_update(index_elements=[PlanDesign.plan_id], set_=values)
    )
    db.commit()
    return DesignOut(design=Design.model_validate(values["design"]), updatedAt=values["updated_at"])
