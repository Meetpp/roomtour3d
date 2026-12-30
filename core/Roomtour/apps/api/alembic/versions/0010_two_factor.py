"""two-step sign-in: on or off for a person, and the open steps"""

from alembic import op
import sqlalchemy as sa

revision = "0010"
down_revision = "units_and_designs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Off for everybody who has an account now.
    op.add_column("users", sa.Column("two_factor", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_table(
        "sign_in_steps",
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("purpose", sa.String(length=10), nullable=False),
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_sign_in_steps_user_id")),
        sa.PrimaryKeyConstraint("token_hash", name=op.f("pk_sign_in_steps")),
    )
    op.create_index(op.f("ix_sign_in_steps_user_id"), "sign_in_steps", ["user_id"])


def downgrade() -> None:
    # The password alone opens every account again.
    op.drop_index(op.f("ix_sign_in_steps_user_id"), table_name="sign_in_steps")
    op.drop_table("sign_in_steps")
    op.drop_column("users", "two_factor")
