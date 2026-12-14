"""Application entry point for the weather forecast API."""

from contextlib import asynccontextmanager
import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.routes.forecasts import router as forecasts_router
from api.routes.health import router as health_router
from api.routes.weather_condition import router as weather_condition_router
from database.connection import init_db
from services.cache_service import initialize_redis, close_redis
from services.model_service import load_model_bundle
from services.weather_condition_service import load_weather_condition_bundle


# Load project-local environment settings without overriding shell variables.
load_dotenv(Path(__file__).resolve().parent / ".env")

logger = logging.getLogger(__name__)
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Initialize persistent storage and load model artifacts at startup."""
    await init_db()
    app.state.database_ready = True
    app.state.model_bundle = load_model_bundle()
    app.state.weather_condition_bundle = load_weather_condition_bundle()
    app.state.redis = await initialize_redis(REDIS_URL)
    try:
        yield
    finally:
        await close_redis(app.state.redis)


app = FastAPI(
    title="Weather Forecast API",
    description="24-hour LSTM temperature forecasts and a next-hour LightGBM condition route",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_methods=["GET", "OPTIONS"],
    allow_headers=["*"],
)

app.include_router(health_router)
app.include_router(forecasts_router)
app.include_router(weather_condition_router)
