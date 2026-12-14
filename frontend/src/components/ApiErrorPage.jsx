import { AlertCircle, CloudOff, Cpu, RefreshCw, ServerCrash, WifiOff } from 'lucide-react'
import { API_BASE } from '../lib/weatherApi'
import { formatLocalDateTime } from '../lib/formatters'

export function ApiErrorPage({
  errorInfo,
  loading,
  secondsUntilRetry,
  lastCheckedAt,
  onRetry,
}) {
  const isHealthReachable = Boolean(errorInfo?.health?.model_loaded)
  const stage = errorInfo?.stage || 'health'

  const headline = isHealthReachable
    ? 'We apologize — live weather observations could not be fetched'
    : 'We apologize — the forecast service is currently unreachable'

  const explanation = isHealthReachable
    ? 'Your FastAPI service and PyTorch LSTM model are online, but the upstream Open-Meteo weather request did not complete. We will automatically return to the forecast dashboard as soon as observations come through.'
    : 'Our dashboard could not reach the FastAPI backend to load Delhi and Haldwani predictions. If the server is starting up or temporarily down, this page will restore the home dashboard automatically once connectivity returns.'

  const diagnostics = [
    {
      label: 'Target API endpoint',
      value: API_BASE,
    },
    {
      label: 'FastAPI health check',
      value: isHealthReachable
        ? `Connected (${errorInfo.health.device || 'cpu'})`
        : 'Unreachable',
      ok: isHealthReachable,
    },
    {
      label: 'Failure stage',
      value:
        stage === 'forecast'
          ? 'Open-Meteo / forecast generation'
          : 'Backend /health connection',
    },
    {
      label: 'Last checked',
      value: lastCheckedAt
        ? `${formatLocalDateTime(lastCheckedAt.toISOString(), 'Asia/Kolkata')} IST`
        : 'Just now',
    },
  ]

  const reasons = [
    {
      icon: ServerCrash,
      title: 'Backend server not running or restarting',
      detail:
        'Ensure uvicorn is active on port 8000 (uvicorn main:app --host 127.0.0.1 --port 8000).',
    },
    {
      icon: Cpu,
      title: 'LSTM model artifacts still warming up',
      detail:
        'On a cold start, PyTorch loads weather_lstm.pth and scikit-learn scalers before serving requests.',
    },
    {
      icon: CloudOff,
      title: 'Upstream Open-Meteo feed unreachable',
      detail:
        'Each forecast fetches 72 hours of hourly observations from api.open-meteo.com over HTTPS.',
    },
  ]

  return (
    <main
      aria-label="Service unavailable"
      className="enter-rise mx-auto mt-8 max-w-[920px]"
    >
      <section className="glass-surface rounded-[16px] p-6 sm:p-8">
        {/* Polite status indicator */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-6">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-inset)]"
              aria-hidden="true"
            >
              <WifiOff size={16} strokeWidth={1.5} className="text-[var(--status-error)]" />
            </div>
            <div>
              <p className="font-mono-tabular text-[12px] text-[var(--status-error)]">
                Service connection interrupted
              </p>
              <p className="mt-1 font-mono-tabular text-[12px] text-[var(--text-muted)]">
                {loading
                  ? 'Checking API availability now...'
                  : `Auto-checking status in ${secondsUntilRetry}s`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onRetry}
            disabled={loading}
            className="inline-flex h-9 items-center gap-2 rounded-[8px] bg-[var(--accent-primary)] px-4 text-[13px] font-medium text-[var(--accent-primary-text-on)] transition-[background-color,transform,opacity] duration-150 hover:bg-[var(--accent-primary-hover)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
          >
            <RefreshCw
              size={16}
              strokeWidth={1.5}
              className={loading ? 'animate-spin' : ''}
            />
            <span>{loading ? 'Checking status' : 'Retry connection'}</span>
          </button>
        </div>

        {/* Apology heading & calm explanation */}
        <div className="mt-6">
          <h2 className="text-[24px] font-medium leading-8 tracking-[-0.015em] text-[var(--text-primary)] sm:text-[28px] sm:leading-9">
            {headline}
          </h2>
          <p className="mt-3 max-w-[68ch] text-[14px] leading-6 text-[var(--text-secondary)]">
            {explanation}
          </p>
        </div>

        {/* Reported error details */}
        <div className="mt-6 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-4">
          <div className="flex items-start gap-3">
            <AlertCircle
              size={16}
              strokeWidth={1.5}
              className="mt-0.5 shrink-0 text-[var(--status-error)]"
            />
            <div className="min-w-0 flex-1">
              <p className="text-[12px] text-[var(--text-muted)]">
                Reported error detail
              </p>
              <p className="mt-1 break-words font-mono-tabular text-[13px] text-[var(--text-primary)]">
                {errorInfo?.message || 'Unable to reach the forecast backend.'}
              </p>
            </div>
          </div>
        </div>

        {/* Two-column diagnostics and common causes */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Live status confirmation */}
          <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-5 lg:col-span-5">
            <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
              Connection confirmation
            </h3>
            <dl className="mt-4 flex flex-col gap-3">
              {diagnostics.map((item) => (
                <div
                  key={item.label}
                  className="flex items-baseline justify-between gap-4 border-b border-[var(--border-subtle)] pb-2 last:border-b-0 last:pb-0"
                >
                  <dt className="text-[12px] text-[var(--text-muted)]">
                    {item.label}
                  </dt>
                  <dd
                    className={`text-right font-mono-tabular text-[12px] ${
                      item.ok === true
                        ? 'text-[var(--status-ready)]'
                        : item.ok === false
                          ? 'text-[var(--status-error)]'
                          : 'text-[var(--text-primary)]'
                    }`}
                  >
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Why this happened */}
          <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--bg-inset)] p-5 lg:col-span-7">
            <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
              Why this may have happened
            </h3>
            <ul className="mt-4 flex flex-col gap-4">
              {reasons.map((reason) => {
                const Icon = reason.icon
                return (
                  <li key={reason.title} className="flex items-start gap-3">
                    <Icon
                      size={16}
                      strokeWidth={1.5}
                      className="mt-0.5 shrink-0 text-[var(--text-muted)]"
                    />
                    <div>
                      <p className="text-[13px] font-medium text-[var(--text-primary)]">
                        {reason.title}
                      </p>
                      <p className="mt-1 text-[12px] leading-5 text-[var(--text-muted)]">
                        {reason.detail}
                      </p>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>

        {/* Polite automatic restoration note */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-4 text-[12px] text-[var(--text-muted)]">
          <span>
            Thank you for your patience. The Delhi and Haldwani forecast view will return automatically once the API responds cleanly.
          </span>
          <span className="font-mono-tabular text-[var(--accent-primary)]">
            {loading ? 'Probing /health...' : `Next check in ${secondsUntilRetry}s`}
          </span>
        </div>
      </section>
    </main>
  )
}
