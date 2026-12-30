"""Tables of the AI that reads the plans. Only the Room Tour 3D admin changes them (app/routers/plan_reading.py)."""

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models import now


class AiProvider(Base):
    """The key and the model of one company. No row: the admin did not open its card yet."""

    __tablename__ = "ai_providers"

    company: Mapped[str] = mapped_column(String(20), primary_key=True)
    key_locked: Mapped[str | None] = mapped_column(Text)  # Encrypted, see ai_settings.py.
    spare_key_locked: Mapped[str | None] = mapped_column(Text)  # We use it when the first key fails.
    model: Mapped[str | None] = mapped_column(String(120))
    model_ok: Mapped[bool] = mapped_column(default=False)  # `model` passed the test with this key.
    tested_model: Mapped[str | None] = mapped_column(String(120))  # The last model that passed.
    label: Mapped[str | None] = mapped_column(String(60))
    shown: Mapped[bool] = mapped_column(default=True)
    last_ok_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_error: Mapped[str | None] = mapped_column(String(200))
    last_error_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PlanReaderChoice(Base):
    """Who reads the plans first. Only the row with id 1."""

    __tablename__ = "plan_reader_choice"
    __table_args__ = (
        CheckConstraint("mode in ('engine', 'ai')", name="ck_plan_reader_choice_mode"),
        CheckConstraint("id = 1", name="ck_plan_reader_choice_one_row"),
    )

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    mode: Mapped[str] = mapped_column(String(10), default="engine")
    company: Mapped[str | None] = mapped_column(String(20))
    changed_by: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
