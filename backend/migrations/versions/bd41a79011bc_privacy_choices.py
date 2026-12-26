"""Keep signup acknowledgement and optional Gemini choice separate."""
from alembic import op
import sqlalchemy as sa

revision = "bd41a79011bc"
down_revision = "c46d8173b2a9"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("signup_notice", sa.String(32)))
    op.add_column("users", sa.Column("ai_allowed", sa.Boolean()))
    op.add_column("users", sa.Column("ai_notice", sa.String(32)))
    op.add_column("users", sa.Column("ai_changed_at", sa.DateTime(timezone=True)))


def downgrade():
    for field in ("ai_changed_at", "ai_notice", "ai_allowed", "signup_notice"):
        op.drop_column("users", field)
