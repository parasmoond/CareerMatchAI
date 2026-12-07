"""Persist automatic preparation reservations and daily usage."""
from alembic import op
import sqlalchemy as sa

revision = "a3f12c874dee"
down_revision = "b16ae924e351"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("preparation_attempts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("job_id", sa.String(100), nullable=False),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("state", sa.String(20), nullable=False))
    op.create_index("ix_preparation_attempts_started_at", "preparation_attempts", ["started_at"])


def downgrade():
    op.drop_table("preparation_attempts")
