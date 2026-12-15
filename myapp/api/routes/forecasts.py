"""Forecast generation and persisted forecast-history endpoints."""

from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from aiosqlite import Connection

from database.connection import get_db
from database.models import (
    get_prediction,
    get_recent_prediction_for_location,
    list_predictions,
    save_prediction,
)
from services.cache_service import (
    FORECAST_CACHE_TTL_SECONDS,
    forecast_cache_key,
    get_cached_forecast,
    set_cached_forecast,
)
from services.model_service import predict_temperatures
from weather_api import FEATURE_COLS, generate_weather_with_metadata


router = APIRouter()
TEMPERATURE_FORECAST_OFFSET_C = -1.0


def _adjust_forecast_temperatures(
    forecast_items: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Apply the display calibration to predicted temperatures only."""
    return [
        {
            **item,
            "temperature": round(
                float(item["temperature"]) + TEMPERATURE_FORECAST_OFFSET_C,
                2,
            ),
        }
        for item in forecast_items
    ]


def _adjust_forecast_response(response: dict[str, Any]) -> dict[str, Any]:
    """Return a forecast response with calibrated predictions."""
    return {
        **response,
        "forecast": _adjust_forecast_temperatures(response["forecast"]),
    }


@router.get("/forecast")
async def forecast(
    request: Request,
    latitude: float = Query(default=28.6139, ge=-90, le=90),
    longitude: float = Query(default=77.2090, ge=-180, le=180),
    db: Connection = Depends(get_db),
) -> dict[str, Any]:
    """Fetch recent weather, predict the next day, and persist the result."""
    cache_key = forecast_cache_key(latitude, longitude)
    cached_response = await get_cached_forecast(
        getattr(request.app.state, "redis", None),
        cache_key,
    )
    if cached_response is not None:
        cached_response["cache_status"] = "HIT"
        cached_response["prediction_id"] = None
        cached_response["cache_source"] = "Redis"
        return _adjust_forecast_response(cached_response)

    database_response = await get_recent_prediction_for_location(
        db,
        latitude=latitude,
        longitude=longitude,
        max_age_seconds=FORECAST_CACHE_TTL_SECONDS,
    )
    if database_response is not None:
        response = {
            "id": database_response["id"],
            "prediction_id": database_response["id"],
            "cache_status": "DB_HIT",
            "cache_source": "SQLite",
            "message": "Recent prediction retrieved from SQLite",
            "model": "LSTM",
            "input_shape": [1, 24, len(FEATURE_COLS)],
            "output_shape": [24],
            "unit": "°C",
            "latitude": database_response["latitude"],
            "longitude": database_response["longitude"],
            "timezone": database_response["timezone"],
            "utc_offset_seconds": database_response["utc_offset_seconds"],
            "origin_time": database_response["origin_time"],
            "input_timestamps": database_response["input_timestamps"],
            "current_conditions": database_response["current_conditions"],
            "generated_input_temperatures": database_response["input_temperatures"],
            "forecast": database_response["forecast"],
        }
        await set_cached_forecast(
            getattr(request.app.state, "redis", None),
            cache_key,
            response,
        )
        return _adjust_forecast_response(response)

    try:
        sequence, input_temperatures, metadata = await generate_weather_with_metadata(
            latitude=latitude,
            longitude=longitude,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=502,
            detail="The upstream weather service could not provide weather data.",
        ) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Could not prepare upstream weather data: {exc}",
        ) from exc

    try:
        predictions = predict_temperatures(
            sequence,
            request.app.state.model_bundle,
        )
    except ValueError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    forecast_items = [
        {
            "hour": hour,
            "timestamp": metadata["forecast_timestamps"][hour - 1],
            "temperature": round(float(predictions[hour - 1]), 2),
        }
        for hour in range(1, 25)
    ]

    prediction_id = await save_prediction(
        db,
        latitude=metadata["latitude"],
        longitude=metadata["longitude"],
        forecast=forecast_items,
        timezone=metadata["timezone"],
        utc_offset_seconds=metadata["utc_offset_seconds"],
        origin_time=metadata["origin_time"],
        input_timestamps=metadata["input_timestamps"],
        input_temperatures=[
            round(float(temperature), 2) for temperature in input_temperatures
        ],
        current_conditions=metadata["current_conditions"],
    )

    response = {
        "id": prediction_id,
        "prediction_id": prediction_id,
        "cache_status": "MISS",
        "cache_source": "Open-Meteo + LSTM",
        "message": "Prediction generated and saved successfully",
        "model": "LSTM",
        "input_shape": [1, 24, len(sequence[0])],
        "output_shape": [24],
        "unit": "°C",
        "latitude": metadata["latitude"],
        "longitude": metadata["longitude"],
        "timezone": metadata["timezone"],
        "utc_offset_seconds": metadata["utc_offset_seconds"],
        "origin_time": metadata["origin_time"],
        "input_timestamps": metadata["input_timestamps"],
        "current_conditions": metadata["current_conditions"],
        "generated_input_temperatures": [
            round(float(temperature), 2) for temperature in input_temperatures
        ],
        "forecast": forecast_items,
    }
    await set_cached_forecast(
        getattr(request.app.state, "redis", None),
        cache_key,
        response,
    )
    return _adjust_forecast_response(response)


@router.get("/forecasts")
async def forecast_history(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Connection = Depends(get_db),
) -> dict[str, Any]:
    """List saved forecasts, newest first, with pagination."""
    items = await list_predictions(db, limit=limit, offset=offset)
    return {
        "items": [
            {
                **item,
                "forecast": _adjust_forecast_temperatures(item["forecast"]),
            }
            for item in items
        ],
        "limit": limit,
        "offset": offset,
    }


@router.get("/forecasts/{prediction_id}")
async def forecast_detail(
    prediction_id: int,
    db: Connection = Depends(get_db),
) -> dict[str, Any]:
    """Return one saved forecast by its database ID."""
    prediction = await get_prediction(db, prediction_id)
    if prediction is None:
        raise HTTPException(status_code=404, detail="Forecast not found.")
    return {
        **prediction,
        "forecast": _adjust_forecast_temperatures(prediction["forecast"]),
    }
