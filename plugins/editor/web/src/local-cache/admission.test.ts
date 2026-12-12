import { describe, expect, it } from 'vitest'
import { admission, ON_DEMAND_MAX_SHARE, ON_DEMAND_MIN_BYTES, spanSeconds, usedShare } from './admission'

describe('本地缓存的准入', () => {
  it('门槛是 16 MB 和 25%', () => {
    expect(ON_DEMAND_MIN_BYTES).toBe(16 * 1024 * 1024)
    expect(ON_DEMAND_MAX_SHARE).toBe(0.25)
  })

  it('大于 16 MB 且用到不到 25% 的按需读，边界上的照常存', () => {
    expect(admission(0.016, 57_600_000)).toBe('on-demand')
    expect(admission(0.2499, ON_DEMAND_MIN_BYTES + 1)).toBe('on-demand')
    expect(admission(0.25, ON_DEMAND_MIN_BYTES + 1)).toBe('store')
    expect(admission(0.2499, ON_DEMAND_MIN_BYTES)).toBe('store')
    expect(admission(0, ON_DEMAND_MIN_BYTES + 1)).toBe('on-demand')
  })

  it('用到 25% 以上或没有时长的不用先取大小', () => {
    expect(admission(0.25, undefined)).toBe('store')
    expect(admission(3, undefined)).toBe('store')
    expect(admission(null, undefined)).toBe('store')
  })

  it('比例小或还不知道时先取大小；大小拿不到的照常存', () => {
    expect(admission(0.1, undefined)).toBe('measure')
    expect(admission(undefined, undefined)).toBe('measure')
    expect(admission(0.1, null)).toBe('store')
    expect(admission(undefined, 100)).toBe('store')
  })

  it('比例还不知道、文件又大时先等着', () => {
    expect(admission(undefined, ON_DEMAND_MIN_BYTES + 1)).toBe('wait')
  })

  it('用到的比例 = 片段时长之和 ÷ 素材时长', () => {
    expect(usedShare(6.5, 417)).toBeCloseTo(0.0156)
    expect(usedShare(6.5, undefined)).toBeUndefined()
    expect(usedShare(6.5, null)).toBeNull()
    expect(usedShare(6.5, 0)).toBeNull()
    expect(usedShare(undefined, 417)).toBeNull()
    expect(
      spanSeconds(
        [
          { from: 0, to: 30 },
          { from: 60, to: 75 },
        ],
        30,
      ),
    ).toBe(1.5)
    expect(spanSeconds([{ from: 0, to: 30 }], 0)).toBeUndefined()
  })
})
