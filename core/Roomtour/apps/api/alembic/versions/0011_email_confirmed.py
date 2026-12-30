"""if a person showed that they read the mail of their address"""

from alembic import op
import sqlalchemy as sa

revision = "0011"
down_revision = "ai_spare_key"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("email_confirmed", sa.Boolean(), nullable=False, server_default=sa.false()))
    # They entered a code from an email to turn it on. We know nothing about the other people.
    op.execute("UPDATE users SET email_confirmed = true WHERE two_factor")


def downgrade() -> None:
    op.drop_column("users", "email_confirmed")
