import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { throttle } from './throttle.ts'

describe('throttle', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('第一次马上跑，间隔内的合成一次在间隔结束时跑', () => {
    const run = vi.fn()
    const throttled = throttle(run, 100)
    throttled.call()
    throttled.call()
    throttled.call()
    expect(run).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(100)
    expect(run).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(100)
    expect(run).toHaveBeenCalledTimes(2)
    throttled.call()
    expect(run).toHaveBeenCalledTimes(3)
  })

  it('间隔为 0 时每次都马上跑；取消后不再补跑', () => {
    const run = vi.fn()
    throttle(run, 0).call()
    expect(run).toHaveBeenCalledTimes(1)
    const throttled = throttle(run, 100)
    throttled.call()
    throttled.call()
    throttled.cancel()
    vi.advanceTimersByTime(500)
    expect(run).toHaveBeenCalledTimes(2)
  })
})
