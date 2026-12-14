import { useState } from 'react'
import { formatDelta, formatTemp } from '../lib/formatters'

export function HourlySequenceTable({
  timeline,
  activeIndex,
  onActiveIndexChange,
  viewMode,
}) {
  const [phaseFilter, setPhaseFilter] = useState('forecast')

  const rows = timeline.filter((item) => item.phase === phaseFilter)

  const showDelhi = viewMode === 'compare' || viewMode === 'delhi'
  const showHaldwani = viewMode === 'compare' || viewMode === 'haldwani'

  return (
    <section
      aria-label="Hourly temperature sequence"
      className="glass-surface flex h-full flex-col rounded-[16px] p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
        <div>
          <h2 className="text-[16px] font-medium leading-6 text-[var(--text-primary)]">
            Hourly sequence
          </h2>
          <p className="mt-1 text-[12px] text-[var(--text-primary)] opacity-70">
            {phaseFilter === 'forecast'
              ? '24-hour LSTM output horizon'
              : '24-hour Open-Meteo input window'}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Sequence phase"
          className="inline-flex rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-inset)] p-1"
        >
          {[
            { id: 'forecast', label: 'Forecast' },
            { id: 'observed', label: 'Observed' },
          ].map((tab) => {
            const active = phaseFilter === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setPhaseFilter(tab.id)}
                className={`h-7 rounded-[6px] px-3 text-[12px] font-medium transition-[background-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)] ${
                  active
                    ? 'bg-[var(--bg-raised)] text-[var(--accent-primary)] shadow-[inset_0_1px_0_rgba(125,211,252,0.12)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                {tab.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* Column headers */}
      <div className="mt-3 grid grid-cols-[56px_52px_1fr_1fr_68px] items-center gap-2 border-b border-[var(--border-subtle)] px-2 pb-2 text-[12px] text-[var(--text-muted)]">
        <span>Step</span>
        <span>IST</span>
        <span className="text-right">Delhi</span>
        <span className="text-right">Haldwani</span>
        <span className="text-right">Delta</span>
      </div>

      {/* Scrollable rows aligned on 36px height */}
      <div className="observatory-scroll mt-1 max-h-[348px] flex-1 overflow-y-auto pr-1">
        {rows.length === 0 ? (
          <div className="flex h-32 items-center justify-center text-[13px] text-[var(--text-muted)]">
            No hourly records loaded
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {rows.map((row) => {
              const isSelected = row.index === activeIndex
              const spread =
                typeof row.haldwani === 'number' && typeof row.delhi === 'number'
                  ? row.haldwani - row.delhi
                  : null

              return (
                <button
                  key={`${row.phase}-${row.index}`}
                  type="button"
                  onMouseEnter={() => onActiveIndexChange(row.index)}
                  onFocus={() => onActiveIndexChange(row.index)}
                  onClick={() => onActiveIndexChange(row.index)}
                  className={`grid h-9 w-full grid-cols-[56px_52px_1fr_1fr_68px] items-center gap-2 rounded-[8px] px-2 text-left font-mono-tabular text-[12px] transition-[background-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent-primary)] ${
                    isSelected
                      ? 'bg-[var(--bg-raised)] text-[var(--text-primary)] shadow-[inset_0_1px_0_rgba(125,211,252,0.12)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <span
                    className={
                      row.offsetLabel === 'Origin' || isSelected
                        ? 'font-medium text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)]'
                    }
                  >
                    {row.offsetLabel}
                  </span>
                  <span className="text-[var(--text-secondary)]">{row.timeLabel}</span>
                  <span
                    className={`text-right ${
                      showDelhi ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] opacity-50'
                    }`}
                  >
                    {formatTemp(row.delhi, false)}
                  </span>
                  <span
                    className={`text-right ${
                      showHaldwani ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)] opacity-50'
                    }`}
                  >
                    {formatTemp(row.haldwani, false)}
                  </span>
                  <span className="text-right text-[var(--text-muted)]">
                    {spread !== null ? formatDelta(spread).replace(' °C', '°') : '—'}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
