"""lowercase names"""

from alembic import op

revision = '9c1f5a7d2e60'
down_revision = '47fb1c09d47f'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Can't cause duplicates, as names were already unique ignoring case.
    op.execute("UPDATE words SET text = lower(text) WHERE text <> lower(text)")
    op.execute("UPDATE categories SET name = lower(name) WHERE name <> lower(name)")


def downgrade() -> None:
    pass  # the original capitals aren't kept
