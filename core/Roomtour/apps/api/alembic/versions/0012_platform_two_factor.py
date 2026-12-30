"""the admin turns two-step sign-in on for every account, not each person"""

from alembic import op
import sqlalchemy as sa

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # No row means off.
    op.create_table(
        "platform_settings",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column("two_factor", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    # users.two_factor stays: older code on the shared database still reads it.


def downgrade() -> None:
    op.drop_table("platform_settings")
