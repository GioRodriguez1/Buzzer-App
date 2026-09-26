"""Drop user_game_access (T4, Section 5: approved access-model cleanup)

Course-based HOST access (user_course_access) is now a strict superset of what this
table did, once every Game has a real course_id (migration 005). See
docs/plans/t4-ui-restructuring.md, "Open decisions for Leo", item 2 — decided: clean
removal, no legacy carve-out.

Revision ID: 006
Revises: 005
Create Date: 2026-09-26
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "006"
down_revision: Union[str, None] = "005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_table("user_game_access")


def downgrade() -> None:
    op.create_table(
        "user_game_access",
        sa.Column(
            "user_id",
            sa.String(36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "game_id",
            sa.Integer,
            sa.ForeignKey("games.id", ondelete="CASCADE"),
            primary_key=True,
        ),
    )
