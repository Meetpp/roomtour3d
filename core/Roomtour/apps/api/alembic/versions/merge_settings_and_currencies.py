"""Join account settings and multi-currency payments after both upgrades have run."""

revision = "settings_f22_currencies"
down_revision = ("settings", "f22_currencies")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
