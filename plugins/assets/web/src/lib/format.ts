import { formatBytes } from '../../../shared/bytes'

export { formatDuration, formatResolution } from '../../../shared/media-format'
export { formatBytes }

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
