"""answers about a project, its units, and the saved design of a plan"""

from alembic import op
import sqlalchemy as sa

revision = "units_and_designs"
down_revision = "lead_history_dates"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "project_details",
        sa.Column("project_id", sa.String(length=36), sa.ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("property_type", sa.String(length=20), nullable=False),
        sa.Column("level", sa.String(length=20), nullable=False),
        sa.Column("floors", sa.Integer(), nullable=False),
    )
    op.create_table(
        "project_units",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column("project_id", sa.String(length=36), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("plan_id", sa.String(length=36), sa.ForeignKey("plans.id", ondelete="SET NULL")),
        sa.Column("number", sa.String(length=24), nullable=False),
        sa.Column("floor", sa.Integer(), nullable=False),
        sa.Column("mirrored", sa.Boolean(), nullable=False),
        sa.Column("price", sa.Numeric(14, 2)),
        sa.Column("currency", sa.String(length=3)),
        sa.UniqueConstraint("project_id", "number", name="uq_project_units_number"),
    )
    op.create_index("ix_project_units_project_id", "project_units", ["project_id"])
    op.create_index("ix_project_units_plan_id", "project_units", ["plan_id"])
    op.create_table(
        "plan_designs",
        sa.Column("plan_id", sa.String(length=36), sa.ForeignKey("plans.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("design", sa.JSON(), nullable=False),
        sa.Column("updated_by", sa.String(length=36), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    for table in ("plan_designs", "project_units", "project_details"):
        op.drop_table(table)
