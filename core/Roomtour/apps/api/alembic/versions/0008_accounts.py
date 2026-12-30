"""accounts: email confirmation, more about a business, and an agent with several businesses"""

from alembic import op
import sqlalchemy as sa

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # False for everybody who has an account now, so nobody is locked out.
    op.add_column(
        "users", sa.Column("email_pending", sa.Boolean(), nullable=False, server_default=sa.false())
    )
    # Empty for a business from before this form.
    op.add_column("organizations", sa.Column("kind", sa.String(length=20)))
    op.add_column("organizations", sa.Column("project_count", sa.String(length=10)))
    op.add_column("organizations", sa.Column("has_architect", sa.Boolean()))
    op.add_column("organizations", sa.Column("country", sa.String(length=2)))
    op.add_column("organizations", sa.Column("rejection_reason", sa.String(length=500)))

    op.drop_constraint("pk_memberships", "memberships", type_="primary")
    op.create_primary_key("pk_memberships", "memberships", ["user_id", "organization_id"])
    op.create_index(
        "uq_memberships_one_business",
        "memberships",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("role <> 'agent'"),
    )


def downgrade() -> None:
    # This stops with an error if an agent has two businesses. Then a person must choose one.
    op.drop_index("uq_memberships_one_business", table_name="memberships")
    op.drop_constraint("pk_memberships", "memberships", type_="primary")
    op.create_primary_key("pk_memberships", "memberships", ["user_id"])
    for column in ("rejection_reason", "country", "has_architect", "project_count", "kind"):
        op.drop_column("organizations", column)
    op.drop_column("users", "email_pending")
