import { describe, expect, it } from 'vitest'
import { formatDate, formatDay } from './format'

describe('formatDay', () => {
  const now = new Date(2026, 10, 22, 12, 0).getTime()

  it('今年的只写月日', () => {
    expect(formatDay(new Date(2026, 0, 5, 9, 7).getTime(), now)).toBe('01-05')
  })

  it('往年的写年月日', () => {
    const time = new Date(2025, 11, 31, 23, 59).getTime()
    expect(formatDay(time, now)).toBe('2025-12-31')
    expect(formatDate(time)).toBe('2025-12-31 23:59')
  })
})
