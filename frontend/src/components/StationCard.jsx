import { Cloud, CloudRain, Droplets, Gauge, Thermometer, Wind } from 'lucide-react'
import {
  computeStationSummary,
  formatCoord,
  formatDelta,
  formatLocalTime,
  formatTemp,
  formatUtcOffset,
} from '../lib/formatters'
import { WeatherConditionPrediction } from './WeatherConditionPrediction'

export function StationCard({
  station,
  payload,
  conditionPrediction,
  isFocused,
  onToggleFocus,
  loading,
}) {
  const summary = computeStationSummary(payload)
  const conditions = payload?.current_conditions || null
  const timeZone = payload?.timezone || 'Asia/Kolkata'
  const utcOffset = formatUtcOffset(payload?.utc_offset_seconds)
  const originTime = formatLocalTime(payload?.origin_time, timeZone)

  const metrics = [
    {
      label: 'Humidity',
      icon: Droplets,
      value:
        conditions && typeof conditions.relative_humidity_2m === 'number'
          ? `${Math.round(conditions.relative_humidity_2m)}%`
          : '—',
    },
    {
      label: 'Dew point',
      icon: Thermometer,
      value:
        conditions && typeof conditions.dew_point_2m === 'number'
          ? formatTemp(conditions.dew_point_2m)
          : '—',
    },
    {
      label: 'Pressure',
      icon: Gauge,
      value:
        conditions && typeof conditions.pressure_msl === 'number'
          ? `${conditions.pressure_msl.toFixed(1)} hPa`
          : '—',
    },
    {
      label: 'Wind',
      icon: Wind,
      value:
        conditions && typeof conditions.wind_speed_10m === 'number'
          ? `${conditions.wind_speed_10m.toFixed(1)} km/h`
          : '—',
    },
    {
      label: 'Cloud cover',
      icon: Cloud,
      value:
        conditions && typeof conditions.cloud_cover === 'number'
          ? `${Math.round(conditions.cloud_cover)}%`
          : '—',
    },
    {
      label: 'Precipitation',
      icon: CloudRain,
      value:
        conditions && typeof conditions.precipitation === 'number'
          ? `${conditions.precipitation.toFixed(1)} mm`
          : '—',
    },
  ]

  return (
    <article
      className="glass-surface rounded-[16px] p-6 transition-[border-color,box-shadow] duration-150"
      style={
        isFocused
          ? {
              borderColor: 'var(--accent-primary-border)',
              boxShadow:
                'inset 0 1px 0 rgba(125, 211, 252, 0.22), var(--glass-shadow)',
            }
          : undefined
      }
    >
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="mt-2 h-2 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: station.accent }}
          />
          <div>
            <div className="flex items-baseline gap-2">
              <h2 className="text-[18px] font-medium leading-6 text-[var(--text-primary)]">
                {station.name}
              </h2>
              <span className="text-[13px] text-[var(--text-primary)] opacity-75">
                {station.shortRegion}
              </span>
            </div>
            <p className="mt-1 font-mono-tabular text-[12px] text-[var(--text-muted)]">
              {formatCoord(station.latitude, 'N', 'S')},{' '}
              {formatCoord(station.longitude, 'E', 'W')} · {station.elevationMeters} m
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right font-mono-tabular text-[12px]">
            <div className="text-[var(--text-secondary)]">
              {timeZone} · {utcOffset}
            </div>
            <div className="text-[var(--text-muted)]">
              {payload?.origin_time ? `Origin ${originTime} IST` : 'Waiting for origin'}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onToggleFocus(station.id)}
            aria-pressed={isFocused}
            className={`h-8 rounded-[8px] border px-3 text-[12px] font-medium transition-[background-color,border-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
              isFocused
                ? 'border-[var(--accent-primary-border)] bg-[var(--bg-raised)] text-[var(--accent-primary)]'
                : 'border-[var(--border-hairline)] bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
            }`}
          >
            {isFocused ? 'Isolated' : 'Isolate'}
          </button>
        </div>
      </div>

      {/* Key figures: Origin temperature + 24h peak/low */}
      <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="text-[12px] text-[var(--text-muted)]">Latest observed</p>
          <p className="mt-2 font-mono-tabular text-[32px] font-medium leading-none tracking-[-0.02em] text-[var(--text-primary)]">
            {loading && !summary ? '—' : formatTemp(summary?.originTemp)}
          </p>
          <p className="mt-2 font-mono-tabular text-[13px] text-[var(--text-secondary)]">
            {summary?.netShift !== null && summary?.netShift !== undefined
              ? `${formatDelta(summary.netShift)} at +24h vs origin`
              : 'Awaiting 24h horizon'}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-6">
          <div>
            <p className="text-[12px] text-[var(--text-muted)]">Forecast peak</p>
            <p className="mt-1 font-mono-tabular text-[20px] font-medium leading-6 text-[var(--text-primary)]">
              {formatTemp(summary?.peakForecast)}
            </p>
            <p className="mt-1 font-mono-tabular text-[12px] text-[var(--text-muted)]">
              {summary?.peakItem
                ? `+${summary.peakItem.hour}h (${formatLocalTime(summary.peakItem.timestamp, timeZone)})`
                : '—'}
            </p>
          </div>

          <div>
            <p className="text-[12px] text-[var(--text-muted)]">Forecast low</p>
            <p className="mt-1 font-mono-tabular text-[20px] font-medium leading-6 text-[var(--text-primary)]">
              {formatTemp(summary?.lowForecast)}
            </p>
            <p className="mt-1 font-mono-tabular text-[12px] text-[var(--text-muted)]">
              {summary?.lowItem
                ? `+${summary.lowItem.hour}h (${formatLocalTime(summary.lowItem.timestamp, timeZone)})`
                : '—'}
            </p>
          </div>
        </div>
      </div>

      {/* Real Open-Meteo atmospheric observations at origin */}
      <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-[var(--border-hairline)] pt-4 sm:grid-cols-3">
        {metrics.map((metric) => {
          const Icon = metric.icon
          return (
            <div key={metric.label} className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 text-[13px] text-[var(--text-muted)]">
                <Icon size={16} strokeWidth={1.5} className="shrink-0 text-[var(--text-muted)]" />
                <span>{metric.label}</span>
              </span>
              <span className="font-mono-tabular text-[13px] font-medium text-[var(--text-primary)]">
                {metric.value}
              </span>
            </div>
          )
        })}
      </div>

      <WeatherConditionPrediction predictionState={conditionPrediction} />
    </article>
  )
}
