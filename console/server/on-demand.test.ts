import type { IdleReason } from '@dfs/contracts/desktop'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { countActivity, OnDemand } from './on-demand.ts'

function setUp(on = true) {
  const state = { reasons: [] as IdleReason[], watched: false, resident: false }
  const release = vi.fn(async () => true)
  const onDemand = new OnDemand({
    on,
    idle: async () => state.reasons,
    watched: () => state.watched,
    resident: async () => state.resident,
    release,
    checkMs: 1000,
  })
  return { state, release, onDemand }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('按需起的服务空闲后退出', () => {
  it('有页面、在出片或刚用过、登录自启时都留着，都没有才退', async () => {
    const { state, release, onDemand } = setUp()
    state.watched = true
    expect(await onDemand.check()).toBe(false)
    state.watched = false
    for (const reason of ['render', 'upload', 'activity'] as const) {
      state.reasons = [reason]
      expect(await onDemand.check()).toBe(false)
    }
    state.reasons = []
    state.resident = true
    expect(await onDemand.check()).toBe(false)
    state.resident = false
    expect(release).not.toHaveBeenCalled()
    expect(await onDemand.check()).toBe(true)
    onDemand.stop()
  })

  it('用户自己起的不退；交给后台后才开始看', async () => {
    vi.useFakeTimers()
    const { release, onDemand } = setUp(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(release).not.toHaveBeenCalled()
    onDemand.set(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(release).toHaveBeenCalledOnce()
    onDemand.set(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(release).toHaveBeenCalledOnce()
  })

  it('经控制通道的调用算活动，出错也收尾', async () => {
    const done = vi.fn()
    const actions = countActivity(
      {
        read: () => 1,
        fail: () => {
          throw new Error('x')
        },
      },
      { beginWrite: () => done },
    )
    const signal = new AbortController().signal
    expect(await actions.read?.(null, signal)).toBe(1)
    await expect(actions.fail?.(null, signal)).rejects.toThrow('x')
    expect(done).toHaveBeenCalledTimes(2)
  })
})
