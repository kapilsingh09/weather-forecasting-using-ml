"""SQLite connection management and idempotent database initialization."""

import os
from pathlib import Path
from typing import AsyncIterator

import aiosqlite


DATABASE_DIR = Path(__file__).resolve().parent
DATABASE_PATH = Path(
    os.environ.get("WEATHER_DATABASE_PATH", DATABASE_DIR / "weather.db")
).expanduser().resolve()


async def init_db() -> None:
    """Create the forecast schema and migrate the original predictions table."""
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)

    async with aiosqlite.connect(DATABASE_PATH, timeout=30) as db:
        await db.execute("PRAGMA journal_mode = WAL")
        await db.execute("PRAGMA foreign_keys = ON")
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS predictions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                latitude REAL NOT NULL,
                longitude REAL NOT NULL,
                predicted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                forecast TEXT NOT NULL
            )
            """
        )

        # Add forecast context without discarding rows from the original schema.
        columns = {
            row[1]
            for row in await (
                await db.execute("PRAGMA table_info(predictions)")
            ).fetchall()
        }
        migrations = {
            "timezone": "TEXT",
            "utc_offset_seconds": "INTEGER",
            "origin_time": "TEXT",
            "input_timestamps": "TEXT",
            "input_temperatures": "TEXT",
            "current_conditions": "TEXT",
        }
        for column, sql_type in migrations.items():
            if column not in columns:
                await db.execute(
                    f"ALTER TABLE predictions ADD COLUMN {column} {sql_type}"
                )

        await db.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_predictions_predicted_at
            ON predictions (predicted_at DESC, id DESC)
            """
        )
        await db.commit()


async def get_db() -> AsyncIterator[aiosqlite.Connection]:
    """Yield a configured SQLite connection for one request."""
    async with aiosqlite.connect(DATABASE_PATH, timeout=30) as db:
        db.row_factory = aiosqlite.Row
        await db.execute("PRAGMA foreign_keys = ON")
        await db.execute("PRAGMA busy_timeout = 30000")
        yield db
