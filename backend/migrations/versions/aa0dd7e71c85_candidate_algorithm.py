"""candidate algorithm"""

from alembic import op
import sqlalchemy as sa


revision = 'aa0dd7e71c85'
down_revision = '68823cecff7d'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Every existing candidate was made by the only algorithm there was
    op.add_column(
        'candidates',
        sa.Column('algorithm', sa.String(length=40), nullable=False, server_default='sampling-v1'),
    )
    op.alter_column('candidates', 'algorithm', server_default=None)
    op.create_index(op.f('ix_candidates_algorithm'), 'candidates', ['algorithm'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_candidates_algorithm'), table_name='candidates')
    op.drop_column('candidates', 'algorithm')
