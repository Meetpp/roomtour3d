"""the credits of each action, set by the TwinNest admin"""

from alembic import op
import sqlalchemy as sa

revision = 'f22_rates'
down_revision = 'f22_prices'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('rate_changes',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('payer', sa.String(length=20), nullable=False),
    sa.Column('action', sa.String(length=40), nullable=False),
    sa.Column('credits', sa.Integer(), nullable=False),
    sa.Column('changed_by', sa.String(length=36), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint('credits >= 0', name='ck_rate_changes_not_negative'),
    sa.ForeignKeyConstraint(['changed_by'], ['users.id'], name=op.f('fk_rate_changes_changed_by')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_rate_changes'))
    )
    op.create_index('ix_rate_changes_newest', 'rate_changes', ['payer', 'action', 'created_at'], unique=False)


def downgrade() -> None:
    op.drop_index('ix_rate_changes_newest', table_name='rate_changes')
    op.drop_table('rate_changes')
