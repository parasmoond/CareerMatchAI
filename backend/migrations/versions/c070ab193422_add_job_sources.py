"""Track employer feed listings and their application URLs."""
from alembic import op
import sqlalchemy as sa

revision = "c070ab193422"
down_revision = "e8127d54a930"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("jobs", sa.Column("source", sa.String(120)))
    op.add_column("jobs", sa.Column("apply_url", sa.Text()))
    op.add_column("jobs", sa.Column("last_seen", sa.DateTime(timezone=True)))
    op.add_column("jobs", sa.Column("active", sa.Boolean(), nullable=False, server_default="true"))


def downgrade():
    for column in ("active", "last_seen", "apply_url", "source"):
        op.drop_column("jobs", column)
