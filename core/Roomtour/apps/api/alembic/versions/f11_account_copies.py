"""the own copy of a home belongs to an account"""

from alembic import op
import sqlalchemy as sa

revision = "f11_account_copies"
down_revision = "plan_scope"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "account_copies",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("copy_id", sa.String(length=36), nullable=False),
        sa.Column("edit_key", sa.String(length=200), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_account_copies_user_id"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["copy_id"], ["copies.id"], name=op.f("fk_account_copies_copy_id"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "copy_id", name=op.f("pk_account_copies")),
    )


def downgrade() -> None:
    op.drop_table("account_copies")
