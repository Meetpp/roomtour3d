"""the call date and the booking date in the history of a lead"""

from alembic import op
import sqlalchemy as sa

revision = "lead_history_dates"
down_revision = "settings_f22_currencies"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("lead_history", sa.Column("call_at", sa.DateTime(timezone=True)))
    op.add_column("lead_history", sa.Column("booked_on", sa.Date()))


def downgrade() -> None:
    op.drop_column("lead_history", "booked_on")
    op.drop_column("lead_history", "call_at")
