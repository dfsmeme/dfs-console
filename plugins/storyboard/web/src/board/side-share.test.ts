import { describe, expect, it } from 'vitest'
import { clampShare, DEFAULT_SHARE, shareOf } from './side-share'

describe('右边一栏的宽度', () => {
  it('没记过或记坏了按一半', () => {
    expect([shareOf(null), shareOf(''), shareOf('abc'), shareOf('0'), shareOf('1.2')]).toEqual([
      DEFAULT_SHARE,
      DEFAULT_SHARE,
      DEFAULT_SHARE,
      DEFAULT_SHARE,
      DEFAULT_SHARE,
    ])
    expect(shareOf('0.62')).toBe(0.62)
  })

  it('拖不过两边最窄的限度', () => {
    expect(clampShare(500, 1000, 16)).toBe(0.5)
    expect(clampShare(100, 1000, 16)).toBe(0.32)
    expect(clampShare(990, 1000, 16)).toBe(0.72)
  })
})
