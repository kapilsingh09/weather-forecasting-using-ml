export function formatTemp(value, withUnit = true) {
  if (typeof value !== 'number' || Number.isNaN(value)) return '—'
  const rounded = value.toFixed(1)
  return withUnit ? `${rounded} °C` : `${rounded}°`
}

export function formatDelta(value) {
  if (typeof value !== 'number' || Number.isNaN(value)) return '—'
  const sign = value > 0.05 ? '+' : value < -0.05 ? '-' : ''
  return `${sign}${Math.abs(value).toFixed(1)} °C`
}

export function formatCoord(value, posLabel, negLabel) {
  if (typeof value !== 'number' || Number.isNaN(value)) return '—'
  const hemisphere = value >= 0 ? posLabel : negLabel
  return `${Math.abs(value).toFixed(2)}° ${hemisphere}`
}

export function formatLocalTime(isoString, timeZone = 'Asia/Kolkata') {
  if (!isoString) return '—'
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

export function formatLocalDateTime(isoString, timeZone = 'Asia/Kolkata') {
  if (!isoString) return '—'
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

export function formatUtcOffset(offsetSeconds) {
  if (typeof offsetSeconds !== 'number' || Number.isNaN(offsetSeconds)) {
    return 'UTC+05:30'
  }
  const sign = offsetSeconds >= 0 ? '+' : '-'
  const abs = Math.abs(offsetSeconds)
  const hours = String(Math.floor(abs / 3600)).padStart(2, '0')
  const mins = String(Math.floor((abs % 3600) / 60)).padStart(2, '0')
  return `UTC${sign}${hours}:${mins}`
}

export function computeStationSummary(payload) {
  if (!payload) return null

  const inputs = Array.isArray(payload.generated_input_temperatures)
    ? payload.generated_input_temperatures
    : []
  const forecasts = Array.isArray(payload.forecast) ? payload.forecast : []
  const forecastTemps = forecasts.map((item) => item.temperature)

  const originTemp =
    inputs.length > 0
      ? inputs[inputs.length - 1]
      : payload.current_conditions?.temperature_2m ?? null

  const peakForecast =
    forecastTemps.length > 0 ? Math.max(...forecastTemps) : null
  const lowForecast =
    forecastTemps.length > 0 ? Math.min(...forecastTemps) : null

  const peakItem =
    forecasts.find((item) => item.temperature === peakForecast) || null
  const lowItem =
    forecasts.find((item) => item.temperature === lowForecast) || null

  const finalTemp =
    forecastTemps.length > 0 ? forecastTemps[forecastTemps.length - 1] : null
  const netShift =
    originTemp !== null && finalTemp !== null ? finalTemp - originTemp : null

  const inputAvg =
    inputs.length > 0
      ? inputs.reduce((acc, v) => acc + v, 0) / inputs.length
      : null
  const forecastAvg =
    forecastTemps.length > 0
      ? forecastTemps.reduce((acc, v) => acc + v, 0) / forecastTemps.length
      : null

  return {
    originTemp,
    finalTemp,
    netShift,
    peakForecast,
    lowForecast,
    peakItem,
    lowItem,
    inputAvg,
    forecastAvg,
  }
}

export function buildTimeline(delhiPayload, haldwaniPayload) {
  if (!delhiPayload && !haldwaniPayload) return []

  const reference = delhiPayload || haldwaniPayload
  const timeZone = reference.timezone || 'Asia/Kolkata'

  const delhiInputs = delhiPayload?.generated_input_temperatures || []
  const haldwaniInputs = haldwaniPayload?.generated_input_temperatures || []
  const delhiForecast = delhiPayload?.forecast || []
  const haldwaniForecast = haldwaniPayload?.forecast || []

  const inputTimestamps = reference.input_timestamps || []
  const points = []

  const inputCount = Math.max(delhiInputs.length, haldwaniInputs.length)
  for (let i = 0; i < inputCount; i += 1) {
    const offset = i - (inputCount - 1) // -23 .. 0
    const iso = inputTimestamps[i] || null
    points.push({
      index: i,
      phase: 'observed',
      offsetLabel: offset === 0 ? 'Origin' : `${offset}h`,
      shortLabel: offset === 0 ? '0h' : `${offset}h`,
      timestamp: iso,
      timeLabel: formatLocalTime(iso, timeZone),
      dateTimeLabel: formatLocalDateTime(iso, timeZone),
      delhi: typeof delhiInputs[i] === 'number' ? delhiInputs[i] : null,
      haldwani: typeof haldwaniInputs[i] === 'number' ? haldwaniInputs[i] : null,
    })
  }

  const forecastCount = Math.max(delhiForecast.length, haldwaniForecast.length)
  for (let i = 0; i < forecastCount; i += 1) {
    const dItem = delhiForecast[i]
    const hItem = haldwaniForecast[i]
    const hour = dItem?.hour ?? hItem?.hour ?? i + 1
    const iso = dItem?.timestamp || hItem?.timestamp || null
    points.push({
      index: inputCount + i,
      phase: 'forecast',
      offsetLabel: `+${hour}h`,
      shortLabel: `+${hour}h`,
      timestamp: iso,
      timeLabel: formatLocalTime(iso, timeZone),
      dateTimeLabel: formatLocalDateTime(iso, timeZone),
      delhi: typeof dItem?.temperature === 'number' ? dItem.temperature : null,
      haldwani: typeof hItem?.temperature === 'number' ? hItem.temperature : null,
    })
  }

  return points
}
