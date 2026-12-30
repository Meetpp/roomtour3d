"""Plans: add a file, follow the reading, correct the values and create the 3D view (F1)."""

import hashlib
import logging
import uuid
from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, Form, HTTPException, Path, Query, Request, Response, UploadFile
from pydantic import Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app import plan_workflow
from app.access import can_open, project_role
from app.auth import current_user, role_of
from app.credits import keep_paid, refund, spend
from app.db import get_db
from app.home_format import Home, Id, Need, Scope, Strict, Wall
from app.models import OrgStatus, Plan, PlanStatus, User, new_id, now
from app.permissions import Action, can, require
from app.plan_files import (
    CONTENT_TYPES, MAX_FILE_BYTES, PlanError, StorageError, delete_folder, kind_of, load_file, save_file,
)  # fmt: skip
from app.project_models import Project
from app.plan_geometry import GeometryError, attach_openings, needs_of, resize_room, set_known_size, walls_of
from app.plan_workflow import Choice, original_name, page_name
from app.pagination import Paging, paginate
from app.prices import Action as Costs
from app.security import costly_limit

router = APIRouter(prefix="/plans", tags=["plans"])
logger = logging.getLogger("uvicorn.error")

Db = Annotated[Session, Depends(get_db)]
PlanId = Annotated[uuid.UUID, Path()]
Length = Annotated[float, Field(ge=0.3, le=200)]


def plan_user(user: Annotated[User, Depends(current_user)]) -> User:
    """The role rule of permissions.py. ponytail: use ProjectFor when a plan belongs to a project."""
    require(role_of(user), Action.EDIT_PLAN)
    if user.membership and user.membership.organization.status != OrgStatus.APPROVED.value:
        raise HTTPException(403, "Your business is not approved yet.")
    return user


PlanUser = Annotated[User, Depends(plan_user)]


class PlanSummary(Strict):
    id: str
    name: str
    status: Literal["reading", "check", "ready", "failed"]
    # Why the reading failed.
    message: str | None
    # The project of the plan. Empty: not in a project yet.
    projectId: str | None
    # What the user wants to see. Empty: the user must select it, and only then the reading starts.
    scope: Scope | None
    canEdit: bool
    createdAt: datetime
    updatedAt: datetime


class PlanOut(PlanSummary):
    pages: int
    pagesInFile: int
    # A photo has no exact sizes, so the screen shows a note.
    isPhoto: bool
    choices: list[Choice]
    # Empty with two or more choices: the user must select a plan.
    choice: int | None
    home: Home | None
    walls: list[Wall]
    needs: list[Need]


class PlanList(Strict):
    plans: list[PlanSummary]


def _summary(plan: Plan, user: User) -> dict:
    return dict(
        id=plan.id, name=plan.name, status=plan.status, message=plan.message, projectId=plan.project_id,
        scope=plan.scope,
        canEdit=plan.user_id == user.id, createdAt=plan.created_at, updatedAt=plan.updated_at,
    )  # fmt: skip


def summary_of(plan: Plan, user: User) -> PlanSummary:
    return PlanSummary(**_summary(plan, user))


def _project_to_fill(db: Session, user: User, project_id: uuid.UUID) -> str:
    """A project that this person may add plans to. The same 404 for missing and not yours."""
    project = db.get(Project, str(project_id))
    role = project_role(db, user, project) if project else None
    if role is None or not can_open(db, user, project.id):
        raise HTTPException(404, "We cannot find this project.")
    if not can(role, Action.EDIT_PLAN):
        raise HTTPException(403, "Your role cannot add plans to this project.")
    return project.id


def _out(plan: Plan, user: User) -> PlanOut:
    home = Home.model_validate(plan.home) if plan.home else None
    return PlanOut(
        **_summary(plan, user),
        pages=plan.pages,
        pagesInFile=plan.pages_in_file,
        isPhoto=plan.file_kind != "pdf",
        choices=[Choice.model_validate(choice) for choice in plan.choices],
        choice=plan.choice,
        home=home,
        walls=walls_of(home) if home else [],
        needs=needs_of(home, plan.scope) if home else [],
    )


def _visible(user: User):
    """A person sees their own plans and the plans of their business."""
    if user.membership:
        return or_(Plan.user_id == user.id, Plan.organization_id == user.membership.organization_id)
    return Plan.user_id == user.id


def _find(db: Session, user: User, plan_id: uuid.UUID) -> Plan:
    plan = db.scalar(select(Plan).where(Plan.id == str(plan_id), _visible(user)))
    if plan is None:
        raise HTTPException(404, "This plan does not exist, or you have no access to it.")
    return plan


def _find_to_edit(db: Session, user: User, plan_id: uuid.UUID, *, with_home: bool = True) -> Plan:
    """Locks the row until the commit, so two saves at the same time do not mix."""
    plan = db.scalar(select(Plan).where(Plan.id == str(plan_id), _visible(user)).with_for_update())
    if plan is None:
        raise HTTPException(404, "This plan does not exist, or you have no access to it.")
    if plan.user_id != user.id:
        raise HTTPException(403, "Only the person who added the plan can correct it.")
    if with_home and plan.status not in (PlanStatus.CHECK.value, PlanStatus.READY.value):
        raise HTTPException(409, "You can correct the plan when the reading is complete.")
    if with_home and plan.home is None:
        raise HTTPException(409, "Select one of the plans on the page first.")
    return plan


def _save(db: Session, user: User, plan: Plan, home: Home) -> PlanOut:
    plan.home = home.model_dump(mode="json")
    if plan.status == PlanStatus.READY.value:
        keep_paid(db, user, Costs.CREATE_3D, plan.id)  # The next confirm brings the same 3D view back.
    # The 3D view shows only a plan that the user confirmed.
    plan.status = PlanStatus.CHECK.value
    plan.updated_at = now()
    db.commit()
    return _out(plan, user)


class PlanIn(Strict):
    name: Annotated[str, Field(min_length=1, max_length=120)]
    projectId: uuid.UUID | None = None
    # Without it, the plan waits for POST /plans/{id}/read with a scope.
    scope: Scope | None = None
    # add_plan checks the size and the content.
    file: Annotated[UploadFile, Field(json_schema_extra={"maxLength": MAX_FILE_BYTES})]


@router.post("", status_code=202)
@costly_limit
def add_plan(
    request: Request,
    background: BackgroundTasks,
    user: PlanUser,
    db: Db,
    body: Annotated[PlanIn, Form(media_type="multipart/form-data")],
) -> PlanOut:
    """Saves the file and answers at once. With a scope, the reading continues in the background."""
    data = body.file.file.read(MAX_FILE_BYTES + 1)
    try:
        kind = kind_of(data)
    except PlanError as error:
        raise HTTPException(400, str(error)) from error
    plan = Plan(
        id=new_id(),
        user_id=user.id,
        organization_id=user.membership.organization_id if user.membership else None,
        name=body.name.strip() or "My plan",
        project_id=_project_to_fill(db, user, body.projectId) if body.projectId else None,
        scope=body.scope,
        status=PlanStatus.READING.value if body.scope else PlanStatus.CHECK.value,
        file_kind=kind,
        file_hash=hashlib.sha256(data).hexdigest(),
    )
    try:
        save_file(original_name(plan), data, CONTENT_TYPES[kind])
    except StorageError as error:
        raise HTTPException(503, "We could not save the file. Try again in a minute.") from error
    db.add(plan)
    db.flush()
    if body.scope:
        try:
            _start(db, background, user, plan, None)
        except HTTPException:  # Not enough credits. Nobody gets this plan, so its file goes too.
            _delete_files(plan.id)
            raise
    db.commit()
    return _out(plan, user)


def _start(
    db: Session, background: BackgroundTasks, user: User, plan: Plan, choice: int | None, scope: Scope | None = None
) -> None:
    """The state and the credits change together, or not at all. A plan costs credits one time: to select
    another plan of the same file, or another scope, is free."""
    attempt = plan_workflow.start(db, plan.id, choice, scope)
    if attempt is None:
        raise HTTPException(409, "We are reading this plan now. Wait for the result.")
    spend(db, user, Costs.READ_PLAN, plan.id)
    db.commit()
    db.refresh(plan)
    background.add_task(plan_workflow.run, plan.id, attempt)


Status = Literal["reading", "check", "ready", "failed"]


@router.get("")
def list_plans(
    response: Response,
    paging: Paging,
    user: PlanUser,
    db: Db,
    # One or more: ?status=check&status=failed. Empty: all.
    status: Annotated[list[Status], Query(max_length=4)] = [],
) -> PlanList:
    """Newest first. With ?page=, one page; X-Total-Count has the number of all of them."""
    plan_workflow.stop_lost_runs(db)
    query = select(Plan).where(_visible(user)).order_by(Plan.created_at.desc(), Plan.id)
    if status:
        query = query.where(Plan.status.in_(status))
    plans = paginate(db, response, paging, query, old_limit=200)
    return PlanList(plans=[summary_of(plan, user) for plan in plans])


@router.get("/{plan_id}")
def read_plan(plan_id: PlanId, user: PlanUser, db: Db) -> PlanOut:
    plan_workflow.stop_lost_runs(db)
    return _out(_find(db, user, plan_id), user)


class ReadIn(Strict):
    choice: Annotated[int, Field(ge=0, lt=plan_workflow.MAX_CHOICES)] | None = None
    scope: Scope | None = None


@router.post("/{plan_id}/read", status_code=202)
@costly_limit
def read_again(
    request: Request, plan_id: PlanId, body: ReadIn, background: BackgroundTasks, user: PlanUser, db: Db
) -> PlanOut:
    """Select a unit, a floor or a building, then one plan of the file, or try again after a failure.

    A new scope starts from the file again, so the corrections of the plan go away.
    """
    plan_workflow.stop_lost_runs(db)
    plan = _find_to_edit(db, user, plan_id, with_home=False)
    if body.scope is not None:
        if body.choice is not None:
            raise HTTPException(400, "Select a unit, a floor or a building first. Then select the plan.")
        _start(db, background, user, plan, None, body.scope)
        return _out(plan, user)
    if plan.scope is None and not plan.choices and plan.status != PlanStatus.FAILED.value:
        raise HTTPException(400, "Select a unit, a floor or a building first.")
    if body.choice is not None and body.choice >= len(plan.choices):
        raise HTTPException(400, "This plan is not on the page. Select one of the boxes.")
    if body.choice is None and plan.status != PlanStatus.FAILED.value:
        raise HTTPException(400, "Select one of the plans on the page.")
    _start(db, background, user, plan, body.choice if body.choice is not None else plan.choice)
    return _out(plan, user)


def _file(name: str, content_type: str, headers: dict[str, str]) -> Response:
    try:
        return Response(load_file(name), media_type=content_type, headers=headers)
    except StorageError as error:
        raise HTTPException(503, "We could not open the file. Try again in a minute.") from error


@router.get("/{plan_id}/original")
def original(plan_id: PlanId, user: PlanUser, db: Db) -> Response:
    """The file of the user. No endpoint changes it."""
    plan = _find(db, user, plan_id)
    headers = {"Content-Disposition": f'attachment; filename="plan.{plan.file_kind}"'}
    return _file(original_name(plan), CONTENT_TYPES[plan.file_kind], headers)


@router.get("/{plan_id}/pages/{number}")
def page(plan_id: PlanId, number: Annotated[int, Path(ge=1, le=100)], user: PlanUser, db: Db) -> Response:
    """One page as a JPG, because a browser cannot show each PDF or HEIC file."""
    plan = _find(db, user, plan_id)
    if number > plan.pages:
        raise HTTPException(404, "This page does not exist.")
    return _file(page_name(plan.id, number), "image/jpeg", {"Cache-Control": "private, max-age=3600"})


@router.put("/{plan_id}/home")
def save_home(plan_id: PlanId, body: Home, user: PlanUser, db: Db) -> PlanOut:
    """Save all values: names, doors, windows, wall height, unit, north, address and floors."""
    plan = _find_to_edit(db, user, plan_id)
    # Only a known size can make the sizes known. See /known-size.
    known = Home.model_validate(plan.home).sizesKnown
    return _save(db, user, plan, attach_openings(body.model_copy(update={"sizesKnown": known})))


class RoomSizeIn(Strict):
    roomId: Id
    width: Length | None = None
    depth: Length | None = None


@router.post("/{plan_id}/room-size")
def room_size(plan_id: PlanId, body: RoomSizeIn, user: PlanUser, db: Db) -> PlanOut:
    """Metres. The rooms behind the moved wall move too, so no gap opens."""
    if body.width is None and body.depth is None:
        raise HTTPException(400, "Give a width or a depth.")
    plan = _find_to_edit(db, user, plan_id)
    try:
        home = resize_room(Home.model_validate(plan.home), body.roomId, body.width, body.depth)
    except GeometryError as error:
        raise HTTPException(400, str(error)) from error
    return _save(db, user, plan, home)


class KnownSizeIn(Strict):
    roomId: Id
    # Wall 0 goes from the first corner to the second one.
    wall: Annotated[int, Field(ge=0, le=39)]
    length: Length


@router.post("/{plan_id}/known-size")
def known_size(plan_id: PlanId, body: KnownSizeIn, user: PlanUser, db: Db) -> PlanOut:
    """Metres. All other sizes follow from this one."""
    plan = _find_to_edit(db, user, plan_id)
    try:
        home = set_known_size(Home.model_validate(plan.home), body.roomId, body.wall, body.length)
    except GeometryError as error:
        raise HTTPException(400, str(error)) from error
    return _save(db, user, plan, home)


@router.post("/{plan_id}/confirm")
def confirm(plan_id: PlanId, user: PlanUser, db: Db) -> PlanOut:
    """ "Create 3D view". A second click changes nothing."""
    plan = _find_to_edit(db, user, plan_id)
    blocking = [need.message for need in needs_of(Home.model_validate(plan.home), plan.scope) if need.blocks]
    if blocking:
        raise HTTPException(409, " ".join(blocking))
    if plan.status != PlanStatus.READY.value:
        spend(db, user, Costs.CREATE_3D, plan.id)  # One time for each home, also after a correction.
        plan.status, plan.updated_at = PlanStatus.READY.value, now()
        db.commit()
    return _out(plan, user)


class PlanChangeIn(Strict):
    name: Annotated[str, Field(min_length=1, max_length=120)] | None = None
    # null takes the plan out of its project.
    projectId: uuid.UUID | None = None


@router.patch("/{plan_id}")
def change_plan(plan_id: PlanId, body: PlanChangeIn, user: PlanUser, db: Db) -> PlanSummary:
    """Rename the plan, or move it to a project. Send only what changes."""
    plan = _find_to_edit(db, user, plan_id, with_home=False)
    if "name" in body.model_fields_set:
        name = " ".join((body.name or "").split())
        if not name:
            raise HTTPException(400, "Give the plan a name.")
        plan.name = name
    if "projectId" in body.model_fields_set:
        plan.project_id = _project_to_fill(db, user, body.projectId) if body.projectId else None
    plan.updated_at = now()
    db.commit()
    return summary_of(plan, user)


@router.delete("/{plan_id}", status_code=204)
def delete_plan(plan_id: PlanId, user: PlanUser, db: Db) -> Response:
    """Deletes the plan, its file and its pages. A reading that still runs saves nothing."""
    plan = _find_to_edit(db, user, plan_id, with_home=False)
    if plan.status == PlanStatus.READING.value:
        refund(db, Costs.READ_PLAN, plan.id)
    db.delete(plan)
    db.commit()
    _delete_files(plan.id)
    return Response(status_code=204)


def _delete_files(plan_id: str) -> None:
    folder = f"plans/{plan_id}/"
    try:
        delete_folder(folder)
    except StorageError:
        # The plan is gone for the user. A file that stays is private and costs only space.
        logger.warning("The files of a deleted plan were not deleted: %s", folder)
