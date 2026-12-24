"""Store private account names and thumbnails separately from candidate profiles."""
from alembic import op
import sqlalchemy as sa

revision = "a05ceb10fe42"
down_revision = "dc8c770eeef8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "account_settings",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("display_name", sa.String(80)),
        sa.Column("photo", sa.LargeBinary()),
    )


def downgrade() -> None:
    op.drop_table("account_settings")
