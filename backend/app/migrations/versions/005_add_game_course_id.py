"""Add course_id to games (T4)

Backfill strategy (see docs/plans/t4-ui-restructuring.md, "Open decisions for Leo", item 1):
hybrid inference from GameSession.course_id history, placeholder fallback for anything
ambiguous. A game with at least one session and every session agreeing on course_id gets
that course; a game with zero sessions, or sessions spanning more than one course, is
assigned to a placeholder "Legacy / Unassigned" course instead. No UserCourseAccess rows
are granted on the placeholder course — it is visible to ADMIN only by default.

Revision ID: 005
Revises: 004
Create Date: 2026-09-26
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "005"
down_revision: Union[str, None] = "004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_PLACEHOLDER_COURSE_NAME = "Legacy / Unassigned"
_PLACEHOLDER_COURSE_SEMESTER = "N/A"


def upgrade() -> None:
    bind = op.get_bind()

    # Placeholder course for games whose course can't be inferred. Created unconditionally
    # (even if it ends up unused) so the backfill below always has a valid id to fall back on.
    result = bind.execute(
        sa.text(
            "INSERT INTO courses (name, semester, created_at) "
            "VALUES (:name, :semester, NOW())"
        ),
        {"name": _PLACEHOLDER_COURSE_NAME, "semester": _PLACEHOLDER_COURSE_SEMESTER},
    )
    placeholder_course_id = result.lastrowid

    op.add_column("games", sa.Column("course_id", sa.Integer(), nullable=True))

    # Clean case: every session of a game agrees on one course_id -> use it.
    bind.execute(
        sa.text(
            """
            UPDATE games g
            JOIN (
                SELECT game_id, MIN(course_id) AS course_id
                FROM game_sessions
                GROUP BY game_id
                HAVING COUNT(DISTINCT course_id) = 1
            ) s ON g.id = s.game_id
            SET g.course_id = s.course_id
            """
        )
    )

    # Ambiguous case: zero sessions, or sessions spanning multiple courses -> placeholder.
    bind.execute(
        sa.text("UPDATE games SET course_id = :placeholder WHERE course_id IS NULL"),
        {"placeholder": placeholder_course_id},
    )

    op.alter_column("games", "course_id", existing_type=sa.Integer(), nullable=False)
    op.create_foreign_key(
        "fk_games_course_id_courses",
        "games",
        "courses",
        ["course_id"],
        ["id"],
    )


def downgrade() -> None:
    # The placeholder course row is left in place (harmless, unreferenced once course_id is
    # dropped) rather than deleted here — nothing else depends on downgrade removing it.
    op.drop_constraint("fk_games_course_id_courses", "games", type_="foreignkey")
    op.drop_column("games", "course_id")
