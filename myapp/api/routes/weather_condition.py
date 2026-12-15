"""Next-hour weather condition classification endpoint."""

from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, Query, Request

from services.weather_condition_service import predict_weather_condition
from weather_api import generate_weather_with_metadata


router = APIRouter()
DISPLAY_CONDITION_LABELS = {"Barish": "Rainy"}


@router.get("/predict")
async def predict_condition(
    request: Request,
    latitude: float = Query(..., ge=-90, le=90),
    longitude: float = Query(..., ge=-180, le=180),
) -> dict[str, Any]:
    """Fetch weather through the shared provider and predict the next-hour class."""
    try:
        _, _, metadata = await generate_weather_with_metadata(
            latitude=latitude,
            longitude=longitude,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Weather data fetch failed: {exc}",
        ) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    try:
        result = predict_weather_condition(
            metadata["weather_condition_features"],
            request.app.state.weather_condition_bundle,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return {
        "latitude": metadata["latitude"],
        "longitude": metadata["longitude"],
        "input_time_ist": metadata["origin_time"],
        "forecast_time_ist": metadata["forecast_timestamps"][0],
        "timezone": metadata["timezone"],
        "predicted_condition": DISPLAY_CONDITION_LABELS.get(
            result["predicted_condition"],
            result["predicted_condition"],
        ),
        "confidence_percent": result["confidence"],
        "probabilities": {
            DISPLAY_CONDITION_LABELS.get(label, label): probability
            for label, probability in result["probabilities"].items()
        },
    }
