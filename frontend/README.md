# Weather Forecast Dashboard

React and Vite dashboard for comparing 24-hour LSTM temperature forecasts for
Delhi and Haldwani. Each station card also shows the backend LightGBM
classifier's next-hour weather prediction, confidence, and probability for each
condition.

## Run locally

Start the backend first by following [`myapp/README.md`](../myapp/README.md).
Then, from this directory, install dependencies and start the Vite server:

```powershell
npm install
npm run dev
```

Open `http://localhost:5173`. In development, Vite proxies `/api` requests to
`http://127.0.0.1:8000` and removes the `/api` prefix. The backend must be
running and have its LSTM and LightGBM model artifacts available.

## Backend configuration

By default, the development build uses the Vite proxy. To use a different API
base URL, set `VITE_API_BASE_URL` in a `.env` file in this directory:

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:8000
```

The frontend requests `/health` and `/forecast` for the temperature dashboard,
then calls `/predict` for each station's coordinates. The classifier card
displays the predicted condition, confidence percentage, class probabilities,
and forecast time. If a classifier request fails, its error appears in that
station's card while the temperature forecast remains available. Forecast
temperatures include the backend's `1°C` downward adjustment; observed
temperatures are unchanged.

For production builds, configure `VITE_API_BASE_URL` to point to the deployed
backend before building:

```powershell
npm run build
```

The generated site is written to `dist/`.
