"""Tests for real weather sequence generation."""

import asyncio
import math

import numpy as np
import pandas as pd

from weather_api import (
    FEATURE_COLS,
    WEATHER_CONDITION_FEATURE_COLS,
    generate_random_weather,
    generate_weather_with_metadata,
)


class FakeResponse:
    def raise_for_status(self):
        return None

    def json(self):
        now = pd.Timestamp.now(tz="UTC").floor("h")
        timestamps = [int((now - pd.Timedelta(hours=offset)).timestamp()) for offset in range(72, -1, -1)]
        temperature = [20 + (index % 12) * 0.25 for index in range(len(timestamps))]
        return {
            "timezone": "Asia/Kolkata",
            "hourly": {
                "time": timestamps,
                "temperature_2m": temperature,
                "relative_humidity_2m": [60 + index % 10 for index in range(len(timestamps))],
                "dew_point_2m": [value - 4 for value in temperature],
                "precipitation": [0.1] * len(timestamps),
                "rain": [0.0] * len(timestamps),
                "pressure_msl": [1012.0] * len(timestamps),
                "cloud_cover": [30] * len(timestamps),
                "wind_speed_10m": [10.0] * len(timestamps),
                "wind_direction_10m": [180.0] * len(timestamps),
                "wind_gusts_10m": [14.0] * len(timestamps),
                "shortwave_radiation": [0.0] * len(timestamps),
                "sunshine_duration": [0.0] * len(timestamps),
                "weather_code": [3] * len(timestamps),
            },
        }


class FakeAsyncClient:
    def __init__(self, *args, **kwargs):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return None

    async def get(self, *args, **kwargs):
        return FakeResponse()


def test_generate_random_weather_returns_model_ready_data(monkeypatch):
    """The generated sequence has the exact shape and features the LSTM expects."""
    import weather_api

    monkeypatch.setattr(weather_api.httpx, "AsyncClient", FakeAsyncClient)

    sequence, temperatures = asyncio.run(generate_random_weather())

    assert sequence.shape == (24, len(FEATURE_COLS))
    assert sequence.dtype == np.float32
    assert np.isfinite(sequence).all()
    assert len(temperatures) == 24
    assert all(math.isfinite(temperature) for temperature in temperatures)


def test_generate_random_weather_accepts_location_coordinates(monkeypatch):
    """Custom latitude and longitude are written into every sequence row."""
    import weather_api

    monkeypatch.setattr(weather_api.httpx, "AsyncClient", FakeAsyncClient)

    sequence, _ = asyncio.run(
        generate_random_weather(
            latitude=12.9716,
            longitude=77.5946,
        )
    )

    latitude_index = FEATURE_COLS.index("latitude")
    longitude_index = FEATURE_COLS.index("longitude")

    assert np.all(sequence[:, latitude_index] == np.float32(12.9716))
    assert np.all(sequence[:, longitude_index] == np.float32(77.5946))


def test_generate_weather_with_metadata_includes_timestamps_and_conditions(monkeypatch):
    """Metadata bundle returns timezone, 24 input timestamps, 24 forecast timestamps, and conditions."""
    import weather_api

    monkeypatch.setattr(weather_api.httpx, "AsyncClient", FakeAsyncClient)

    sequence, temperatures, metadata = asyncio.run(
        generate_weather_with_metadata(latitude=29.2183, longitude=79.5130)
    )

    assert sequence.shape == (24, len(FEATURE_COLS))
    assert len(temperatures) == 24
    assert metadata["timezone"] == "Asia/Kolkata"
    assert len(metadata["input_timestamps"]) == 24
    assert len(metadata["forecast_timestamps"]) == 24
    assert metadata["origin_time"] == metadata["input_timestamps"][-1]
    assert metadata["current_conditions"]["observed_at"] == metadata["origin_time"]
    assert "relative_humidity_2m" in metadata["current_conditions"]
    assert "pressure_msl" in metadata["current_conditions"]
    assert "wind_speed_10m" in metadata["current_conditions"]
    condition_features = metadata["weather_condition_features"]
    assert list(condition_features) == WEATHER_CONDITION_FEATURE_COLS
    assert condition_features["temperature_2m_lag1"] == 22.5
    assert math.isclose(condition_features["rain_last_24h"], 2.4)
    assert math.isclose(condition_features["wind_sin"], 0.0, abs_tol=1e-12)
    assert math.isclose(condition_features["wind_cos"], -1.0, abs_tol=1e-12)
