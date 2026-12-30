"""a spare key for each AI company"""

from alembic import op
import sqlalchemy as sa

revision = "ai_spare_key"
down_revision = "ai_plan_reading"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("ai_providers", sa.Column("spare_key_locked", sa.Text()))


def downgrade() -> None:
    op.drop_column("ai_providers", "spare_key_locked")
