import { formatBytes } from '../../../shared/bytes'

export { formatBytes }

export function formatDuration(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds)) return null
  const total = Math.max(0, Math.round(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  const mm = hours ? String(minutes).padStart(2, '0') : String(minutes)
  return `${hours ? `${hours}:` : ''}${mm}:${String(rest).padStart(2, '0')}`
}

export function formatResolution(width: number | null, height: number | null) {
  return width && height ? `${width}×${height}` : null
}

export function formatDate(time: number) {
  const date = new Date(time)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function formatDay(time: number, now = Date.now()) {
  const date = new Date(time)
  if (date.getFullYear() !== new Date(now).getFullYear()) return formatDate(time).slice(0, 10)
  return formatDate(time).slice(5, 10)
}

export function formatSpeed(bytesPerSecond: number) {
  return `${formatBytes(bytesPerSecond)}/s`
}

export function formatPercent(fraction: number) {
  return `${Math.floor(Math.max(0, Math.min(1, fraction)) * 100)}%`
}
