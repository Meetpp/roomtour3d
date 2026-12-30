"""what the user wants from a plan: a unit, a floor or a building"""

from alembic import op
import sqlalchemy as sa

revision = "plan_scope"
down_revision = "booking_records"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("plans", sa.Column("scope", sa.String(10)))


def downgrade() -> None:
    op.drop_column("plans", "scope")
