"""Add one remembered assistant search per account."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "914b4a8eac37"
down_revision = "5794f613f5d1"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "assistant_saved_searches",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("filters", JSONB(), nullable=False),
    )


def downgrade():
    op.drop_table("assistant_saved_searches")
