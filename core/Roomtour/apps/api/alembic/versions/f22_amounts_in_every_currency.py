"""a payment can be in every currency, and some of them have very large amounts"""

from alembic import op
import sqlalchemy as sa

revision = 'f22_currencies'
down_revision = 'f22_rates'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column('payments', 'amount', existing_type=sa.Integer(), type_=sa.BigInteger(), existing_nullable=False)


def downgrade() -> None:
    op.alter_column('payments', 'amount', existing_type=sa.BigInteger(), type_=sa.Integer(), existing_nullable=False)
