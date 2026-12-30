"""booking payments (F14): the test payment of the booking amount of a locked record"""

from alembic import op
import sqlalchemy as sa

revision = "booking_payments"
down_revision = "f11_account_copies"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "booking_payments",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("booking_id", sa.String(36), nullable=False),
        sa.Column("user_id", sa.String(36), nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("razorpay_order_id", sa.String(40), nullable=False),
        sa.Column("razorpay_payment_id", sa.String(40)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("paid_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("status IN ('created', 'paid', 'extra')", name="ck_booking_payments_status"),
        sa.CheckConstraint("amount > 0", name="ck_booking_payments_amount"),
        sa.ForeignKeyConstraint(["booking_id"], ["booking_records.id"], name="fk_booking_payments_booking_id"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_booking_payments_user_id"),
        sa.PrimaryKeyConstraint("id", name="pk_booking_payments"),
        sa.UniqueConstraint("razorpay_order_id", name="uq_booking_payments_razorpay_order_id"),
        sa.UniqueConstraint("razorpay_payment_id", name="uq_booking_payments_razorpay_payment_id"),
    )
    op.create_index("ix_booking_payments_booking_id", "booking_payments", ["booking_id"])
    op.create_index(
        "uq_booking_payments_paid", "booking_payments", ["booking_id"], unique=True,
        postgresql_where=sa.text("status = 'paid'"),
    )  # fmt: skip


def downgrade() -> None:
    op.drop_table("booking_payments")
