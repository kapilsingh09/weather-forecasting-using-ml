import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Clock, RefreshCw } from 'lucide-react'
import { ApiErrorPage } from './components/ApiErrorPage'
import { HourlySequenceTable } from './components/HourlySequenceTable'
import { StationCard } from './components/StationCard'
import { ThermalChart } from './components/ThermalChart'
import {
  ApiRequestError,
  fetchAllStationData,
  fetchHealth,
  fetchStationConditionPrediction,
  STATIONS,
} from './lib/weatherApi'
import { buildTimeline, formatLocalDateTime } from './lib/formatters'

const RETRY_INTERVAL_SECONDS = 10

function StationGlyph() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M2.5 13.5C5.2 13.5 6.2 7.5 9.8 7.5C12.8 7.5 14 11.5 17.5 11.5"
        stroke="var(--accent-delhi)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M2.5 15.5C5.6 15.5 7.4 10.5 10.5 10.5C13.3 10.5 14.5 13.5 17.5 13.5"
        stroke="var(--accent-haldwani)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <line
        x1="10"
        y1="3"
        x2="10"
        y2="17"
        stroke="var(--accent-primary-border)"
        strokeWidth="1"
      />
    </svg>
  )
}

export default function App() {
  const [health, setHealth] = useState(null)
  const [forecasts, setForecasts] = useState({ delhi: null, haldwani: null })
  const [conditionPredictions, setConditionPredictions] = useState({
    delhi: { status: 'loading' },
    haldwani: { status: 'loading' },
  })
  const [loading, setLoading] = useState(true)
  const [errorInfo, setErrorInfo] = useState(null)
  const [lastCheckedAt, setLastCheckedAt] = useState(null)
  const [lastFetchedAt, setLastFetchedAt] = useState(null)
  const [secondsUntilRetry, setSecondsUntilRetry] = useState(RETRY_INTERVAL_SECONDS)
  const [viewMode, setViewMode] = useState('compare')
  const [activeIndex, setActiveIndex] = useState(24)
  const [nowTick, setNowTick] = useState(() => new Date())

  const activeRequestRef = useRef(null)

  const loadData = useCallback(async () => {
    if (activeRequestRef.current) {
      activeRequestRef.current.abort()
    }
    const controller = new AbortController()
    activeRequestRef.current = controller

    setLoading(true)
    try {
      const result = await fetchAllStationData(controller.signal)
      setHealth(result.health)
      setForecasts(result.byStation)
      setConditionPredictions(
        Object.fromEntries(
          STATIONS.map((station) => [station.id, { status: 'loading' }]),
        ),
      )
      setErrorInfo(null)
      const now = new Date()
      setLastCheckedAt(now)
      setLastFetchedAt(now)
      setSecondsUntilRetry(RETRY_INTERVAL_SECONDS)
      setActiveIndex(24)

      const predictionResults = await Promise.all(
        STATIONS.map(async (station) => {
          try {
            const data = await fetchStationConditionPrediction(
              station,
              controller.signal,
            )
            return [station.id, { status: 'ready', data }]
          } catch (err) {
            if (err?.name === 'AbortError') throw err
            return [
              station.id,
              {
                status: 'error',
                error:
                  err instanceof Error
                    ? err.message
                    : 'Could not load the weather classifier prediction.',
              },
            ]
          }
        }),
      )
      setConditionPredictions(Object.fromEntries(predictionResults))
    } catch (err) {
      if (err?.name === 'AbortError') return
      setLastCheckedAt(new Date())
      setSecondsUntilRetry(RETRY_INTERVAL_SECONDS)

      if (err instanceof ApiRequestError) {
        setHealth(err.health)
        setErrorInfo({
          message: err.message,
          stage: err.stage,
          status: err.status,
          health: err.health,
        })
      } else {
        setHealth(null)
        setErrorInfo({
          message:
            err instanceof Error
              ? err.message
              : 'Unable to reach the FastAPI forecast service.',
          stage: 'health',
          status: null,
          health: null,
        })
      }
    } finally {
      if (activeRequestRef.current === controller) {
        activeRequestRef.current = null
        setLoading(false)
      }
    }
  }, [])

  const probeAndRecover = useCallback(async () => {
    if (loading) return

    // If health already passed earlier and forecast failed, re-run full data load.
    if (errorInfo?.stage === 'forecast') {
      await loadData()
      return
    }

    const controller = new AbortController()
    activeRequestRef.current = controller
    setLoading(true)

    try {
      const healthStatus = await fetchHealth(controller.signal)
      setHealth(healthStatus)

      if (healthStatus?.model_loaded) {
        activeRequestRef.current = null
        await loadData()
        return
      }

      setLastCheckedAt(new Date())
      setSecondsUntilRetry(RETRY_INTERVAL_SECONDS)
      setErrorInfo({
        message:
          'FastAPI responded, but the LSTM model artifacts are still loading.',
        stage: 'health',
        status: 503,
        health: healthStatus,
      })
    } catch (err) {
      if (err?.name === 'AbortError') return
      setLastCheckedAt(new Date())
      setSecondsUntilRetry(RETRY_INTERVAL_SECONDS)
      setHealth(null)
      setErrorInfo({
        message:
          err instanceof Error
            ? err.message
            : 'Unable to reach the FastAPI forecast service.',
        stage: 'health',
        status: err instanceof ApiRequestError ? err.status : null,
        health: null,
      })
    } finally {
      if (activeRequestRef.current === controller) {
        activeRequestRef.current = null
        setLoading(false)
      }
    }
  }, [errorInfo?.stage, loadData, loading])

  useEffect(() => {
    loadData()
    return () => {
      if (activeRequestRef.current) {
        activeRequestRef.current.abort()
      }
    }
  }, [loadData])

  // Auto-recovery countdown while the API error page is displayed
  useEffect(() => {
    if (!errorInfo || loading) return undefined

    const timer = window.setInterval(() => {
      setSecondsUntilRetry((prev) => Math.max(0, prev - 1))
    }, 1000)

    return () => window.clearInterval(timer)
  }, [errorInfo, loading])

  useEffect(() => {
    if (!errorInfo || loading || secondsUntilRetry > 0) return
    probeAndRecover()
  }, [errorInfo, loading, secondsUntilRetry, probeAndRecover])

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTick(new Date())
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const delhiPayload = forecasts.delhi
  const haldwaniPayload = forecasts.haldwani
  const primaryPayload = delhiPayload || haldwaniPayload

  const timeline = useMemo(
    () => buildTimeline(delhiPayload, haldwaniPayload),
    [delhiPayload, haldwaniPayload],
  )

  const handleToggleStationFocus = (stationId) => {
    setViewMode((prev) => (prev === stationId ? 'compare' : stationId))
  }

  const liveIstString = formatLocalDateTime(nowTick.toISOString(), 'Asia/Kolkata')
  const modelStatusText = errorInfo
    ? 'API unreachable'
    : health?.model_loaded
      ? 'LSTM ready'
      : loading
        ? 'Connecting'
        : 'Model offline'

  const statusDotColor = errorInfo
    ? 'var(--status-error)'
    : health?.model_loaded
      ? 'var(--status-ready)'
      : 'var(--text-muted)'

  return (
    <div className="bg-observatory min-h-screen text-[var(--text-primary)]">
      <div className="mx-auto max-w-[1440px] px-6 py-6 sm:px-8">
        {/* Top bar */}
        <header className="flex flex-col gap-4 border-b border-[var(--border-hairline)] pb-6 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <div className="glass-surface flex h-9 w-9 items-center justify-center rounded-[10px]">
              <StationGlyph />
            </div>
            <div>
              <h1 className="text-[18px] font-medium leading-6 text-[var(--text-primary)]">
                Thermal Horizon
              </h1>
              <p className="text-[13px] text-[var(--text-primary)] opacity-80">
                24-hour LSTM temperature forecast · Delhi and Haldwani, Uttarakhand
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2 font-mono-tabular text-[12px] text-[var(--text-secondary)]">
              <Clock size={16} strokeWidth={1.5} className="text-[var(--text-muted)]" />
              <span>{liveIstString} IST</span>
            </div>

            <div className="h-4 w-px bg-[var(--border-hairline)]" aria-hidden="true" />

            <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: statusDotColor }}
                aria-hidden="true"
              />
              <span className="font-mono-tabular">{modelStatusText}</span>
            </div>

            {/* 10% light-blue primary action */}
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="inline-flex h-9 items-center gap-2 rounded-[8px] bg-[var(--accent-primary)] px-4 text-[13px] font-medium text-[var(--accent-primary-text-on)] transition-[background-color,transform,opacity] duration-150 hover:bg-[var(--accent-primary-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
            >
              <RefreshCw
                size={16}
                strokeWidth={1.5}
                className={loading ? 'animate-spin' : ''}
              />
              <span>{loading ? 'Updating' : 'Refresh'}</span>
            </button>
          </div>
        </header>

        {errorInfo ? (
          <ApiErrorPage
            errorInfo={errorInfo}
            loading={loading}
            secondsUntilRetry={secondsUntilRetry}
            lastCheckedAt={lastCheckedAt}
            onRetry={loadData}
          />
        ) : (
          <>
            {/* Row 1: Two station comparison cards */}
            <section
              aria-label="Station overview"
              className="enter-rise mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2"
            >
              {STATIONS.map((station) => (
                <StationCard
                  key={station.id}
                  station={station}
                  payload={forecasts[station.id]}
                  conditionPrediction={conditionPredictions[station.id]}
                  isFocused={viewMode === station.id}
                  onToggleFocus={handleToggleStationFocus}
                  loading={loading}
                />
              ))}
            </section>

            {/* Row 2: Wide 48-hour chart (8 cols) + Hourly sequence table (4 cols) */}
            <div
              className="enter-rise mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12"
              style={{ animationDelay: '40ms' }}
            >
              <div className="lg:col-span-8">
                <ThermalChart
                  timeline={timeline}
                  viewMode={viewMode}
                  onViewModeChange={setViewMode}
                  activeIndex={activeIndex}
                  onActiveIndexChange={setActiveIndex}
                  loading={loading}
                />
              </div>

              <div className="lg:col-span-4">
                <HourlySequenceTable
                  timeline={timeline}
                  activeIndex={activeIndex}
                  onActiveIndexChange={setActiveIndex}
                  viewMode={viewMode}
                />
              </div>
            </div>

            {/* Row 3: Verifiable model & pipeline telemetry footer */}
            <footer
              className="glass-surface enter-rise mt-4 flex flex-wrap items-center justify-between gap-4 rounded-[12px] px-6 py-4 text-[12px]"
              style={{ animationDelay: '80ms' }}
            >
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 font-mono-tabular">
                <span>
                  <span className="text-[var(--text-muted)]">Model </span>
                  <span className="text-[var(--text-primary)]">
                    {primaryPayload?.model || 'LSTM'}
                  </span>
                </span>
                <span>
                  <span className="text-[var(--text-muted)]">Input shape </span>
                  <span className="text-[var(--text-primary)]">
                    {primaryPayload?.input_shape
                      ? `[${primaryPayload.input_shape.join(', ')}]`
                      : '[1, 24, 18]'}
                  </span>
                </span>
                <span>
                  <span className="text-[var(--text-muted)]">Output shape </span>
                  <span className="text-[var(--text-primary)]">
                    {primaryPayload?.output_shape
                      ? `[${primaryPayload.output_shape.join(', ')}]`
                      : '[24]'}
                  </span>
                </span>
                <span>
                  <span className="text-[var(--text-muted)]">Device </span>
                  <span className="text-[var(--text-primary)]">{health?.device || '—'}</span>
                </span>
                <span>
                  <span className="text-[var(--text-muted)]">Unit </span>
                  <span className="text-[var(--text-primary)]">{primaryPayload?.unit || '°C'}</span>
                </span>
              </div>

              <div className="font-mono-tabular text-[var(--text-muted)]">
                {lastFetchedAt
                  ? `Synced ${formatLocalDateTime(lastFetchedAt.toISOString(), 'Asia/Kolkata')} IST · Open-Meteo hourly feed`
                  : 'Open-Meteo hourly feed'}
              </div>
            </footer>
          </>
        )}
      </div>
    </div>
  )
}
