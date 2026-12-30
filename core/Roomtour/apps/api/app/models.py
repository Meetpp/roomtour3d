"""Tables. Sign-in owns users, organizations, memberships, invitations, sessions
and email_links.
F4 to F8 own service_cache, copies and home_settings.
F13 and F20 own events, leads and lead_history.
F14 owns booking_records.
"""

import uuid
from datetime import date, datetime, timezone
from enum import Enum
from typing import Any

from sqlalchemy import DDL, JSON, CheckConstraint, Date, DateTime, ForeignKey, Index, String, Text, UniqueConstraint, event, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


class Role(str, Enum):
    PLATFORM_ADMIN = "platform_admin"
    OWNER = "owner"
    ADMIN = "admin"
    ARCHITECT = "architect"
    EXECUTIVE = "executive"
    AGENT = "agent"
    BUYER = "buyer"
    INDIVIDUAL = "individual"


class OrgStatus(str, Enum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


def now() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str] = mapped_column(String(254), unique=True)  # always lowercase
    password_hash: Mapped[str] = mapped_column(String(255))
    account_type: Mapped[str] = mapped_column(String(20))  # individual or business
    is_platform_admin: Mapped[bool] = mapped_column(default=False)
    # True until the person opens the link in our email (EMAIL_CONFIRMATION in .env).
    email_pending: Mapped[bool] = mapped_column(default=False)
    # True after the person used a code or a link that we sent to this address. Not the opposite
    # of email_pending: with EMAIL_CONFIRMATION off, an account starts and both are False.
    # Without it, never use the address as a proof of who the person is.
    email_confirmed: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    # Choices of the Settings page (app/routers/settings.py). Empty currency: that of the unit.
    language: Mapped[str] = mapped_column(String(5), default="en", server_default="en")
    currency: Mapped[str | None] = mapped_column(String(3))
    size_unit: Mapped[str] = mapped_column(String(2), default="m", server_default="m")

    memberships: Mapped[list["Membership"]] = relationship(
        back_populates="user",
        foreign_keys="Membership.user_id",
        order_by="Membership.created_at",
    )

    @property
    def membership(self) -> "Membership | None":
        """The business of this person. An agent can have more: then the first one they joined.

        Do not use it for data that an agent sees. Read `memberships` there.
        """
        return self.memberships[0] if self.memberships else None


class Organization(Base):
    __tablename__ = "organizations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(150))
    city: Mapped[str] = mapped_column(String(100))
    phone: Mapped[str] = mapped_column(String(30))
    # Empty for a business from before these questions.
    kind: Mapped[str | None] = mapped_column(String(20))
    project_count: Mapped[str | None] = mapped_column(String(10))
    has_architect: Mapped[bool | None]
    country: Mapped[str | None] = mapped_column(String(2))  # ISO code, for example IN
    status: Mapped[str] = mapped_column(String(20), default=OrgStatus.PENDING.value)
    # The last refusal. It stays when the owner sends the form again, so the admin can compare.
    rejection_reason: Mapped[str | None] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Membership(Base):
    """A person in a business. Only an agent can be in more than one, and is an agent in each."""

    __tablename__ = "memberships"
    __table_args__ = (
        Index(
            "uq_memberships_one_business", "user_id", unique=True, postgresql_where=text("role <> 'agent'")
        ),
    )

    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    organization_id: Mapped[str] = mapped_column(
        ForeignKey("organizations.id"), primary_key=True, index=True
    )
    role: Mapped[str] = mapped_column(String(20))
    invited_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    user: Mapped[User] = relationship(back_populates="memberships", foreign_keys=[user_id])
    organization: Mapped[Organization] = relationship()


class Invitation(Base):
    __tablename__ = "invitations"

    """One invite link. A row is never deleted: together the rows are the history."""

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    # The public name of the row. The hash of the token stays inside the API.
    id: Mapped[str] = mapped_column(String(36), unique=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"), index=True)
    role: Mapped[str] = mapped_column(String(20))
    invited_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    # Who the link is for. Rows from before the history have no name and no email.
    name: Mapped[str | None] = mapped_column(String(100), default=None)
    email: Mapped[str | None] = mapped_column(String(254), default=None)  # always lowercase
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    accepted_user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), default=None)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    revoked_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), default=None)
    # True when a newer link took the place of this one.
    replaced: Mapped[bool] = mapped_column(default=False)

    organization: Mapped[Organization] = relationship()
    inviter: Mapped[User] = relationship(foreign_keys=[invited_by])
    revoker: Mapped[User | None] = relationship(foreign_keys=[revoked_by])


class AuthSession(Base):
    __tablename__ = "sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PlatformSetting(Base):
    """The choices of the Room Tour 3D admin for every account. One row, made on the first change."""

    __tablename__ = "platform_settings"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False, default=1)
    # True: after the password, every account enters a code from an email (app/two_factor.py).
    two_factor: Mapped[bool] = mapped_column(default=False)


class StepPurpose(str, Enum):
    LOGIN = "login"
    CONFIRM = "confirm"


class SignInStep(Base):
    """A code that we sent by email, and that is still missing. It is not a session."""

    __tablename__ = "sign_in_steps"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    purpose: Mapped[str] = mapped_column(String(10))
    # Of the token and the code together, so the database alone does not give the code.
    code_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class LinkPurpose(str, Enum):
    RESET = "reset"
    CONFIRM = "confirm"


class EmailLink(Base):
    """A secret link that we sent by email. A new one replaces the last one for the same purpose."""

    __tablename__ = "email_links"
    __table_args__ = (UniqueConstraint("user_id", "purpose"),)

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    purpose: Mapped[str] = mapped_column(String(10))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ServiceAnswer(Base):
    """The last answer of an outside service, for when the service is down."""

    __tablename__ = "service_cache"

    key: Mapped[str] = mapped_column(Text, primary_key=True)
    answer: Mapped[Any] = mapped_column(JSON)
    saved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class HomeCopy(Base):
    """The changes of one buyer. The home of the builder never changes."""

    __tablename__ = "copies"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    home_id: Mapped[str] = mapped_column(String(60), index=True)
    edit_key_hash: Mapped[str] = mapped_column(String(64))
    state: Mapped[dict[str, Any]] = mapped_column(JSON)
    consent: Mapped[bool]
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


class HomeSettings(Base):
    __tablename__ = "home_settings"

    home_id: Mapped[str] = mapped_column(String(60), primary_key=True)
    vastu_hidden: Mapped[bool]


class PlanStatus(str, Enum):
    READING = "reading"
    CHECK = "check"
    READY = "ready"
    FAILED = "failed"


class Plan(Base):
    """F1. A plan file, what we read in it, and the corrections of the user."""

    __tablename__ = "plans"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    # Empty for an individual.
    organization_id: Mapped[str | None] = mapped_column(ForeignKey("organizations.id"), index=True, default=None)
    name: Mapped[str] = mapped_column(String(120))
    # The project of this plan. Empty: not in a project yet.
    project_id: Mapped[str | None] = mapped_column(ForeignKey("projects.id"), index=True, default=None)
    # What the user wants: "unit", "floor" or "building". Empty: not selected yet, so nobody reads the file.
    scope: Mapped[str | None] = mapped_column(String(10), default=None)
    file_kind: Mapped[str] = mapped_column(String(10))
    file_hash: Mapped[str] = mapped_column(String(64))
    pages: Mapped[int] = mapped_column(default=0)
    pages_in_file: Mapped[int] = mapped_column(default=0)
    status: Mapped[str] = mapped_column(String(20), default=PlanStatus.READING.value)
    # Counts the readings, so that an old one cannot overwrite a new one.
    attempt: Mapped[int] = mapped_column(default=0)
    message: Mapped[str | None] = mapped_column(String(300), default=None)
    choices: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    choice: Mapped[int | None] = mapped_column(default=None)
    # In the format of app/home_format.py.
    home: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True), default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Event(Base):
    """One action of an anonymous visitor who agreed (F13). No name, contact or IP address.

    Every click is a new row. One general shape, so a new room or button needs no change here:
    ("visit", "home", ""), ("click", "feature", "sunlight"), ("click", "room", "Kitchen"),
    ("view", "plan", <plan ID>).
    """

    __tablename__ = "events"
    __table_args__ = (
        # A refresh sends the same visit again. It counts one time.
        Index(
            "uq_events_visit", "visit_id", "home_id", unique=True, postgresql_where=text("action = 'visit'")
        ),
        Index("ix_events_organization_id_created_at", "organization_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    action: Mapped[str] = mapped_column(String(40))
    target_type: Mapped[str] = mapped_column(String(40))
    target: Mapped[str] = mapped_column(String(120), default="")
    home_id: Mapped[str] = mapped_column(String(60), index=True)
    organization_id: Mapped[str | None] = mapped_column(ForeignKey("organizations.id"))
    # The team member whose link the visitor used.
    member_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), index=True)
    visitor_id: Mapped[str] = mapped_column(String(36))  # random, one for each browser
    visit_id: Mapped[str] = mapped_column(String(36))  # random, one for each visit
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Lead(Base):
    """A person who said "I am interested" and gave a contact (F20)."""

    __tablename__ = "leads"
    __table_args__ = (
        CheckConstraint("email IS NOT NULL OR phone IS NOT NULL", name="ck_leads_contact"),
        CheckConstraint("status <> 'call_again' OR call_at IS NOT NULL", name="ck_leads_call_at"),
        CheckConstraint("status <> 'booked' OR booked_on IS NOT NULL", name="ck_leads_booked_on"),
        Index("ix_leads_organization_id_updated_at", "organization_id", "updated_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    home_id: Mapped[str] = mapped_column(String(60), index=True)
    # Both are empty when nobody owns the home yet. Then nobody sees the lead.
    organization_id: Mapped[str | None] = mapped_column(ForeignKey("organizations.id"))
    member_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str | None] = mapped_column(String(254))  # always lowercase
    phone: Mapped[str | None] = mapped_column(String(16))  # digits, with "+" in front if given
    # Joins the visits to the name. Empty when the buyer did not agree to be counted.
    visitor_id: Mapped[str | None] = mapped_column(String(36), index=True)
    status: Mapped[str] = mapped_column(String(20), default="new")
    call_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    booked_on: Mapped[date | None]
    # The moment of "Ask for a call", with the checkbox of the form.
    agreed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    member: Mapped[User | None] = relationship()
    organization: Mapped[Organization | None] = relationship()
    history: Mapped[list["LeadHistory"]] = relationship(order_by="LeadHistory.created_at.desc()")
    booking: Mapped["BookingRecord | None"] = relationship(viewonly=True, lazy="selectin")


class LeadHistory(Base):
    __tablename__ = "lead_history"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    lead_id: Mapped[str] = mapped_column(ForeignKey("leads.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(20))  # a lead status, or "interested" for the form
    note: Mapped[str | None] = mapped_column(String(500))
    # The date that this change set. Empty for other statuses, and for changes from before these columns.
    call_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    booked_on: Mapped[date | None] = mapped_column(Date)
    # Empty when the buyer sent the form.
    changed_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    person: Mapped[User | None] = relationship()


class BookingRecord(Base):
    """What the buyer and the builder agreed about one home (F14).

    `agreed` is a copy, so a later change of the home, the price or a name does not reach it.
    The trigger below refuses each change after the buyer confirmed, also outside the API.
    """

    __tablename__ = "booking_records"
    __table_args__ = (
        CheckConstraint(
            "buyer_confirmed_at IS NULL OR (builder_confirmed_at IS NOT NULL AND hash IS NOT NULL)",
            name="ck_booking_records_order",
        ),
        Index("ix_booking_records_organization_id_created_at", "organization_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    organization_id: Mapped[str] = mapped_column(ForeignKey("organizations.id"))
    # One record for each lead and for each unit. Two clicks cannot make a second one.
    lead_id: Mapped[str] = mapped_column(ForeignKey("leads.id"), unique=True)
    # No foreign key: the record stays the same when somebody deletes the unit.
    unit_id: Mapped[str] = mapped_column(String(36), unique=True)
    agreed: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    builder_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    builder_confirmed_by: Mapped[str | None] = mapped_column(String(100))  # the name at that moment
    buyer_confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Where the buyer confirmed, for example "Asia/Kolkata".
    time_zone: Mapped[str | None] = mapped_column(String(60))
    # SHA-256 of all values above. Another value gives another hash.
    hash: Mapped[str | None] = mapped_column(String(64))


# The migration booking_records.py has the same text. This one is for the tables of the tests.
event.listen(
    BookingRecord.__table__,
    "after_create",
    DDL("""
CREATE OR REPLACE FUNCTION keep_booking_record() RETURNS trigger AS $$
BEGIN
    IF OLD.buyer_confirmed_at IS NOT NULL THEN
        RAISE EXCEPTION 'A confirmed booking record cannot change.';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER keep_booking_record BEFORE UPDATE OR DELETE ON booking_records
FOR EACH ROW EXECUTE FUNCTION keep_booking_record();
"""),
)
