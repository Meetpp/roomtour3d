"""booking records (F14): what the buyer and the builder agreed, locked after both confirmed"""

from alembic import op
import sqlalchemy as sa

revision = "booking_records"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "booking_records",
        sa.Column("id", sa.String(36), nullable=False),
        sa.Column("organization_id", sa.String(36), nullable=False),
        sa.Column("lead_id", sa.String(36), nullable=False),
        sa.Column("unit_id", sa.String(36), nullable=False),
        sa.Column("agreed", sa.JSON(), nullable=False),
        sa.Column("created_by", sa.String(36), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("builder_confirmed_at", sa.DateTime(timezone=True)),
        sa.Column("builder_confirmed_by", sa.String(100)),
        sa.Column("buyer_confirmed_at", sa.DateTime(timezone=True)),
        sa.Column("time_zone", sa.String(60)),
        sa.Column("hash", sa.String(64)),
        sa.CheckConstraint(
            "buyer_confirmed_at IS NULL OR (builder_confirmed_at IS NOT NULL AND hash IS NOT NULL)",
            name="ck_booking_records_order",
        ),
        sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"], name="fk_booking_records_organization_id"),
        sa.ForeignKeyConstraint(["lead_id"], ["leads.id"], name="fk_booking_records_lead_id"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], name="fk_booking_records_created_by"),
        sa.PrimaryKeyConstraint("id", name="pk_booking_records"),
        sa.UniqueConstraint("lead_id", name="uq_booking_records_lead_id"),
        sa.UniqueConstraint("unit_id", name="uq_booking_records_unit_id"),
    )
    op.create_index(
        "ix_booking_records_organization_id_created_at", "booking_records", ["organization_id", "created_at"]
    )
    # The database itself refuses a change after the buyer confirmed.
    op.execute("""
CREATE OR REPLACE FUNCTION keep_booking_record() RETURNS trigger AS $$
BEGIN
    IF OLD.buyer_confirmed_at IS NOT NULL THEN
        RAISE EXCEPTION 'A confirmed booking record cannot change.';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END $$ LANGUAGE plpgsql;
""")
    op.execute("""
CREATE TRIGGER keep_booking_record BEFORE UPDATE OR DELETE ON booking_records
FOR EACH ROW EXECUTE FUNCTION keep_booking_record();
""")


def downgrade() -> None:
    op.drop_table("booking_records")
    op.execute("DROP FUNCTION keep_booking_record()")
