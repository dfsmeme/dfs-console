import { copyOf, formatDateTime, formatTime } from '@dfs/contracts'
import { formatCopy } from '../copy/lib/format'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export function formatRelative(time: number, now = Date.now()) {
  const diff = Math.max(0, now - time)
  if (diff < MINUTE) return copyOf(formatCopy).justNow
  if (diff < HOUR) return copyOf(formatCopy).minutesAgo(Math.floor(diff / MINUTE))
  if (diff < DAY) return copyOf(formatCopy).hoursAgo(Math.floor(diff / HOUR))
  if (diff < 30 * DAY) return copyOf(formatCopy).daysAgo(Math.floor(diff / DAY))
  return formatDate(time)
}

export function formatListTime(time: number, now = Date.now()) {
  const copy = copyOf(formatCopy)
  const diff = Math.max(0, now - time)
  if (diff < MINUTE) return copy.nowShort
  if (diff < HOUR) return copy.minutesShort(Math.floor(diff / MINUTE))
  if (diff < DAY) return copy.hoursShort(Math.floor(diff / HOUR))
  if (diff < 30 * DAY) return copy.daysShort(Math.floor(diff / DAY))
  const sameYear = new Date(time).getFullYear() === new Date(now).getFullYear()
  return formatDateTime(
    time,
    undefined,
    sameYear ? { month: 'numeric', day: 'numeric' } : { year: 'numeric', month: 'numeric' },
  )
}

export function formatDate(time: number) {
  return formatDateTime(time, undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function dayStart(time: number) {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

export function formatUpcoming(time: number, now = Date.now()) {
  const days = Math.round((dayStart(time) - dayStart(now)) / DAY)
  if (days <= 0) return formatTime(time)
  if (days === 1) return copyOf(formatCopy).tomorrowAt(formatTime(time))
  return formatDateTime(time, undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
