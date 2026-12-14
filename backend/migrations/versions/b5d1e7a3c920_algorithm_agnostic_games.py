"""algorithm agnostic games"""

from alembic import op
import sqlalchemy as sa

revision = 'b5d1e7a3c920'
down_revision = '3e8c4a91d2b7'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Saved games hold only the game, whatever algorithm made it.
    for table, column in (('candidates', 'game'), ('published_games', 'snapshot')):
        op.execute(
            f"UPDATE {table} SET {column} = {column} - 'scores' - 'decoys' - 'red_herrings' "
            f"WHERE {column} ?| array['scores', 'decoys', 'red_herrings']"
        )
    # Scores from different algorithms can't be compared
    op.drop_column('candidates', 'score')


def downgrade() -> None:
    # What was removed can't be worked out again
    op.add_column(
        'candidates', sa.Column('score', sa.Double(), nullable=False, server_default='0')
    )
    op.alter_column('candidates', 'score', server_default=None)
