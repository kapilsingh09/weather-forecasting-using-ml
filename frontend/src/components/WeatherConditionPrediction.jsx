import { CloudSun } from 'lucide-react'
import { formatLocalDateTime } from '../lib/formatters'

export function WeatherConditionPrediction({ predictionState }) {
  const { status, data, error } = predictionState || { status: 'loading' }
  const probabilities = Object.entries(data?.probabilities || {}).sort(
    ([, first], [, second]) => second - first,
  )

  return (
    <section
      aria-label="Next-hour weather condition prediction"
      className="mt-5 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-inset)] p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CloudSun
            size={17}
            strokeWidth={1.5}
            className="text-[var(--accent-primary)]"
            aria-hidden="true"
          />
          <div>
            <h3 className="text-[13px] font-medium text-[var(--text-primary)]">
              Next-hour weather
            </h3>
            <p className="text-[11px] text-[var(--text-muted)]">
              LightGBM classifier
            </p>
          </div>
        </div>
        {status === 'ready' && (
          <span className="font-mono-tabular text-[12px] text-[var(--text-secondary)]">
            {formatLocalDateTime(data.forecast_time_ist)} IST
          </span>
        )}
      </div>

      {status === 'loading' ? (
        <p className="mt-3 text-[13px] text-[var(--text-muted)]">
          Getting classifier prediction...
        </p>
      ) : status === 'error' ? (
        <p role="status" className="mt-3 text-[13px] text-[var(--status-error)]">
          Classifier unavailable: {error}
        </p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-[20px] font-medium text-[var(--text-primary)]">
              {data.predicted_condition}
            </p>
            <p className="font-mono-tabular text-[12px] text-[var(--text-secondary)]">
              {Number(data.confidence_percent).toFixed(1)}% confidence
            </p>
          </div>

          {probabilities.length > 0 && (
            <div className="mt-3 space-y-2">
              {probabilities.map(([label, probability]) => {
                const percent = Math.max(0, Math.min(100, probability * 100))
                return (
                  <div
                    key={label}
                    className="grid grid-cols-[72px_1fr_42px] items-center gap-2"
                  >
                    <span className="truncate text-[11px] text-[var(--text-muted)]">
                      {label}
                    </span>
                    <div
                      className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-raised)]"
                      role="meter"
                      aria-label={`${label} probability`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percent}
                    >
                      <div
                        className="h-full rounded-full bg-[var(--accent-primary)]"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <span className="text-right font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                      {percent.toFixed(1)}%
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}
    </section>
  )
}
