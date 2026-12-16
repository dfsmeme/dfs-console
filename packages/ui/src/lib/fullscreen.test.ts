import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blurryInFullscreen, stageClicker } from './fullscreen'

describe('blurryInFullscreen', () => {
  it('压缩版比原片窄、屏幕也比压缩版宽时算发虚', () => {
    expect(blurryInFullscreen(true, 1280, 3840, 1920)).toBe(true)
  })

  it('不在全屏、原片不比压缩版宽、屏幕不比压缩版宽时不算', () => {
    expect(blurryInFullscreen(false, 1280, 3840, 1920)).toBe(false)
    expect(blurryInFullscreen(true, 1280, 1280, 1920)).toBe(false)
    expect(blurryInFullscreen(true, 1280, 3840, 1280)).toBe(false)
  })

  it('宽度不知道时不算', () => {
    expect(blurryInFullscreen(true, null, 3840, 1920)).toBe(false)
    expect(blurryInFullscreen(true, 1280, null, 1920)).toBe(false)
  })
})

describe('stageClicker', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  function setup(double = true) {
    const calls: string[] = []
    const clicker = stageClicker<{ detail: number; id: string }>(
      (event) => calls.push(`play:${event.id}`),
      () => calls.push('fullscreen'),
      () => double,
    )
    return { calls, clicker }
  }

  it('单击等一会儿再播放暂停，带上这次点击', () => {
    const { calls, clicker } = setup()
    clicker.click({ detail: 1, id: 'a' })
    expect(calls).toEqual([])
    vi.advanceTimersByTime(300)
    expect(calls).toEqual(['play:a'])
  })

  it('双击只切全屏，不播放暂停', () => {
    const { calls, clicker } = setup()
    clicker.click({ detail: 1, id: 'a' })
    clicker.click({ detail: 2, id: 'b' })
    vi.advanceTimersByTime(300)
    expect(calls).toEqual(['fullscreen'])
  })

  it('不认双击时（选择模式、不支持全屏）每次点击马上播放暂停', () => {
    const { calls, clicker } = setup(false)
    clicker.click({ detail: 1, id: 'a' })
    clicker.click({ detail: 2, id: 'b' })
    expect(calls).toEqual(['play:a', 'play:b'])
  })

  it('取消后等着的单击不再触发', () => {
    const { calls, clicker } = setup()
    clicker.click({ detail: 1, id: 'a' })
    clicker.cancel()
    vi.advanceTimersByTime(300)
    expect(calls).toEqual([])
  })
})
