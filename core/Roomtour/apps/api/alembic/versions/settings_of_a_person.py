"""settings of a person: language, currency, units of size and temperature"""

from alembic import op
import sqlalchemy as sa

revision = "settings"
down_revision = "f22_rates"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("language", sa.String(length=5), nullable=False, server_default="en"))
    op.add_column("users", sa.Column("currency", sa.String(length=3)))
    op.add_column("users", sa.Column("size_unit", sa.String(length=2), nullable=False, server_default="m"))
    op.add_column(
        "users", sa.Column("temperature_unit", sa.String(length=1), nullable=False, server_default="C")
    )


def downgrade() -> None:
    for column in ("temperature_unit", "size_unit", "currency", "language"):
        op.drop_column("users", column)
