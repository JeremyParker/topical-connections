"""just in time scheduling"""

from alembic import op

revision = '3e8c4a91d2b7'
down_revision = 'aa0dd7e71c85'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Games are no longer dated ahead, so ones that were go back in the queue.
    op.execute(
        "UPDATE published_games SET serve_date = NULL "
        "WHERE serve_date > (now() AT TIME ZONE 'utc')::date"
    )


def downgrade() -> None:
    pass  # they stay in the queue
