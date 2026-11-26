"""anonymous players"""

from alembic import op
import sqlalchemy as sa

revision = '5d2b8e41c0a7'
down_revision = '17f0f3ffb976'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column('users', 'email', existing_type=sa.String(length=320), nullable=True)
    op.add_column('users', sa.Column('ip_hash', sa.String(length=64), nullable=True))
    op.create_index(op.f('ix_users_ip_hash'), 'users', ['ip_hash'], unique=False)


def downgrade() -> None:
    # Anonymous players can't exist without an email; their plays and sessions go too.
    op.execute('DELETE FROM users WHERE email IS NULL')
    op.drop_index(op.f('ix_users_ip_hash'), table_name='users')
    op.drop_column('users', 'ip_hash')
    op.alter_column('users', 'email', existing_type=sa.String(length=320), nullable=False)
