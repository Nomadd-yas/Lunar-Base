export function formatPercent(value) {
  if (value == null) return '--'
  return `${value.toFixed(1)}%`
}

export function formatDays(value) {
  if (value == null) return '--'
  return `${value.toFixed(1)} d`
}

export function formatLiters(value) {
  if (value == null) return '--'
  return `${value.toFixed(0)} L`
}

export function formatKw(value) {
  if (value == null) return '--'
  return `${value.toFixed(2)} kW`
}

export function formatTemp(value) {
  if (value == null) return '--'
  return `${value.toFixed(1)} °C`
}

export function formatRadiation(value) {
  if (value == null) return '--'
  return `${value.toFixed(1)} μSv/h`
}

export function formatSimTime(seconds) {
  if (seconds == null) return '--:--:--'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}
