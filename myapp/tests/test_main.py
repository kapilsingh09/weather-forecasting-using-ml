"""Tests for forecast caching, SQLite persistence, and application lifecycle."""

import asyncio
import json
import sqlite3

import numpy as np
import pytest
from fastapi.testclient import TestClient
from redis.exceptions import ConnectionError as RedisConnectionError

import database.connection as database_connection
import main
from api.routes import forecasts as forecast_routes
from api.routes import weather_condition as weather_condition_routes
from models.weather_lstm import WeatherLSTM
from services import cache_service, model_service
from services import weather_condition_service
from weather_api import FEATURE_COLS, WEATHER_CONDITION_FEATURE_COLS


class FakeRedis:
    """Small in-memory Redis substitute that records expiry settings."""

    def __init__(self, *, fail_get=False, fail_set=False):
        self.values = {}
        self.expirations = {}
        self.fail_get = fail_get
        self.fail_set = fail_set
        self.closed = False
        self.pinged = False

    async def ping(self):
        self.pinged = True
        return True

    async def get(self, key):
        if self.fail_get:
            raise RedisConnectionError("unavailable")
        return self.values.get(key)

    async def set(self, key, value, *, ex):
        if self.fail_set:
            raise RedisConnectionError("unavailable")
        self.values[key] = value
        self.expirations[key] = ex
        return True

    async def aclose(self):
        self.closed = True


class OfflineRedis:
    """Redis client whose health check fails during application startup."""

    closed = False

    async def ping(self):
        raise RedisConnectionError("unavailable")

    async def aclose(self):
        self.closed = True


async def _fake_weather_bundle(latitude=28.6139, longitude=77.2090):
    """Return deterministic model input and realistic forecast metadata."""
    sequence = np.zeros((24, len(FEATURE_COLS)), dtype=np.float32)
    sequence[:, FEATURE_COLS.index("temperature_2m")] = 21.0
    timestamps = [f"2026-12-14T{hour:02d}:00:00+05:30" for hour in range(24)]
    metadata = {
        "latitude": latitude,
        "longitude": longitude,
        "timezone": "Asia/Kolkata",
        "utc_offset_seconds": 19800,
        "origin_time": timestamps[-1],
        "input_timestamps": timestamps,
        "forecast_timestamps": [
            f"2026-12-15T{hour:02d}:00:00+05:30" for hour in range(24)
        ],
        "current_conditions": {
            "observed_at": timestamps[-1],
            "temperature_2m": 21.0,
            "relative_humidity_2m": 58.0,
            "dew_point_2m": 12.4,
            "precipitation": 0.0,
            "pressure_msl": 1015.2,
            "cloud_cover": 22.0,
            "wind_speed_10m": 8.5,
        },
        "weather_condition_features": {
            column: 0.0 for column in WEATHER_CONDITION_FEATURE_COLS
        },
    }
    return sequence, [21.0] * 24, metadata


def _configure_app(monkeypatch, tmp_path, redis_client):
    """Isolate database, weather provider, model inference, and Redis per test."""
    db_path = tmp_path / "weather.db"
    monkeypatch.setattr(database_connection, "DATABASE_PATH", db_path)
    monkeypatch.setattr(
        forecast_routes,
        "generate_weather_with_metadata",
        _fake_weather_bundle,
    )
    monkeypatch.setattr(
        forecast_routes,
        "predict_temperatures",
        lambda sequence, bundle: np.full(24, 23.5, dtype=np.float32),
    )
    monkeypatch.setattr(
        weather_condition_routes,
        "generate_weather_with_metadata",
        _fake_weather_bundle,
    )
    monkeypatch.setattr(
        weather_condition_routes,
        "predict_weather_condition",
        lambda input_data, bundle: {
            "predicted_condition": "Barish",
            "confidence": 81.25,
            "probabilities": {
                "Barish": 0.8125,
                "Cloudy": 0.1375,
                "Sunny": 0.05,
            },
        },
    )

    initialized_urls = []

    async def initialize_fake_redis(redis_url):
        initialized_urls.append(redis_url)
        return redis_client

    monkeypatch.setattr(main, "initialize_redis", initialize_fake_redis)
    return db_path, initialized_urls


def test_model_artifacts_exist():
    """All files needed by startup model loading are present."""
    for artifact_path in (
        model_service.CONFIG_PATH,
        model_service.X_SCALER_PATH,
        model_service.Y_SCALER_PATH,
        model_service.MODEL_PATH,
    ):
        assert artifact_path.is_file(), f"Missing artifact: {artifact_path}"
    assert weather_condition_service.ARTIFACT_PATH.is_file()


def test_lstm_forward_shape():
    """The LSTM converts one 24-step batch into 24 temperature targets."""
    import torch

    model = WeatherLSTM()
    model_input = torch.zeros((1, 24, 18), dtype=torch.float32)

    with torch.inference_mode():
        output = model(model_input)

    assert tuple(output.shape) == (1, 24)


def test_redis_client_initialization_and_cleanup(monkeypatch):
    """The cache service creates one verified client and closes it cleanly."""
    redis_client = FakeRedis()

    def from_url(cls, url, **kwargs):
        assert url == "redis://cache-test/0"
        assert kwargs["decode_responses"] is True
        return redis_client

    monkeypatch.setattr(
        cache_service.Redis,
        "from_url",
        classmethod(from_url),
    )

    client = asyncio.run(cache_service.initialize_redis("redis://cache-test/0"))
    assert client is redis_client
    assert redis_client.pinged is True

    asyncio.run(cache_service.close_redis(client))
    assert redis_client.closed is True


def test_cache_miss_saves_once_then_hit_skips_weather_and_model(
    monkeypatch,
    tmp_path,
):
    """A miss calls weather/model and persists; a hit reuses cache only."""
    redis_client = FakeRedis()
    db_path, initialized_urls = _configure_app(monkeypatch, tmp_path, redis_client)
    weather_calls = []
    model_calls = []

    async def counted_weather(latitude=28.6139, longitude=77.2090):
        weather_calls.append((latitude, longitude))
        return await _fake_weather_bundle(latitude, longitude)

    def counted_prediction(sequence, bundle):
        model_calls.append(True)
        return np.full(24, 23.5, dtype=np.float32)

    monkeypatch.setattr(
        forecast_routes,
        "generate_weather_with_metadata",
        counted_weather,
    )
    monkeypatch.setattr(
        forecast_routes,
        "predict_temperatures",
        counted_prediction,
    )

    with TestClient(main.app) as client:
        miss = client.get(
            "/forecast?latitude=29.21831&longitude=79.51304",
            headers={"Origin": "http://localhost:5173"},
        )
        hit = client.get("/forecast?latitude=29.21831&longitude=79.51304")
        health = client.get("/health")
        history = client.get("/forecasts")
        detail = client.get(f"/forecasts/{miss.json()['id']}")

    assert initialized_urls == [main.REDIS_URL]
    assert redis_client.closed is True
    assert health.json()["model_loaded"] is True
    assert health.json()["weather_condition_model_loaded"] is True
    assert health.json()["database_ready"] is True
    assert miss.status_code == hit.status_code == 200
    assert miss.headers["access-control-allow-origin"] == "http://localhost:5173"

    miss_data = miss.json()
    hit_data = hit.json()
    assert miss_data["cache_status"] == "MISS"
    assert miss_data["prediction_id"] == miss_data["id"]
    assert miss_data["forecast"][0]["temperature"] == 22.5
    assert miss_data["model"] == "LSTM"
    assert "weather_classification" not in miss_data
    assert hit_data["cache_status"] == "HIT"
    assert hit_data["forecast"][0]["temperature"] == 22.5
    assert hit_data["prediction_id"] is None
    assert hit_data["id"] == miss_data["id"]
    assert "weather_classification" not in hit_data
    assert len(weather_calls) == len(model_calls) == 1
    assert history.json()["items"][0]["forecast"][0]["temperature"] == 22.5
    assert detail.json()["forecast"][0]["temperature"] == 22.5

    key = cache_service.forecast_cache_key(29.21831, 79.51304)
    assert redis_client.expirations[key] == 1800
    assert len(history.json()["items"]) == 1
    with sqlite3.connect(db_path) as db:
        assert db.execute("SELECT COUNT(*) FROM predictions").fetchone()[0] == 1


def test_cache_hit_returns_saved_response_without_weather_model_or_sqlite_write(
    monkeypatch,
    tmp_path,
):
    """A pre-populated cache response avoids recomputation and duplicate records."""
    redis_client = FakeRedis()
    key = cache_service.forecast_cache_key(28.6139, 77.2090)
    cached_response = {
        "id": 41,
        "prediction_id": 41,
        "cache_status": "MISS",
        "message": "Prediction generated and saved successfully",
        "forecast": [{"hour": 1, "temperature": 22.0}],
    }
    redis_client.values[key] = json.dumps(cached_response)
    db_path, _ = _configure_app(monkeypatch, tmp_path, redis_client)

    async def unexpected_weather(**kwargs):
        pytest.fail("Weather fetch should not run on a Redis hit.")

    def unexpected_prediction(*args):
        pytest.fail("Model inference should not run on a Redis hit.")

    async def unexpected_save(*args, **kwargs):
        pytest.fail("SQLite save should not run on a Redis hit.")

    monkeypatch.setattr(
        forecast_routes,
        "generate_weather_with_metadata",
        unexpected_weather,
    )
    monkeypatch.setattr(
        forecast_routes,
        "predict_temperatures",
        unexpected_prediction,
    )
    monkeypatch.setattr(forecast_routes, "save_prediction", unexpected_save)

    with TestClient(main.app) as client:
        response = client.get("/forecast")

    assert response.status_code == 200
    assert response.json()["cache_status"] == "HIT"
    assert response.json()["prediction_id"] is None
    with sqlite3.connect(db_path) as db:
        assert db.execute("SELECT COUNT(*) FROM predictions").fetchone()[0] == 0


def test_redis_read_and_write_errors_fall_back_to_sqlite(
    monkeypatch,
    tmp_path,
):
    """Redis outages during requests do not block forecast generation."""
    redis_client = FakeRedis(fail_get=True, fail_set=True)
    db_path, _ = _configure_app(monkeypatch, tmp_path, redis_client)

    with TestClient(main.app) as client:
        response = client.get("/forecast")

    assert response.status_code == 200
    assert response.json()["cache_status"] == "MISS"
    assert response.json()["prediction_id"] is not None
    with sqlite3.connect(db_path) as db:
        assert db.execute("SELECT COUNT(*) FROM predictions").fetchone()[0] == 1


def test_sqlite_recent_forecast_is_reported_as_database_hit(
    monkeypatch,
    tmp_path,
):
    """Without a usable Redis cache, a recent saved forecast is reused."""
    redis_client = FakeRedis(fail_get=True, fail_set=True)
    db_path, _ = _configure_app(monkeypatch, tmp_path, redis_client)
    weather_calls = []
    model_calls = []

    async def counted_weather(latitude=28.6139, longitude=77.2090):
        weather_calls.append(True)
        return await _fake_weather_bundle(latitude, longitude)

    def counted_prediction(sequence, bundle):
        model_calls.append(True)
        return np.full(24, 23.5, dtype=np.float32)

    monkeypatch.setattr(
        forecast_routes,
        "generate_weather_with_metadata",
        counted_weather,
    )
    monkeypatch.setattr(
        forecast_routes,
        "predict_temperatures",
        counted_prediction,
    )

    with TestClient(main.app) as client:
        first = client.get("/forecast")
        second = client.get("/forecast")
        health = client.get("/health")

    assert first.status_code == second.status_code == 200
    assert first.json()["cache_status"] == "MISS"
    assert second.json()["cache_status"] == "DB_HIT"
    assert first.json()["forecast"][0]["temperature"] == 22.5
    assert second.json()["forecast"][0]["temperature"] == 22.5
    assert second.json()["cache_source"] == "SQLite"
    assert second.json()["model"] == "LSTM"
    assert second.json()["prediction_id"] == first.json()["prediction_id"]
    assert len(weather_calls) == len(model_calls) == 1
    assert health.json()["redis_available"] is True
    with sqlite3.connect(db_path) as db:
        assert db.execute("SELECT COUNT(*) FROM predictions").fetchone()[0] == 1


def test_unavailable_redis_during_startup_disables_cache_but_serves_forecast(
    monkeypatch,
    tmp_path,
):
    """A failed startup Redis health check leaves API and SQLite operational."""
    db_path, _ = _configure_app(monkeypatch, tmp_path, redis_client=None)
    unavailable_client = OfflineRedis()

    def from_url(cls, url, **kwargs):
        return unavailable_client

    monkeypatch.setattr(
        cache_service.Redis,
        "from_url",
        classmethod(from_url),
    )
    monkeypatch.setattr(main, "initialize_redis", cache_service.initialize_redis)

    with TestClient(main.app) as client:
        health = client.get("/health")
        response = client.get("/forecast")

    assert unavailable_client.closed is True
    assert health.json()["model_loaded"] is True
    assert health.json()["redis_available"] is False
    assert response.status_code == 200
    assert response.json()["cache_status"] == "MISS"
    with sqlite3.connect(db_path) as db:
        assert db.execute("SELECT COUNT(*) FROM predictions").fetchone()[0] == 1


def test_cache_key_rounds_coordinates_consistently():
    """Nearby coordinates map to the same four-decimal cache key."""
    first = cache_service.forecast_cache_key(28.61391, 77.20901)
    second = cache_service.forecast_cache_key(28.61394, 77.20904)
    assert first == second


@pytest.mark.parametrize(
    ("latitude", "longitude"),
    [("91", "0"), ("0", "181")],
)
def test_forecast_rejects_out_of_range_coordinates(
    monkeypatch,
    tmp_path,
    latitude,
    longitude,
):
    """Invalid geographic coordinates are rejected before contacting weather API."""
    _configure_app(monkeypatch, tmp_path, FakeRedis())
    with TestClient(main.app) as client:
        response = client.get(
            f"/forecast?latitude={latitude}&longitude={longitude}"
        )
    assert response.status_code == 422


def test_predict_route_returns_next_hour_classifier_result(
    monkeypatch,
    tmp_path,
):
    """The dedicated route reuses weather inputs and returns classifier confidence."""
    _configure_app(monkeypatch, tmp_path, FakeRedis())

    with TestClient(main.app) as client:
        response = client.get("/predict?latitude=28.6139&longitude=77.2090")

    assert response.status_code == 200
    assert response.json() == {
        "latitude": 28.6139,
        "longitude": 77.209,
        "input_time_ist": "2026-12-14T23:00:00+05:30",
        "forecast_time_ist": "2026-12-15T00:00:00+05:30",
        "timezone": "Asia/Kolkata",
        "predicted_condition": "Rainy",
        "confidence_percent": 81.25,
        "probabilities": {
            "Rainy": 0.8125,
            "Cloudy": 0.1375,
            "Sunny": 0.05,
        },
    }


@pytest.mark.parametrize(
    ("latitude", "longitude"),
    [("91", "0"), ("0", "181")],
)
def test_predict_route_rejects_out_of_range_coordinates(
    monkeypatch,
    tmp_path,
    latitude,
    longitude,
):
    _configure_app(monkeypatch, tmp_path, FakeRedis())

    with TestClient(main.app) as client:
        response = client.get(f"/predict?latitude={latitude}&longitude={longitude}")

    assert response.status_code == 422
