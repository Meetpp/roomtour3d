"""prices in the database, and the credits of each payment"""

from alembic import op
import sqlalchemy as sa

revision = 'f22_prices'
down_revision = 'f22_payments'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('price_changes',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('item', sa.String(length=20), nullable=False),
    sa.Column('credits', sa.Integer(), nullable=False),
    sa.Column('price', sa.Integer(), nullable=False),
    sa.Column('changed_by', sa.String(length=36), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint('credits > 0 AND price > 0', name='ck_price_changes_positive'),
    sa.ForeignKeyConstraint(['changed_by'], ['users.id'], name=op.f('fk_price_changes_changed_by')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_price_changes'))
    )
    op.create_index('ix_price_changes_item_created_at', 'price_changes', ['item', 'created_at'], unique=False)
    # Nobody could pay before this version, so an old row can only be an order that nobody finished.
    op.add_column('payments', sa.Column('credits', sa.Integer(), nullable=False, server_default='0'))
    op.alter_column('payments', 'credits', server_default=None)


def downgrade() -> None:
    op.drop_column('payments', 'credits')
    op.drop_index('ix_price_changes_item_created_at', table_name='price_changes')
    op.drop_table('price_changes')
