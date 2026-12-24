"""Shared fixed-window API and Gemini usage counters."""
from alembic import op
import sqlalchemy as sa

revision = "c46d8173b2a9"
down_revision = "a05ceb10fe42"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "usage_counters",
        sa.Column("expires_at", sa.BigInteger(), primary_key=True),
        sa.Column("bucket", sa.String(96), primary_key=True),
        sa.Column("amount", sa.BigInteger(), nullable=False),
    )


def downgrade():
    op.drop_table("usage_counters")
