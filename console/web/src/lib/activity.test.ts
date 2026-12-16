import { describe, expect, it } from 'vitest'
import { activityThrottle } from './activity'

describe('页面里有人操作时告诉主机', () => {
  it('第一次马上报，之后一分钟最多报一次', () => {
    let now = 0
    let sent = 0
    const ping = activityThrottle(
      () => sent++,
      60_000,
      () => now,
    )
    ping()
    ping()
    expect(sent).toBe(1)
    now = 59_999
    ping()
    expect(sent).toBe(1)
    now = 60_000
    ping()
    expect(sent).toBe(2)
  })
})
