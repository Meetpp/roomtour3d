"""the keys and models of the AI companies, and who reads the plans"""

from alembic import op
import sqlalchemy as sa

revision = "ai_plan_reading"
down_revision = "f23_privacy_policy"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ai_providers",
        sa.Column("company", sa.String(length=20), primary_key=True),
        sa.Column("key_locked", sa.Text()),
        sa.Column("model", sa.String(length=120)),
        sa.Column("model_ok", sa.Boolean(), nullable=False),
        sa.Column("tested_model", sa.String(length=120)),
        sa.Column("label", sa.String(length=60)),
        sa.Column("shown", sa.Boolean(), nullable=False),
        sa.Column("last_ok_at", sa.DateTime(timezone=True)),
        sa.Column("last_error", sa.String(length=200)),
        sa.Column("last_error_at", sa.DateTime(timezone=True)),
    )
    op.create_table(
        "plan_reader_choice",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("mode", sa.String(length=10), nullable=False),
        sa.Column("company", sa.String(length=20)),
        sa.Column("changed_by", sa.String(length=36), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("mode in ('engine', 'ai')", name="ck_plan_reader_choice_mode"),
        sa.CheckConstraint("id = 1", name="ck_plan_reader_choice_one_row"),
    )


def downgrade() -> None:
    op.drop_table("plan_reader_choice")
    op.drop_table("ai_providers")
