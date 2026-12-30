"""invitation history: who a link is for, and what happened to it"""

from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    add = lambda column: op.add_column("invitations", column)
    add(sa.Column("id", sa.String(length=36), nullable=True))
    add(sa.Column("name", sa.String(length=100), nullable=True))
    add(sa.Column("email", sa.String(length=254), nullable=True))
    add(sa.Column("created_at", sa.DateTime(timezone=True), nullable=True))
    add(sa.Column("accepted_user_id", sa.String(length=36), nullable=True))
    add(sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True))
    add(sa.Column("revoked_by", sa.String(length=36), nullable=True))
    add(sa.Column("replaced", sa.Boolean(), nullable=False, server_default=sa.false()))

    # Old links lasted 48 hours, so their creation time is known from the end time.
    op.execute(
        "UPDATE invitations SET id = gen_random_uuid()::text, "
        "created_at = expires_at - interval '48 hours'"
    )
    op.alter_column("invitations", "id", nullable=False)
    op.alter_column("invitations", "created_at", nullable=False)
    op.alter_column("invitations", "replaced", server_default=None)

    op.create_unique_constraint("uq_invitations_id", "invitations", ["id"])
    for column in ("accepted_user_id", "revoked_by"):
        op.create_foreign_key(f"fk_invitations_{column}", "invitations", "users", [column], ["id"])


def downgrade() -> None:
    for name in ("fk_invitations_accepted_user_id", "fk_invitations_revoked_by"):
        op.drop_constraint(name, "invitations", type_="foreignkey")
    op.drop_constraint("uq_invitations_id", "invitations", type_="unique")
    for column in (
        "id", "name", "email", "created_at", "accepted_user_id",
        "revoked_at", "revoked_by", "replaced",
    ):
        op.drop_column("invitations", column)
