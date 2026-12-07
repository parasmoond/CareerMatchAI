"""Candidate-confirmed eligibility facts."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "b16ae924e351"
down_revision = "c070ab193422"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("candidate_profiles", sa.Column("matching_preferences", JSONB, nullable=False, server_default="{}"))


def downgrade():
    op.drop_column("candidate_profiles", "matching_preferences")
