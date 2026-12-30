"""Tables of the privacy policy and the answers of people to it (F23)."""

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models import new_id, now


class PolicyVersion(Base):
    """One published policy. Nobody changes or deletes a row: the answers of people point to it."""

    __tablename__ = "policy_versions"
    __table_args__ = (UniqueConstraint("major", "minor"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    # Two numbers and not a text, because 1.10 comes after 1.9.
    major: Mapped[int]
    minor: Mapped[int]
    title: Mapped[str] = mapped_column(String(100))
    text: Mapped[str] = mapped_column(Text)
    # The sentence beside the checkbox of a new account.
    sentence: Mapped[str] = mapped_column(String(300))
    what_changed: Mapped[str] = mapped_column(String(300))
    # Empty for the first version, which comes with the app.
    published_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    published_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    @property
    def number(self) -> str:
        return f"{self.major}.{self.minor}"


class PolicyDraft(Base):
    """The text that the admin works on. There is one draft, and nobody else sees it."""

    __tablename__ = "policy_draft"
    __table_args__ = (CheckConstraint("id = 1", name="ck_policy_draft_only_one"),)

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False, default=1)
    title: Mapped[str] = mapped_column(String(100))
    text: Mapped[str] = mapped_column(Text)
    sentence: Mapped[str] = mapped_column(String(300))
    saved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Consent(Base):
    """One answer of one person, with the version that they saw. A new answer is a new row."""

    __tablename__ = "consents"
    __table_args__ = (
        CheckConstraint("kind IN ('account', 'visits', 'contact')", name="ck_consents_kind"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    kind: Mapped[str] = mapped_column(String(10))
    answer: Mapped[bool]
    version_id: Mapped[str] = mapped_column(ForeignKey("policy_versions.id"), index=True)
    # The answer goes away with the account, for example one that nobody confirmed.
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    # The browser of a visitor with no account. Empty after a "no".
    visitor_id: Mapped[str | None] = mapped_column(String(36))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
