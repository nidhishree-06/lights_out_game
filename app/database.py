"""SQLite persistence layer for the LightsOut leaderboard."""

from __future__ import annotations

from contextlib import contextmanager
from datetime import datetime, timezone
import os
from pathlib import Path
import sqlite3
from typing import Iterator

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "lightsout.db"


def get_db_path() -> Path:
    """Resolve the SQLite database path, respecting LIGHTSOUT_DB_PATH for tests."""
    override = os.environ.get("LIGHTSOUT_DB_PATH")
    return Path(override) if override else DEFAULT_DB_PATH


@contextmanager
def get_connection() -> Iterator[sqlite3.Connection]:
    """Yield a SQLite connection with Row factory and ensure clean close."""
    db_path = get_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path), timeout=10.0)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    """Create the leaderboard table and index if they do not exist."""
    with get_connection() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS leaderboard (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                mode TEXT NOT NULL,
                level INTEGER NOT NULL DEFAULT 1,
                moves INTEGER NOT NULL,
                time_ms INTEGER NOT NULL,
                stars INTEGER NOT NULL DEFAULT 3,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_leaderboard_mode_rank
            ON leaderboard (mode, stars DESC, moves ASC, time_ms ASC)
            """
        )


def add_leaderboard_entry(
    name: str,
    mode: str,
    level: int,
    moves: int,
    time_ms: int,
    stars: int,
) -> dict:
    """Insert a leaderboard entry and return the stored record."""
    created_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with get_connection() as conn:
        cursor = conn.execute(
            """
            INSERT INTO leaderboard (name, mode, level, moves, time_ms, stars, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (name, mode, level, moves, time_ms, stars, created_at),
        )
        row_id = cursor.lastrowid
        row = conn.execute(
            "SELECT id, name, mode, level, moves, time_ms, stars, created_at FROM leaderboard WHERE id = ?",
            (row_id,),
        ).fetchone()
    return dict(row)


def list_leaderboard_entries(mode: str | None = None, limit: int = 50) -> list[dict]:
    """Fetch ranked leaderboard entries, optionally filtered by mode."""
    safe_limit = max(1, min(100, limit))
    with get_connection() as conn:
        if mode and mode != "all":
            rows = conn.execute(
                """
                SELECT id, name, mode, level, moves, time_ms, stars, created_at
                FROM leaderboard
                WHERE mode = ?
                ORDER BY stars DESC, moves ASC, time_ms ASC, id ASC
                LIMIT ?
                """,
                (mode, safe_limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id, name, mode, level, moves, time_ms, stars, created_at
                FROM leaderboard
                ORDER BY stars DESC, moves ASC, time_ms ASC, id ASC
                LIMIT ?
                """,
                (safe_limit,),
            ).fetchall()
    return [dict(r) for r in rows]
