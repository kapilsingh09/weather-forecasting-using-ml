export const STATIONS = [
  {
    id: 'delhi',
    name: 'Delhi',
    region: 'NCT Delhi · Indo-Gangetic Plain',
    shortRegion: 'Delhi',
    latitude: 28.6139,
    longitude: 77.209,
    elevationMeters: 216,
    accent: 'var(--accent-delhi)',
  },
  {
    id: 'haldwani',
    name: 'Haldwani',
    region: 'Uttarakhand · Kumaon Foothills',
    shortRegion: 'Uttarakhand',
    latitude: 29.2183,
    longitude: 79.513,
    elevationMeters: 424,
    accent: 'var(--accent-haldwani)',
  },
]

export const API_BASE =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '') ||
  (import.meta.env.DEV ? '/api' : 'http://127.0.0.1:8000')

export class ApiRequestError extends Error {
  constructor(message, { stage = 'health', status = null, health = null } = {}) {
    super(message)
    this.name = 'ApiRequestError'
    this.stage = stage
    this.status = status
    this.health = health
  }
}

async function fetchJson(path, signal) {
  let response
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    })
  } catch (err) {
    if (err?.name === 'AbortError') throw err
    throw new ApiRequestError(
      'Could not establish a network connection to the FastAPI server.',
      { stage: path.startsWith('/health') ? 'health' : 'forecast' },
    )
  }

  if (!response.ok) {
    let detail = null
    try {
      const errBody = await response.json()
      if (errBody?.detail) {
        detail = String(errBody.detail)
      }
    } catch {
      // Ignore parse error when proxy returns empty/text 502 body
    }

    const fallbackMessage =
      response.status >= 500
        ? `Backend service returned HTTP ${response.status} (server offline or upstream unavailable).`
        : `Request failed with HTTP ${response.status}.`

    throw new ApiRequestError(detail || fallbackMessage, {
      stage: path.startsWith('/health') ? 'health' : 'forecast',
      status: response.status,
    })
  }

  return response.json()
}

export async function fetchHealth(signal) {
  return fetchJson('/health', signal)
}

export async function fetchStationForecast(station, signal) {
  const params = new URLSearchParams({
    latitude: String(station.latitude),
    longitude: String(station.longitude),
  })
  return fetchJson(`/forecast?${params.toString()}`, signal)
}

export async function fetchStationConditionPrediction(station, signal) {
  const params = new URLSearchParams({
    latitude: String(station.latitude),
    longitude: String(station.longitude),
  })
  return fetchJson(`/predict?${params.toString()}`, signal)
}

export async function fetchAllStationData(signal) {
  const health = await fetchHealth(signal)

  if (!health?.model_loaded) {
    throw new ApiRequestError(
      'The FastAPI service responded, but the LSTM model artifacts are not loaded yet.',
      { stage: 'health', status: 503, health },
    )
  }

  try {
    const forecasts = await Promise.all(
      STATIONS.map((station) => fetchStationForecast(station, signal)),
    )

    const byStation = {}
    STATIONS.forEach((station, index) => {
      byStation[station.id] = forecasts[index]
    })

    return { health, byStation }
  } catch (err) {
    if (err?.name === 'AbortError') throw err
    if (err instanceof ApiRequestError) {
      throw new ApiRequestError(err.message, {
        stage: 'forecast',
        status: err.status,
        health,
      })
    }
    throw new ApiRequestError(
      err instanceof Error ? err.message : 'Forecast generation failed.',
      { stage: 'forecast', health },
    )
  }
}
