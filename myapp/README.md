# Weather Forecast API

FastAPI service that uses a trained LSTM to generate 24-hour temperature forecasts
and exposes a separate LightGBM route to predict the next-hour weather condition
(`Sunny`, `Cloudy`, or `Barish`). Forecasts and their input context are stored in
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

- `GET /health` — both model and database startup status.
- `GET /forecast?latitude=28.6139&longitude=77.2090` — fetch weather, forecast
  the next 24 hours, and save the result. `cache_status` reports `HIT` for
  Redis, `DB_HIT` for a recent SQLite result, or `MISS` for a fresh forecast.
  Redis cache hits do not create new SQLite rows.
- `GET /predict?latitude=28.6139&longitude=77.2090` — use the shared Open-Meteo
  data pipeline to classify the next-hour condition and return confidence and
  probabilities for each class.
- `GET /forecasts?limit=20&offset=0` — browse saved forecasts, newest first.
- `GET /forecasts/{id}` — retrieve one saved forecast.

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