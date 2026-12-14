import httpx
import numpy as np
import pandas as pd

API_URL = "https://api.open-meteo.com/v1/forecast"

FEATURE_COLS = [
    "temperature_2m",
    "relative_humidity_2m",
    "dew_point_2m",
    "precipitation",
    "pressure_msl",
    "cloud_cover",
    "wind_speed_10m",
    "temp_lag_1",
    "temp_lag_6",
    "temp_lag_24",
    "temp_roll_mean_6",
    "temp_roll_mean_24",
    "local_hour_sin",
    "local_hour_cos",
    "local_day_sin",
    "local_day_cos",
    "latitude",
    "longitude"
]

WEATHER_CONDITION_FEATURE_COLS = [
    "temperature_2m",
    "relative_humidity_2m",
    "dew_point_2m",
    "precipitation",
    "rain",
    "pressure_msl",
    "cloud_cover",
    "wind_speed_10m",
    "wind_direction_10m",
    "wind_gusts_10m",
    "shortwave_radiation",
    "sunshine_duration",
    "latitude",
    "longitude",
    "temperature_2m_lag1",
    "temperature_2m_lag2",
    "temperature_2m_lag3",
    "temperature_2m_lag6",
    "temperature_2m_lag24",
    "relative_humidity_2m_lag1",
    "relative_humidity_2m_lag2",
    "relative_humidity_2m_lag3",
    "relative_humidity_2m_lag6",
    "relative_humidity_2m_lag24",
    "pressure_msl_lag1",
    "pressure_msl_lag2",
    "pressure_msl_lag3",
    "pressure_msl_lag6",
    "pressure_msl_lag24",
    "cloud_cover_lag1",
    "cloud_cover_lag2",
    "cloud_cover_lag3",
    "cloud_cover_lag6",
    "cloud_cover_lag24",
    "precipitation_lag1",
    "precipitation_lag2",
    "precipitation_lag3",
    "precipitation_lag6",
    "precipitation_lag24",
    "pressure_change_3h",
    "rain_last_24h",
    "hour_sin",
    "hour_cos",
    "month_sin",
    "month_cos",
    "wind_sin",
    "wind_cos",
]

WEATHER_CONDITION_LAG_SOURCES = (
    "temperature_2m",
    "relative_humidity_2m",
    "pressure_msl",
    "cloud_cover",
    "precipitation",
)
WEATHER_CONDITION_LAG_HOURS = (1, 2, 3, 6, 24)


async def _build_weather_frame(latitude=28.6139, longitude=77.2090):
    params = {
        "latitude": latitude,
        "longitude": longitude,
        "hourly": [
            "temperature_2m",
            "relative_humidity_2m",
            "dew_point_2m",
            "precipitation",
            "rain",
            "pressure_msl",
            "cloud_cover",
            "wind_speed_10m",
            "wind_direction_10m",
            "wind_gusts_10m",
            "shortwave_radiation",
            "sunshine_duration",
            "weather_code",
        ],
        "past_days": 3,
        "forecast_days": 1,
        "timezone": "auto", 
        "timeformat": "unixtime",
        "temperature_unit": "celsius",
        "wind_speed_unit": "kmh",
        "precipitation_unit": "mm"
    }

    # Fetch weather data
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.get(API_URL, params=params)
        response.raise_for_status()
        data = response.json()

    if "hourly" not in data:
        raise ValueError("Hourly weather data not available.")

    timezone = data["timezone"]
    utc_offset_seconds = int(data.get("utc_offset_seconds", 0))
    df = pd.DataFrame(data["hourly"])

    # Convert timestamps
    df["datetime_utc"] = pd.to_datetime(
        df["time"], unit="s", utc=True
    )

    df["datetime"] = df["datetime_utc"].dt.tz_convert(timezone)

    df = df.sort_values("datetime_utc").reset_index(drop=True)

    # Keep only completed hourly observations
    latest_hour = (
        pd.Timestamp.now(tz="UTC").floor("h")
        - pd.Timedelta(hours=1)
    )

    df = df[df["datetime_utc"] <= latest_hour].copy()

    # Temperature lag features
    df["temp_lag_1"] = df["temperature_2m"].shift(1)
    df["temp_lag_6"] = df["temperature_2m"].shift(6)
    df["temp_lag_24"] = df["temperature_2m"].shift(24)

    # Rolling features: previous observations only
    df["temp_roll_mean_6"] = (
        df["temperature_2m"].shift(1).rolling(6).mean()
    )

    df["temp_roll_mean_24"] = (
        df["temperature_2m"].shift(1).rolling(24).mean()
    )

    # Local time features
    local_hour = df["datetime"].dt.hour
    local_day = df["datetime"].dt.day_of_year

    df["local_hour_sin"] = np.sin(
        2 * np.pi * local_hour / 24
    )

    df["local_hour_cos"] = np.cos(
        2 * np.pi * local_hour / 24
    )

    df["local_day_sin"] = np.sin(
        2 * np.pi * local_day / 365.25
    )

    df["local_day_cos"] = np.cos(
        2 * np.pi * local_day / 365.25
    )

    # Location features
    df["latitude"] = latitude
    df["longitude"] = longitude

    for source in WEATHER_CONDITION_LAG_SOURCES:
        for lag in WEATHER_CONDITION_LAG_HOURS:
            df[f"{source}_lag{lag}"] = df[source].shift(lag)

    df["pressure_change_3h"] = (
        df["pressure_msl"] - df["pressure_msl_lag3"]
    )
    df["rain_last_24h"] = df["precipitation"].rolling(24).sum()
    df["hour_sin"] = np.sin(2 * np.pi * df["datetime"].dt.hour / 24)
    df["hour_cos"] = np.cos(2 * np.pi * df["datetime"].dt.hour / 24)
    df["month_sin"] = np.sin(2 * np.pi * df["datetime"].dt.month / 12)
    df["month_cos"] = np.cos(2 * np.pi * df["datetime"].dt.month / 12)
    wind_direction_radians = np.deg2rad(df["wind_direction_10m"])
    df["wind_sin"] = np.sin(wind_direction_radians)
    df["wind_cos"] = np.cos(wind_direction_radians)

    # Keep only rows complete for both model input schemas.
    df = df.dropna(
        subset=FEATURE_COLS + WEATHER_CONDITION_FEATURE_COLS
    ).copy()

    # The classifier's 24-hour lag requires one additional observation.
    condition_history = df.tail(25)
    if len(condition_history) != 25:
        raise ValueError("Could not create enough hourly history for model input.")

    time_diffs = condition_history["datetime_utc"].diff().dropna()
    if not (time_diffs == pd.Timedelta(hours=1)).all():
        raise ValueError("Weather data contains missing hourly timestamps.")

    latest = condition_history.tail(24)

    return latest, timezone, utc_offset_seconds


async def generate_random_weather(latitude=28.6139, longitude=77.2090):
    """Fetch recent hourly weather and return the 24x18 LSTM sequence and temperatures."""
    latest, _, _ = await _build_weather_frame(latitude=latitude, longitude=longitude)

    sequence = latest[FEATURE_COLS].to_numpy(
        dtype=np.float32
    )

    input_temperatures = (
        latest["temperature_2m"].tolist()
    )

    return sequence, input_temperatures


async def generate_weather_with_metadata(latitude=28.6139, longitude=77.2090):
    """Return the model-ready sequence alongside observation timestamps and conditions."""
    latest, timezone, utc_offset_seconds = await _build_weather_frame(
        latitude=latitude,
        longitude=longitude,
    )

    sequence = latest[FEATURE_COLS].to_numpy(dtype=np.float32)
    input_temperatures = latest["temperature_2m"].tolist()

    latest_row = latest.iloc[-1]
    origin_dt = latest_row["datetime"]
    weather_condition_features = {
        column: float(latest_row[column])
        for column in WEATHER_CONDITION_FEATURE_COLS
    }

    metadata = {
        "latitude": float(latitude),
        "longitude": float(longitude),
        "timezone": str(timezone),
        "utc_offset_seconds": utc_offset_seconds,
        "origin_time": origin_dt.isoformat(),
        "input_timestamps": [dt.isoformat() for dt in latest["datetime"]],
        "forecast_timestamps": [
            (origin_dt + pd.Timedelta(hours=h)).isoformat() for h in range(1, 25)
        ],
        "current_conditions": {
            "observed_at": origin_dt.isoformat(),
            "temperature_2m": round(float(latest_row["temperature_2m"]), 2),
            "relative_humidity_2m": round(float(latest_row["relative_humidity_2m"]), 1),
            "dew_point_2m": round(float(latest_row["dew_point_2m"]), 2),
            "precipitation": round(float(latest_row["precipitation"]), 2),
            "pressure_msl": round(float(latest_row["pressure_msl"]), 1),
            "cloud_cover": round(float(latest_row["cloud_cover"]), 1),
            "wind_speed_10m": round(float(latest_row["wind_speed_10m"]), 1),
        },
        "weather_condition_features": weather_condition_features,
    }

    return sequence, input_temperatures, metadata
