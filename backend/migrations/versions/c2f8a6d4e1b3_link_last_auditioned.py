"""link last auditioned"""

from alembic import op
import sqlalchemy as sa

revision = 'c2f8a6d4e1b3'
down_revision = 'b5d1e7a3c920'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('links', sa.Column('last_auditioned_at', sa.DateTime(timezone=True)))


def downgrade() -> None:
    op.drop_column('links', 'last_auditioned_at')
