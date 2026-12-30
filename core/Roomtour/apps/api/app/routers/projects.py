"""Create, open, change and delete a project. The list and its people are in access.py (F19).

A project holds plans. A plan keeps its own file and home; the project only groups them.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import Field
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.access import ProjectAccess, ProjectFor
from app.auth import role_of
from app.db import get_db
from app.models import Plan, now
from app.permissions import Action
from app.project_models import Project, ProjectEmail, ProjectPerson, ShareLink
from app.routers.access import ProjectOut, to_project
from app.routers.plans import PlanSummary, PlanUser, summary_of
from app.schemas import Input

router = APIRouter(prefix="/projects", tags=["projects"])

Db = Annotated[Session, Depends(get_db)]
Name = Annotated[str, Field(min_length=1, max_length=100)]
# The address can come later: "Add a plan" does not ask for it.
Address = Annotated[str, Field(max_length=200)]


class ProjectIn(Input):
    name: Name
    address: Address = ""


class ProjectWithPlans(ProjectOut):
    plans: list[PlanSummary]


def _clean(text: str) -> str:
    return " ".join(text.split())


@router.post("", status_code=201)
def create_project(body: ProjectIn, user: PlanUser, db: Db) -> ProjectOut:
    """The same roles as a plan: a person who adds plans also makes the project for them."""
    name = _clean(body.name)
    if not name:
        raise HTTPException(400, "Give the project a name.")
    project = Project(
        name=name,
        address=_clean(body.address),
        created_by=user.id,
        organization_id=user.membership.organization_id if user.membership else None,
        owner_user_id=None if user.membership else user.id,
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    return to_project(project, role_of(user))


@router.get("/{project_id}")
def open_project(
    db: Db, at: Annotated[ProjectAccess, Depends(ProjectFor(Action.OPEN_PROJECT))]
) -> ProjectWithPlans:
    plans = db.scalars(
        select(Plan).where(Plan.project_id == at.project.id).order_by(Plan.created_at.desc()).limit(200)
    )
    return ProjectWithPlans(
        **to_project(at.project, at.role).model_dump(),
        plans=[summary_of(plan, at.user) for plan in plans],
    )


@router.put("/{project_id}")
def change_project(
    body: ProjectIn, db: Db, at: Annotated[ProjectAccess, Depends(ProjectFor(Action.EDIT_PLAN))]
) -> ProjectOut:
    name = _clean(body.name)
    if not name:
        raise HTTPException(400, "Give the project a name.")
    db.refresh(at.project, with_for_update=True)
    at.project.name, at.project.address = name, _clean(body.address)
    db.commit()
    return to_project(at.project, at.role)


@router.delete("/{project_id}", status_code=204)
def delete_project(
    db: Db, at: Annotated[ProjectAccess, Depends(ProjectFor(Action.DELETE_PROJECT))]
) -> Response:
    """The plans stay, out of any project. Its share links stop working."""
    project_id = at.project.id
    db.execute(update(Plan).where(Plan.project_id == project_id).values(project_id=None, updated_at=now()))
    for table in (ShareLink, ProjectEmail, ProjectPerson):
        db.execute(delete(table).where(table.project_id == project_id))
    db.execute(delete(Project).where(Project.id == project_id))
    db.commit()
    return Response(status_code=204)
