"""projects people and links"""

from alembic import op
import sqlalchemy as sa

revision = '0005'
down_revision = '0004'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('projects',
    sa.Column('id', sa.String(length=36), nullable=False),
    sa.Column('name', sa.String(length=100), nullable=False),
    sa.Column('address', sa.String(length=200), nullable=False),
    sa.Column('organization_id', sa.String(length=36), nullable=True),
    sa.Column('owner_user_id', sa.String(length=36), nullable=True),
    sa.Column('created_by', sa.String(length=36), nullable=False),
    sa.Column('access', sa.String(length=20), nullable=False),
    sa.Column('is_sample', sa.Boolean(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("access IN ('private', 'people', 'anyone')", name='ck_projects_access'),
    sa.CheckConstraint('(organization_id IS NULL) <> (owner_user_id IS NULL)', name='ck_projects_one_owner'),
    sa.ForeignKeyConstraint(['created_by'], ['users.id'], name=op.f('fk_projects_created_by')),
    sa.ForeignKeyConstraint(['organization_id'], ['organizations.id'], name=op.f('fk_projects_organization_id')),
    sa.ForeignKeyConstraint(['owner_user_id'], ['users.id'], name=op.f('fk_projects_owner_user_id')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_projects'))
    )
    op.create_index(op.f('ix_projects_organization_id'), 'projects', ['organization_id'], unique=False)
    op.create_index(op.f('ix_projects_owner_user_id'), 'projects', ['owner_user_id'], unique=False)
    op.create_table('referral_codes',
    sa.Column('code', sa.String(length=20), nullable=False),
    sa.Column('user_id', sa.String(length=36), nullable=False),
    sa.Column('organization_id', sa.String(length=36), nullable=False),
    sa.ForeignKeyConstraint(['organization_id'], ['organizations.id'], name=op.f('fk_referral_codes_organization_id')),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_referral_codes_user_id')),
    sa.PrimaryKeyConstraint('code', name=op.f('pk_referral_codes')),
    sa.UniqueConstraint('user_id', 'organization_id', name=op.f('uq_referral_codes_user_id'))
    )
    op.create_table('project_emails',
    sa.Column('project_id', sa.String(length=36), nullable=False),
    sa.Column('email', sa.String(length=254), nullable=False),
    sa.ForeignKeyConstraint(['project_id'], ['projects.id'], name=op.f('fk_project_emails_project_id')),
    sa.PrimaryKeyConstraint('project_id', 'email', name=op.f('pk_project_emails'))
    )
    op.create_table('project_people',
    sa.Column('project_id', sa.String(length=36), nullable=False),
    sa.Column('user_id', sa.String(length=36), nullable=False),
    sa.ForeignKeyConstraint(['project_id'], ['projects.id'], name=op.f('fk_project_people_project_id')),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_project_people_user_id')),
    sa.PrimaryKeyConstraint('project_id', 'user_id', name=op.f('pk_project_people'))
    )
    op.create_index(op.f('ix_project_people_user_id'), 'project_people', ['user_id'], unique=False)
    op.create_table('share_links',
    sa.Column('key', sa.String(length=64), nullable=False),
    sa.Column('project_id', sa.String(length=36), nullable=False),
    sa.Column('user_id', sa.String(length=36), nullable=False),
    sa.Column('referral_code', sa.String(length=20), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['project_id'], ['projects.id'], name=op.f('fk_share_links_project_id')),
    sa.ForeignKeyConstraint(['referral_code'], ['referral_codes.code'], name=op.f('fk_share_links_referral_code')),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_share_links_user_id')),
    sa.PrimaryKeyConstraint('key', name=op.f('pk_share_links')),
    sa.UniqueConstraint('project_id', 'user_id', name=op.f('uq_share_links_project_id'))
    )


def downgrade() -> None:
    op.drop_table('share_links')
    op.drop_index(op.f('ix_project_people_user_id'), table_name='project_people')
    op.drop_table('project_people')
    op.drop_table('project_emails')
    op.drop_table('referral_codes')
    op.drop_index(op.f('ix_projects_owner_user_id'), table_name='projects')
    op.drop_index(op.f('ix_projects_organization_id'), table_name='projects')
    op.drop_table('projects')
