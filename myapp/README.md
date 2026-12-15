# Weather Forecast API

FastAPI service that uses a trained LSTM to generate 24-hour temperature forecasts
and exposes a separate LightGBM route to predict the next-hour weather condition
(`Sunny`, `Cloudy`, or `Rainy`). Forecasts and their input context are stored in
SQLite so they can be viewed later.
Redis optionally caches forecast responses for 30 minutes; SQLite remains the
persistent history store.

## Run locally

From this directory, activate the project virtual environment and start the API:

```powershell
.\.venv\Scripts\Activate.ps1
uvicorn main:app --reload
```

The LSTM model files are read from `lstm_weather_models/`, and the classifier is
loaded from `lbgm_weather_models/weather_condition_lgbm_v1.pkl`. SQLite uses
`database/weather.db` by default. Set `WEATHER_DATABASE_PATH` to use another
database file. Set `REDIS_URL` in `.env` to configure the optional cache.

Copy `.env.example` to `.env` and set:

```dotenv
REDIS_URL=redis://localhost:6379/0
```

If Redis is not running or becomes unavailable, forecasts still work using
Open-Meteo, the LSTM, and SQLite. A recent (30-minute) SQLite forecast for the
same coordinates is reused and reported as `DB_HIT`; otherwise a new forecast
is generated and reported as `MISS`.

### Start Redis on Windows

Use a locally installed Redis-compatible Windows service such as Memurai, and
start its service from an elevated PowerShell window:

```powershell
Start-Service Memurai
```

Alternatively, start Redis from WSL:

```powershell
wsl sudo service redis-server start
```

Confirm Redis is reachable before starting the API:

```powershell
redis-cli -h localhost -p 6379 ping
```

## API endpoints

The API base URL when running locally is `http://127.0.0.1:8000`. Interactive
API documentation is available at `http://127.0.0.1:8000/docs`.

### `GET /` — service status

Confirms the API is responding.

```json
{
  "message": "Weather Forecast API is running",
  "model": "LSTM + LightGBM"
}
```

### `GET /health` — model and dependency health

Reports whether the LSTM, LightGBM classifier, and database are ready, whether
Redis is available, and which device the LSTM uses.

```json
{
  "status": "healthy",
  "model_loaded": true,
  "weather_condition_model_loaded": true,
  "database_ready": true,
  "redis_available": true,
  "device": "cpu",
  "weather_condition_model": "LightGBM"
}
```

`device` can be `cpu`, `cuda`, or `unavailable`; `redis_available` is false when
Redis is not configured or cannot be reached.

### `GET /forecast?latitude=28.6139&longitude=77.2090` — 24-hour temperature forecast

Fetches weather from Open-Meteo, predicts the next 24 hourly temperatures with
the LSTM, saves the forecast to SQLite, and returns it. Both coordinates are
optional; they default to Delhi (`28.6139`, `77.2090`) and are range-validated.

The response includes the forecast ID, model and input/output details, location
and timezone metadata, current conditions, 24 input temperatures, and a
`forecast` array of 24 `{hour, timestamp, temperature}` objects.

```json
{
  "id": 42,
  "prediction_id": 42,
  "cache_status": "MISS",
  "cache_source": "Open-Meteo + LSTM",
  "model": "LSTM",
  "unit": "°C",
  "latitude": 28.6139,
  "longitude": 77.209,
  "timezone": "Asia/Kolkata",
  "origin_time": "2026-12-14T22:00:00+05:30",
  "current_conditions": {
    "temperature_2m": 21.0,
    "relative_humidity_2m": 58.0
  },
  "forecast": [
    {
      "hour": 1,
      "timestamp": "2026-12-14T23:00:00+05:30",
      "temperature": 22.4
    }
  ]
}
```

The actual `forecast` array contains 24 items. `cache_status` is `MISS` for a
new forecast, `HIT` when Redis serves a cached response, or `DB_HIT` when a
recent SQLite forecast is reused. Redis hits do not create another SQLite row.
The API subtracts `1°C` from each LSTM-predicted forecast temperature before
returning it. This adjustment applies to forecast responses and forecast history;
observed/current temperatures are unchanged.

### `GET /predict?latitude=28.6139&longitude=77.2090` — next-hour condition

Uses the same Open-Meteo data pipeline and the LightGBM classifier to predict
the next-hour condition. Latitude and longitude are required and range-validated.
The response label `Barish` from the model is presented as `Rainy`.

```json
{
  "latitude": 28.6139,
  "longitude": 77.209,
  "input_time_ist": "2026-12-14T22:00:00+05:30",
  "forecast_time_ist": "2026-12-14T23:00:00+05:30",
  "timezone": "Asia/Kolkata",
  "predicted_condition": "Rainy",
  "confidence_percent": 85.23,
  "probabilities": {
    "Rainy": 0.8523,
    "Cloudy": 0.1,
    "Sunny": 0.0477
  }
}
```

This route is separate from `/forecast`; it does not change the LSTM temperature
forecast response.

The frontend calls this endpoint once for each station and displays the
predicted condition, confidence, class probabilities, and forecast time in that
station's card. A classifier request error is shown separately from the
temperature forecast.

### `GET /forecasts?limit=20&offset=0` — forecast history

Returns saved forecasts, newest first. `limit` defaults to 20 (maximum 100);
`offset` defaults to 0.

```json
{
  "items": [
    {
      "id": 42,
      "latitude": 28.6139,
      "longitude": 77.209,
      "forecast": [],
      "timezone": "Asia/Kolkata",
      "current_conditions": {}
    }
  ],
  "limit": 20,
  "offset": 0
}
```

Each item includes the saved forecast and its available location, time, input,
and current-condition metadata.

### `GET /forecasts/{prediction_id}` — one saved forecast

Returns the saved record for that ID, including its forecast and available
metadata. If no record has that ID, the API returns `404`:

```json
{
  "detail": "Forecast not found."
}
```

Invalid coordinate ranges return `422`. Weather-provider failures return `502`.

On startup, the service creates the SQLite schema and adds any missing metadata
columns to the original `predictions` table without deleting existing rows.

## Project layout

- `api/routes/` — HTTP endpoints.
- `database/` — SQLite connection, schema initialization, and persistence queries.
- `models/` — LSTM architecture.
- `services/` — LSTM and LightGBM model artifact loading and inference.
- `weather_api.py` — weather-provider request and feature preparation.
- `main.py` — FastAPI application setup and lifecycle.
- `tests/` — pytest coverage.

## Run tests

```powershell
uv sync --group dev
.\.venv\Scripts\python.exe -m pytest tests -v
```