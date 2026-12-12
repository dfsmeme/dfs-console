import { ambientLanguage, formatDateTime } from '@dfs/contracts'

export function clock(at: number, now = Date.now()) {
  if (!at) return ''
  const date = new Date(at)
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  if (new Date(now).toDateString() === date.toDateString()) return time
  if (ambientLanguage() === 'en') return `${formatDateTime(date, 'en', { month: 'short', day: 'numeric' })} ${time}`
  return `${date.getMonth() + 1} \u6708 ${date.getDate()} \u65e5 ${time}`
}
