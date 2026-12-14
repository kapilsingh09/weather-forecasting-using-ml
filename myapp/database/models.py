"""Persistence operations for forecast history."""

import json
from typing import Any

import aiosqlite


def _decode_prediction(row: aiosqlite.Row) -> dict[str, Any]:
    """Convert a database row into the public history response shape."""
    prediction = dict(row)
    prediction["forecast"] = json.loads(prediction["forecast"])
    for field in ("input_timestamps", "input_temperatures", "current_conditions"):
        value = prediction[field]
        prediction[field] = json.loads(value) if value is not None else None
    return prediction


async def save_prediction(
    db: aiosqlite.Connection,
    *,
    latitude: float,
    longitude: float,
    forecast: list[dict[str, Any]],
    timezone: str,
    utc_offset_seconds: int,
    origin_time: str,
    input_timestamps: list[str],
    input_temperatures: list[float],
    current_conditions: dict[str, Any] | None,
) -> int:
    """Persist one complete forecast and return its database ID."""
    values = (
        latitude,
        longitude,
        json.dumps(forecast, allow_nan=False),
        timezone,
        utc_offset_seconds,
        origin_time,
        json.dumps(input_timestamps, allow_nan=False),
        json.dumps(input_temperatures, allow_nan=False),
        (
            json.dumps(current_conditions, allow_nan=False)
            if current_conditions is not None
            else None
        ),
    )

    async with db.execute(
        """
        INSERT INTO predictions (
            latitude,
            longitude,
            forecast,
            timezone,
            utc_offset_seconds,
            origin_time,
            input_timestamps,
            input_temperatures,
            current_conditions
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        values,
    ) as cursor:
        prediction_id = cursor.lastrowid

    await db.commit()
    if prediction_id is None:
        raise RuntimeError("SQLite did not return an ID for the saved forecast.")
    return prediction_id


async def list_predictions(
    db: aiosqlite.Connection,
    *,
    limit: int,
    offset: int,
) -> list[dict[str, Any]]:
    """Return the newest saved forecasts first."""
    async with db.execute(
        """
        SELECT *
        FROM predictions
        ORDER BY predicted_at DESC, id DESC
        LIMIT ? OFFSET ?
        """,
        (limit, offset),
    ) as cursor:
        rows = await cursor.fetchall()
    return [_decode_prediction(row) for row in rows]


async def get_prediction(
    db: aiosqlite.Connection,
    prediction_id: int,
) -> dict[str, Any] | None:
    """Return a saved forecast by ID, or None if it does not exist."""
    async with db.execute(
        "SELECT * FROM predictions WHERE id = ?",
        (prediction_id,),
    ) as cursor:
        row = await cursor.fetchone()
    return _decode_prediction(row) if row is not None else None


async def get_recent_prediction_for_location(
    db: aiosqlite.Connection,
    *,
    latitude: float,
    longitude: float,
    max_age_seconds: int = 1800,
) -> dict[str, Any] | None:
    """Find a recent complete forecast for the same rounded coordinates."""
    if max_age_seconds <= 0:
        raise ValueError("max_age_seconds must be greater than zero.")

    rounded_latitude = round(latitude, 4)
    rounded_longitude = round(longitude, 4)
    coordinate_tolerance = 0.00005

    async with db.execute(
        """
        SELECT *
        FROM predictions
        WHERE latitude >= ? AND latitude < ?
          AND longitude >= ? AND longitude < ?
          AND predicted_at >= datetime('now', ?)
          AND timezone IS NOT NULL
          AND origin_time IS NOT NULL
          AND input_timestamps IS NOT NULL
          AND input_temperatures IS NOT NULL
        ORDER BY predicted_at DESC, id DESC
        LIMIT 1
        """,
        (
            rounded_latitude - coordinate_tolerance,
            rounded_latitude + coordinate_tolerance,
            rounded_longitude - coordinate_tolerance,
            rounded_longitude + coordinate_tolerance,
            f"-{max_age_seconds} seconds",
        ),
    ) as cursor:
        row = await cursor.fetchone()
    return _decode_prediction(row) if row is not None else None
