"""Add optional evidence criteria for résumé ranking."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "e8127d54a930"
down_revision = "acb3ac14f890"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("jobs", sa.Column("evidence_criteria", JSONB, nullable=False, server_default="{}"))


def downgrade():
    op.drop_column("jobs", "evidence_criteria")
