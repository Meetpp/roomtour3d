"""Tables of F22: wallets, payments, credit history, prices and credit rates."""

from datetime import datetime

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models import new_id, now


class Wallet(Base):
    """The plan and the credits of one payer: a business, or a person who works alone."""

    __tablename__ = "wallets"
    __table_args__ = (
        CheckConstraint("(user_id IS NULL) <> (organization_id IS NULL)", name="ck_wallets_one_payer"),
        CheckConstraint("plan_credits >= 0 AND extra_credits >= 0", name="ck_wallets_not_negative"),
        CheckConstraint("(plan IS NULL) = (plan_ends_at IS NULL)", name="ck_wallets_plan_end"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), unique=True)
    organization_id: Mapped[str | None] = mapped_column(ForeignKey("organizations.id"), unique=True)
    plan: Mapped[str | None] = mapped_column(String(20))
    plan_ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Credits of the plan end with the plan. Extra credits (free or bought) stay.
    plan_credits: Mapped[int] = mapped_column(default=0)
    extra_credits: Mapped[int] = mapped_column(default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

    @property
    def plan_is_active(self) -> bool:
        return self.plan_ends_at is not None and self.plan_ends_at > now()

    @property
    def balance(self) -> int:
        return self.extra_credits + (self.plan_credits if self.plan_is_active else 0)


class Payment(Base):
    """One Razorpay order. No card data: Razorpay keeps it."""

    __tablename__ = "payments"
    __table_args__ = (
        CheckConstraint("status IN ('created', 'paid', 'failed')", name="ck_payments_status"),
        CheckConstraint("amount > 0", name="ck_payments_amount"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    wallet_id: Mapped[str] = mapped_column(ForeignKey("wallets.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))  # who paid
    item: Mapped[str] = mapped_column(String(20))  # a plan or a credit pack of app/prices.py
    # In the smallest unit of the currency: 500 is $5.00, or 500 yen.
    amount: Mapped[int] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(String(3))
    # What the person bought. A later change of the item does not change it.
    credits: Mapped[int]
    # Of a plan, all paid at once. `amount` and `credits` are for all of them together. A pack has 1.
    months: Mapped[int] = mapped_column(default=1, server_default="1")
    status: Mapped[str] = mapped_column(String(10), default="created")
    razorpay_order_id: Mapped[str | None] = mapped_column(String(40), unique=True)
    razorpay_payment_id: Mapped[str | None] = mapped_column(String(40), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class CreditEntry(Base):
    """One line of the credit history. Credits added are positive, credits used are negative."""

    __tablename__ = "credit_history"
    __table_args__ = (
        # The same thing never costs credits two times, also after a double click.
        Index(
            "uq_credit_history_once",
            "wallet_id",
            "action",
            "reference",
            unique=True,
            postgresql_where=text("refunded_at IS NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    wallet_id: Mapped[str] = mapped_column(ForeignKey("wallets.id"))
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(40))
    reference: Mapped[str] = mapped_column(String(60))  # the home, the reading, the clip or the payment
    plan_credits: Mapped[int] = mapped_column(default=0)
    extra_credits: Mapped[int] = mapped_column(default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    refunded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PriceChange(Base):
    """A new price that the Room Tour 3D admin set. The newest row of an item is its price now.

    A row never changes and is never deleted: together the rows are the history.
    """

    __tablename__ = "price_changes"
    __table_args__ = (
        CheckConstraint("credits > 0 AND price > 0", name="ck_price_changes_positive"),
        Index("ix_price_changes_item_created_at", "item", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    item: Mapped[str] = mapped_column(String(20))  # an ID of app/prices.py
    credits: Mapped[int]
    price: Mapped[int]  # US cents
    changed_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class RateChange(Base):
    """A new number of credits that the Room Tour 3D admin set for one action of one payer.

    It works like PriceChange: the newest row counts now, and together the rows are the history.
    """

    __tablename__ = "rate_changes"
    __table_args__ = (
        CheckConstraint("credits >= 0", name="ck_rate_changes_not_negative"),
        Index("ix_rate_changes_newest", "payer", "action", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    payer: Mapped[str] = mapped_column(String(20))  # a Payer of app/prices.py
    action: Mapped[str] = mapped_column(String(40))  # an Action of app/prices.py
    credits: Mapped[int]  # 0: free
    changed_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class BookingPayment(Base):
    """One Razorpay order for the booking amount of a locked booking record (F14). No card data."""

    __tablename__ = "booking_payments"
    __table_args__ = (
        # extra: the same record was paid a second time, so this money must go back.
        CheckConstraint("status IN ('created', 'paid', 'extra')", name="ck_booking_payments_status"),
        CheckConstraint("amount > 0", name="ck_booking_payments_amount"),
        Index("uq_booking_payments_paid", "booking_id", unique=True, postgresql_where=text("status = 'paid'")),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    booking_id: Mapped[str] = mapped_column(ForeignKey("booking_records.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))  # the team member who opened the payment
    amount: Mapped[int] = mapped_column(BigInteger)  # in the smallest unit of the currency
    currency: Mapped[str] = mapped_column(String(3))
    status: Mapped[str] = mapped_column(String(10), default="created")
    razorpay_order_id: Mapped[str] = mapped_column(String(40), unique=True)
    razorpay_payment_id: Mapped[str | None] = mapped_column(String(40), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
