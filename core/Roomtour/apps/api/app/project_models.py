"""Tables for projects, their people and their links (F19, F11).

F17 (my projects) keeps the property type and the units in their own tables below.
"""

from datetime import datetime
from decimal import Decimal
from enum import Enum
from typing import Any

from sqlalchemy import JSON, CheckConstraint, DateTime, ForeignKey, Numeric, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base
from app.models import Organization, new_id, now


class LinkAccess(str, Enum):
    PRIVATE = "private"
    PEOPLE = "people"  # Only the email addresses in ProjectEmail.
    ANYONE = "anyone"


class Project(Base):
    __tablename__ = "projects"
    __table_args__ = (
        # A project belongs to a business or to an individual, never to both.
        CheckConstraint(
            "(organization_id IS NULL) <> (owner_user_id IS NULL)", name="ck_projects_one_owner"
        ),
        CheckConstraint("access IN ('private', 'people', 'anyone')", name="ck_projects_access"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(100))
    address: Mapped[str] = mapped_column(String(200))
    organization_id: Mapped[str | None] = mapped_column(ForeignKey("organizations.id"), index=True)
    owner_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), index=True)
    created_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    access: Mapped[str] = mapped_column(String(20), default=LinkAccess.PRIVATE.value)
    is_sample: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    organization: Mapped[Organization | None] = relationship()


class ProjectPerson(Base):
    """An executive or an agent who received a project."""

    __tablename__ = "project_people"

    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True, index=True)


class ProjectEmail(Base):
    """Who can open the link when the access is "people"."""

    __tablename__ = "project_emails"

    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"), primary_key=True)
    email: Mapped[str] = mapped_column(String(254), primary_key=True)  # always lowercase


class ReferralCode(Base):
    """One code for each person in each business. A lead uses it to find the sender."""

    __tablename__ = "referral_codes"

    code: Mapped[str] = mapped_column(String(20), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"))

    __table_args__ = (UniqueConstraint("user_id", "organization_id"),)


class ShareLink(Base):
    """The link of one person for one project. The access is on the project."""

    __tablename__ = "share_links"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id"))
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    referral_code: Mapped[str | None] = mapped_column(ForeignKey("referral_codes.code"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    __table_args__ = (UniqueConstraint("project_id", "user_id"),)


class OpenedLink(Base):
    """A link that a buyer with an account opened. Only this person sees the list (F12)."""

    __tablename__ = "opened_links"

    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    link_key: Mapped[str] = mapped_column(ForeignKey("share_links.key", ondelete="CASCADE"), primary_key=True)
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class AccountCopy(Base):
    """The own copy of a home (F7) that a signed-in person saved. The account finds it on each device."""

    __tablename__ = "account_copies"

    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    copy_id: Mapped[str] = mapped_column(ForeignKey("copies.id", ondelete="CASCADE"), primary_key=True)
    # Not a hash: each device of the person needs the key itself to change the copy. It opens only this copy.
    edit_key: Mapped[str] = mapped_column(String(200))


class ProjectDetails(Base):
    """What the person answered on "Add a plan" (F17). Its own table: a project has no row until then."""

    __tablename__ = "project_details"

    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True)
    property_type: Mapped[str] = mapped_column(String(20))
    level: Mapped[str] = mapped_column(String(20))
    floors: Mapped[int]  # With the ground floor.


class ProjectUnit(Base):
    """One flat, house or shop of a project (F17)."""

    __tablename__ = "project_units"
    __table_args__ = (UniqueConstraint("project_id", "number", name="uq_project_units_number"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    # The unit stays when somebody deletes its plan.
    plan_id: Mapped[str | None] = mapped_column(ForeignKey("plans.id", ondelete="SET NULL"), index=True)
    number: Mapped[str] = mapped_column(String(24))
    floor: Mapped[int]  # 0 is the ground floor.
    mirrored: Mapped[bool] = mapped_column(default=False)
    # Empty: nobody set a price yet.
    price: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    currency: Mapped[str | None] = mapped_column(String(3))


class PlanDesign(Base):
    """The furniture, finishes and colours of the business for one plan (F7)."""

    __tablename__ = "plan_designs"

    plan_id: Mapped[str] = mapped_column(ForeignKey("plans.id", ondelete="CASCADE"), primary_key=True)
    design: Mapped[dict[str, Any]] = mapped_column(JSON)
    updated_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
