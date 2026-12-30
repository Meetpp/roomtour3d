"""how many months of a plan one payment buys (F22)"""

from alembic import op
import sqlalchemy as sa

revision = "f22_months"
down_revision = "f12_opened_links"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("payments", sa.Column("months", sa.Integer(), server_default="1", nullable=False))


def downgrade() -> None:
    op.drop_column("payments", "months")
