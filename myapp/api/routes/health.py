"""Health and service information endpoints."""

from fastapi import APIRouter, Request


router = APIRouter()


@router.get("/")
def home() -> dict[str, str]:
    """Return a short service description."""
    return {
        "message": "Weather Forecast API is running",
        "model": "LSTM + LightGBM",
    }


@router.get("/health")
def health_check(request: Request) -> dict[str, str | bool]:
    """Report startup status for the model, database, and optional Redis cache."""
    redis_available = getattr(request.app.state, "redis", None) is not None
    return {
        "status": "healthy",
        "model_loaded": getattr(request.app.state, "model_bundle", None) is not None,
        "weather_condition_model_loaded": (
            getattr(request.app.state, "weather_condition_bundle", None) is not None
        ),
        "database_ready": getattr(request.app.state, "database_ready", False),
        "redis_available": redis_available,
        "device": str(getattr(request.app.state, "model_bundle", None).device)
        if getattr(request.app.state, "model_bundle", None) is not None
        else "unavailable",
        "weather_condition_model": "LightGBM",
    }
