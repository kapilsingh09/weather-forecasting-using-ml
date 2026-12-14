import { useEffect, useMemo, useRef, useState } from 'react'
import { formatDelta, formatTemp } from '../lib/formatters'

function buildSmoothPath(coords) {
  if (coords.length === 0) return ''
  if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`

  let d = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`
  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[Math.max(0, i - 1)]
    const p1 = coords[i]
    const p2 = coords[i + 1]
    const p3 = coords[Math.min(coords.length - 1, i + 2)]

    const cp1x = p1.x + (p2.x - p0.x) / 6
    const cp1y = p1.y + (p2.y - p0.y) / 6
    const cp2x = p2.x - (p3.x - p1.x) / 6
    const cp2y = p2.y - (p3.y - p1.y) / 6

    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`
  }
  return d
}

function computeNiceTicks(minVal, maxVal) {
  const span = Math.max(2, maxVal - minVal)
  const step = span <= 8 ? 2 : span <= 20 ? 4 : 5
  const start = Math.floor((minVal - 1) / step) * step
  const end = Math.ceil((maxVal + 1) / step) * step
  const ticks = []
  for (let v = start; v <= end; v += step) {
    ticks.push(v)
  }
  return { min: start, max: end, ticks }
}

const VIEW_MODES = [
  { id: 'compare', label: 'Compare' },
  { id: 'delhi', label: 'Delhi' },
  { id: 'haldwani', label: 'Haldwani' },
]

export function ThermalChart({
  timeline,
  viewMode,
  onViewModeChange,
  activeIndex,
  onActiveIndexChange,
  loading,
}) {
  const containerRef = useRef(null)
  const [width, setWidth] = useState(760)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return undefined

    const update = () => {
      const next = Math.max(320, Math.floor(el.getBoundingClientRect().width))
      setWidth(next)
    }

    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const showDelhi = viewMode === 'compare' || viewMode === 'delhi'
  const showHaldwani = viewMode === 'compare' || viewMode === 'haldwani'

  const chartHeight = 324
  const margin = { top: 32, right: 20, bottom: 44, left: 44 }
  const plotWidth = Math.max(120, width - margin.left - margin.right)
  const plotHeight = chartHeight - margin.top - margin.bottom

  const { yDomain, delhiCoords, haldwaniCoords, xForIndex, yForTemp } = useMemo(() => {
    const values = []
    timeline.forEach((pt) => {
      if (showDelhi && typeof pt.delhi === 'number') values.push(pt.delhi)
      if (showHaldwani && typeof pt.haldwani === 'number') values.push(pt.haldwani)
    })

    const rawMin = values.length > 0 ? Math.min(...values) : 5
    const rawMax = values.length > 0 ? Math.max(...values) : 25
    const domain = computeNiceTicks(rawMin, rawMax)

    const count = Math.max(1, timeline.length - 1)
    const getX = (idx) => margin.left + (idx / count) * plotWidth
    const getY = (temp) =>
      margin.top + ((domain.max - temp) / Math.max(1, domain.max - domain.min)) * plotHeight

    const dCoords = []
    const hCoords = []
    timeline.forEach((pt, idx) => {
      if (typeof pt.delhi === 'number') {
        dCoords.push({ index: idx, phase: pt.phase, x: getX(idx), y: getY(pt.delhi) })
      }
      if (typeof pt.haldwani === 'number') {
        hCoords.push({ index: idx, phase: pt.phase, x: getX(idx), y: getY(pt.haldwani) })
      }
    })

    return {
      yDomain: domain,
      delhiCoords: dCoords,
      haldwaniCoords: hCoords,
      xForIndex: getX,
      yForTemp: getY,
    }
  }, [timeline, showDelhi, showHaldwani, plotWidth, plotHeight, margin.left, margin.top])

  const delhiObserved = delhiCoords.filter((c) => c.phase === 'observed')
  const delhiForecast = delhiCoords.filter((c) => c.phase === 'forecast')
  const haldwaniObserved = haldwaniCoords.filter((c) => c.phase === 'observed')
  const haldwaniForecast = haldwaniCoords.filter((c) => c.phase === 'forecast')

  const delhiBridge =
    delhiObserved.length > 0 && delhiForecast.length > 0
      ? [delhiObserved[delhiObserved.length - 1], delhiForecast[0]]
      : null
  const haldwaniBridge =
    haldwaniObserved.length > 0 && haldwaniForecast.length > 0
      ? [haldwaniObserved[haldwaniObserved.length - 1], haldwaniForecast[0]]
      : null

  const originIndex = timeline.findIndex((p) => p.offsetLabel === 'Origin')
  const originX = originIndex >= 0 ? xForIndex(originIndex) : null

  const safeActiveIdx =
    timeline.length > 0
      ? Math.min(timeline.length - 1, Math.max(0, activeIndex ?? 24))
      : null
  const activePoint = safeActiveIdx !== null ? timeline[safeActiveIdx] : null

  const xTickIndices =
    timeline.length >= 48
      ? [0, 5, 11, 17, 23, 29, 35, 41, 47]
      : timeline.map((_, i) => i).filter((i) => i % 6 === 0)

  const handlePointerMove = (event) => {
    if (timeline.length <= 1) return
    const rect = event.currentTarget.getBoundingClientRect()
    const relX = event.clientX - rect.left
    const ratio = Math.min(1, Math.max(0, relX / Math.max(1, rect.width)))
    const idx = Math.round(ratio * (timeline.length - 1))
    onActiveIndexChange(idx)
  }

  const handleKeyDown = (event) => {
    if (timeline.length === 0) return
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      onActiveIndexChange(Math.min(timeline.length - 1, (safeActiveIdx ?? 0) + 1))
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      onActiveIndexChange(Math.max(0, (safeActiveIdx ?? 0) - 1))
    }
  }

  const spread =
    activePoint &&
    typeof activePoint.haldwani === 'number' &&
    typeof activePoint.delhi === 'number'
      ? activePoint.haldwani - activePoint.delhi
      : null

  return (
    <section
      aria-label="48-hour thermal profile"
      className="glass-surface rounded-[16px] p-6"
    >
      <div className="flex flex-col gap-4 border-b border-[var(--border-hairline)] pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="text-[16px] font-medium leading-6 text-[var(--text-primary)]">
            48-hour thermal profile
          </h2>
          <div className="flex flex-wrap items-center gap-4 text-[12px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-2">
              <span className="h-[2px] w-4 rounded-full bg-[var(--accent-delhi)]" />
              <span className="text-[var(--text-secondary)]">Delhi</span>
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-[2px] w-4 rounded-full bg-[var(--accent-haldwani)]" />
              <span className="text-[var(--text-secondary)]">Haldwani</span>
            </span>
            <span className="hidden text-[var(--text-muted)] sm:inline">
              Dashed: observed 24h · Solid: LSTM forecast 24h
            </span>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Station chart filter"
          className="inline-flex self-start rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-inset)] p-1"
        >
          {VIEW_MODES.map((mode) => {
            const active = viewMode === mode.id
            return (
              <button
                key={mode.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onViewModeChange(mode.id)}
                className={`h-7 rounded-[6px] px-3 text-[13px] font-medium transition-[background-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
                  active
                    ? 'bg-[var(--bg-raised)] text-[var(--accent-primary)] shadow-[inset_0_1px_0_rgba(125,211,252,0.12)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                {mode.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Synchronized inspector bar with fixed height so hover never shifts layout */}
      <div className="mt-4 flex min-h-9 flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-inset)] px-3 py-2 text-[12px]">
        {activePoint ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono-tabular text-[var(--text-primary)]">
                {activePoint.dateTimeLabel} IST
              </span>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="font-mono-tabular text-[var(--text-secondary)]">
                {activePoint.offsetLabel}
              </span>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="text-[var(--text-secondary)]">
                {activePoint.phase === 'observed'
                  ? 'Observed Open-Meteo input'
                  : 'LSTM prediction'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-4 font-mono-tabular">
              {showDelhi && (
                <span className="inline-flex items-center gap-2 text-[var(--text-primary)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--accent-delhi)]" />
                  <span className="text-[var(--text-muted)]">Delhi</span>
                  <span>{formatTemp(activePoint.delhi)}</span>
                </span>
              )}
              {showHaldwani && (
                <span className="inline-flex items-center gap-2 text-[var(--text-primary)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--accent-haldwani)]" />
                  <span className="text-[var(--text-muted)]">Haldwani</span>
                  <span>{formatTemp(activePoint.haldwani)}</span>
                </span>
              )}
              {viewMode === 'compare' && spread !== null && (
                <span className="text-[var(--text-muted)]">
                  Spread{' '}
                  <span className="text-[var(--text-secondary)]">{formatDelta(spread)}</span>
                </span>
              )}
            </div>
          </>
        ) : (
          <span className="text-[var(--text-muted)]">
            {loading ? 'Loading 48-hour sequence...' : 'No sequence loaded'}
          </span>
        )}
      </div>

      {/* Measured pixel SVG plot */}
      <div
        ref={containerRef}
        tabIndex={0}
        role="application"
        aria-label="Interactive 48-hour temperature chart. Use left and right arrow keys to inspect hours."
        onKeyDown={handleKeyDown}
        className="relative mt-4 w-full rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-delhi)]"
      >
        <svg
          width={width}
          height={chartHeight}
          className="block select-none overflow-visible"
        >
          {/* Forecast region subtle surface tint */}
          {originX !== null && (
            <rect
              x={originX}
              y={margin.top}
              width={Math.max(0, margin.left + plotWidth - originX)}
              height={plotHeight}
              fill="var(--chart-forecast-tint)"
            />
          )}

          {/* Horizontal gridlines + mono °C labels */}
          {yDomain.ticks.map((tick) => {
            const y = Math.round(yForTemp(tick)) + 0.5
            return (
              <g key={tick}>
                <line
                  x1={margin.left}
                  y1={y}
                  x2={margin.left + plotWidth}
                  y2={y}
                  stroke="var(--chart-grid)"
                  strokeWidth={1}
                />
                <text
                  x={margin.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fill="var(--text-muted)"
                  fontSize={11}
                  fontFamily="var(--font-mono)"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {tick}°
                </text>
              </g>
            )
          })}

          {/* Signature Origin divider separating Observed 24h vs LSTM Forecast 24h */}
          {originX !== null && (
            <g>
              <line
                x1={Math.round(originX) + 0.5}
                y1={margin.top - 8}
                x2={Math.round(originX) + 0.5}
                y2={margin.top + plotHeight}
                stroke="var(--accent-primary-border)"
                strokeWidth={1}
              />
              <text
                x={Math.max(margin.left + 4, originX - 8)}
                y={margin.top - 12}
                textAnchor="end"
                fill="var(--text-muted)"
                fontSize={11}
                fontFamily="var(--font-mono)"
              >
                {width < 480 ? 'Observed' : 'Observed 24h'}
              </text>
              <text
                x={originX + 8}
                y={margin.top - 12}
                textAnchor="start"
                fill="var(--accent-primary)"
                fontSize={11}
                fontFamily="var(--font-mono)"
              >
                {width < 480 ? 'Forecast' : 'LSTM forecast 24h'}
              </text>
            </g>
          )}

          {/* X-axis cadence labels */}
          {xTickIndices.map((idx) => {
            const pt = timeline[idx]
            if (!pt) return null
            const x = xForIndex(idx)
            const isOrigin = pt.offsetLabel === 'Origin'
            return (
              <g key={idx}>
                <line
                  x1={Math.round(x) + 0.5}
                  y1={margin.top + plotHeight}
                  x2={Math.round(x) + 0.5}
                  y2={margin.top + plotHeight + 4}
                  stroke="var(--border-hairline)"
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={margin.top + plotHeight + 18}
                  textAnchor="middle"
                  fill={isOrigin ? 'var(--text-primary)' : 'var(--text-muted)'}
                  fontSize={11}
                  fontWeight={isOrigin ? 500 : 400}
                  fontFamily="var(--font-mono)"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {pt.offsetLabel}
                </text>
                {width >= 540 && (
                  <text
                    x={x}
                    y={margin.top + plotHeight + 33}
                    textAnchor="middle"
                    fill="var(--text-muted)"
                    fontSize={10}
                    fontFamily="var(--font-mono)"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {pt.timeLabel}
                  </text>
                )}
              </g>
            )
          })}

          {/* Haldwani series */}
          {showHaldwani && haldwaniObserved.length > 1 && (
            <path
              d={buildSmoothPath(haldwaniObserved)}
              fill="none"
              stroke="var(--accent-haldwani)"
              strokeWidth={1.75}
              strokeOpacity={0.6}
              strokeDasharray="4 4"
              strokeLinecap="round"
            />
          )}
          {showHaldwani && haldwaniBridge && (
            <line
              x1={haldwaniBridge[0].x}
              y1={haldwaniBridge[0].y}
              x2={haldwaniBridge[1].x}
              y2={haldwaniBridge[1].y}
              stroke="var(--accent-haldwani)"
              strokeWidth={1.5}
              strokeOpacity={0.45}
              strokeDasharray="2 3"
            />
          )}
          {showHaldwani && haldwaniForecast.length > 1 && (
            <path
              d={buildSmoothPath(haldwaniForecast)}
              fill="none"
              stroke="var(--accent-haldwani)"
              strokeWidth={2}
              strokeLinecap="round"
            />
          )}

          {/* Delhi series */}
          {showDelhi && delhiObserved.length > 1 && (
            <path
              d={buildSmoothPath(delhiObserved)}
              fill="none"
              stroke="var(--accent-delhi)"
              strokeWidth={1.75}
              strokeOpacity={0.6}
              strokeDasharray="4 4"
              strokeLinecap="round"
            />
          )}
          {showDelhi && delhiBridge && (
            <line
              x1={delhiBridge[0].x}
              y1={delhiBridge[0].y}
              x2={delhiBridge[1].x}
              y2={delhiBridge[1].y}
              stroke="var(--accent-delhi)"
              strokeWidth={1.5}
              strokeOpacity={0.45}
              strokeDasharray="2 3"
            />
          )}
          {showDelhi && delhiForecast.length > 1 && (
            <path
              d={buildSmoothPath(delhiForecast)}
              fill="none"
              stroke="var(--accent-delhi)"
              strokeWidth={2}
              strokeLinecap="round"
            />
          )}

          {/* Active crosshair & point markers */}
          {activePoint && safeActiveIdx !== null && (
            <g>
              <line
                x1={Math.round(xForIndex(safeActiveIdx)) + 0.5}
                y1={margin.top}
                x2={Math.round(xForIndex(safeActiveIdx)) + 0.5}
                y2={margin.top + plotHeight}
                stroke="var(--border-strong)"
                strokeWidth={1}
              />
              {showHaldwani && typeof activePoint.haldwani === 'number' && (
                <circle
                  cx={xForIndex(safeActiveIdx)}
                  cy={yForTemp(activePoint.haldwani)}
                  r={4.5}
                  fill="var(--bg-dot-fill)"
                  stroke="var(--accent-haldwani)"
                  strokeWidth={2}
                />
              )}
              {showDelhi && typeof activePoint.delhi === 'number' && (
                <circle
                  cx={xForIndex(safeActiveIdx)}
                  cy={yForTemp(activePoint.delhi)}
                  r={4.5}
                  fill="var(--bg-dot-fill)"
                  stroke="var(--accent-delhi)"
                  strokeWidth={2}
                />
              )}
            </g>
          )}

          {/* Interactive pointer surface */}
          <rect
            x={margin.left}
            y={margin.top}
            width={plotWidth}
            height={plotHeight}
            fill="transparent"
            className="cursor-crosshair"
            onPointerMove={handlePointerMove}
            onPointerDown={handlePointerMove}
          />
        </svg>
      </div>
    </section>
  )
}
