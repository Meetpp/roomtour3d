"""the links that a buyer with an account opened, for the page "Compare" (F12)"""

from alembic import op
import sqlalchemy as sa

revision = "f12_opened_links"
down_revision = "booking_payments"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "opened_links",
        sa.Column("user_id", sa.String(length=36), nullable=False),
        sa.Column("link_key", sa.String(length=64), nullable=False),
        sa.Column("opened_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_opened_links_user_id"), ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["link_key"], ["share_links.key"], name=op.f("fk_opened_links_link_key"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "link_key", name=op.f("pk_opened_links")),
    )


def downgrade() -> None:
    op.drop_table("opened_links")
