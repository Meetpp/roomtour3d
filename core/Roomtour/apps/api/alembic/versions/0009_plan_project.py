"""a plan can belong to a project

This was 0007 on feat/projects-hardik, applied to the shared database on 2026-12-25,
before develop had its own 0007 (email links). It now comes after 0008. It checks first,
so a database that already has the column only moves its version.
"""

from alembic import op
import sqlalchemy as sa

revision = '0009'
down_revision = '0008'
branch_labels = None
depends_on = None


def upgrade() -> None:
    columns = {column['name'] for column in sa.inspect(op.get_bind()).get_columns('plans')}
    if 'project_id' in columns:
        return
    op.add_column('plans', sa.Column('project_id', sa.String(length=36), nullable=True))
    op.create_index(op.f('ix_plans_project_id'), 'plans', ['project_id'], unique=False)
    op.create_foreign_key(op.f('fk_plans_project_id'), 'plans', 'projects', ['project_id'], ['id'])


def downgrade() -> None:
    op.drop_constraint(op.f('fk_plans_project_id'), 'plans', type_='foreignkey')
    op.drop_index(op.f('ix_plans_project_id'), table_name='plans')
    op.drop_column('plans', 'project_id')
