"""The privacy policy: the public page, the editor of the Room Tour 3D admin, and the answers (F23).

There is no endpoint that changes or deletes a published version.
"""

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import AfterValidator, BaseModel, StringConstraints
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import policy
from app.db import get_db
from app.models import User, now
from app.policy_models import Consent, PolicyDraft, PolicyVersion
from app.routers.auth import platform_admin
from app.schemas import Input
from app.security import limiter

router = APIRouter(tags=["privacy policy"])

Db = Annotated[Session, Depends(get_db)]
Admin = Annotated[User, Depends(platform_admin)]


def Line(maximum: int):
    """One line. It can be empty, because a draft does not have to be complete."""
    return Annotated[
        str,
        StringConstraints(strip_whitespace=True, max_length=maximum, pattern=r"^[^\x00-\x1f\x7f]*$"),
    ]


LongText = Annotated[
    str,
    StringConstraints(max_length=50_000, pattern=r"^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$"),
    AfterValidator(lambda text: text.replace("\r\n", "\n")),
]


class DraftIn(Input):
    title: Line(100)
    text: LongText
    sentence: Line(300)


class PublishIn(Input):
    important: bool
    what_changed: Line(300)


class VisitsAnswerIn(Input):
    answer: bool
    version: Annotated[str, StringConstraints(max_length=20)]
    visitor_id: UUID | None = None


class DraftOut(BaseModel):
    title: str
    text: str
    sentence: str
    saved_at: datetime


class PolicyOut(BaseModel):
    number: str
    title: str
    text: str
    sentence: str
    what_changed: str
    published_at: datetime


class Answers(BaseModel):
    account: int = 0
    visits_yes: int = 0
    visits_no: int = 0
    contact: int = 0


class VersionOut(PolicyOut):
    answers: Answers


class NextNumber(BaseModel):
    small: str
    important: str


class AdminPolicyOut(BaseModel):
    draft: DraftOut | None
    next: NextNumber
    versions: list[VersionOut]  # The newest is first, and it is online.


def to_policy(version: PolicyVersion) -> PolicyOut:
    return PolicyOut.model_validate(version, from_attributes=True)


def to_draft(draft: PolicyDraft) -> DraftOut:
    return DraftOut.model_validate(draft, from_attributes=True)


@router.get("/policy")
def read_policy(db: Db) -> PolicyOut:
    version = policy.current(db)
    if version is None:
        raise HTTPException(404, "There is no privacy policy yet.")
    return to_policy(version)


@router.post("/policy/visits", status_code=204)
@limiter.limit("30/minute")
def answer_about_visits(request: Request, body: VisitsAnswerIn, db: Db) -> None:
    """The visitor said yes or no to the count of visits, after they saw this version."""
    version = policy.find(db, body.version)
    if version is None:
        raise HTTPException(400, "This version of the privacy policy does not exist.")
    # A person who says no does not want to be known again.
    visitor_id = str(body.visitor_id) if body.answer and body.visitor_id else None
    db.add(Consent(kind="visits", answer=body.answer, version_id=version.id, visitor_id=visitor_id))
    db.commit()


@router.get("/admin/policy")
def policy_for_the_admin(admin: Admin, db: Db) -> AdminPolicyOut:
    draft = db.get(PolicyDraft, 1)
    versions = db.scalars(
        select(PolicyVersion).order_by(PolicyVersion.major.desc(), PolicyVersion.minor.desc())
    ).all()
    # Only numbers: this page never says who gave an answer.
    counts: dict[str, Answers] = {version.id: Answers() for version in versions}
    for version_id, kind, answer, amount in db.execute(
        select(Consent.version_id, Consent.kind, Consent.answer, func.count())
        .group_by(Consent.version_id, Consent.kind, Consent.answer)
    ):  # fmt: skip
        name = f"visits_{'yes' if answer else 'no'}" if kind == "visits" else kind
        setattr(counts[version_id], name, amount)

    online = versions[0] if versions else None
    small, important = (policy.next_number(online, kind) for kind in (False, True))
    return AdminPolicyOut(
        draft=to_draft(draft) if draft else None,
        next=NextNumber(small="%d.%d" % small, important="%d.%d" % important),
        versions=[
            VersionOut(**to_policy(version).model_dump(), answers=counts[version.id]) for version in versions
        ],
    )


@router.put("/admin/policy/draft")
def save_draft(body: DraftIn, admin: Admin, db: Db) -> DraftOut:
    """The public page keeps the old version until the admin publishes."""
    policy.check_text(body.text)
    draft = db.merge(PolicyDraft(id=1, **body.model_dump(), saved_at=now()))
    db.commit()
    return to_draft(draft)


@router.post("/admin/policy/publish", status_code=201)
def publish(body: PublishIn, admin: Admin, db: Db) -> PolicyOut:
    version = policy.publish(db, admin, body.important, body.what_changed)
    db.commit()
    return to_policy(version)
