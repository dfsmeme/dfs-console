import { describe, expect, it } from 'vitest'
import { firstNewTrack, rulerLabelParts, textWidth } from './labels'

describe('textWidth', () => {
  it('中文字比字母宽', () => {
    expect(textWidth('场')).toBeGreaterThan(textWidth('C'))
    expect(textWidth('C11')).toBeCloseTo(24)
  })
})

describe('rulerLabelParts', () => {
  it('窄于 14px 的条什么字都不写', () => {
    expect(rulerLabelParts(12, 'A', '', false)).toEqual({ id: false, name: false, loop: false, compact: true })
  })

  it('窄于 32px 的条居中写 ID，字不变小', () => {
    expect(rulerLabelParts(20, 'C1', '开场', false)).toEqual({ id: true, name: false, loop: false, compact: true })
    expect(rulerLabelParts(19, 'E5', null, false).id).toBe(true)
    expect(rulerLabelParts(18, 'E5', null, false).id).toBe(false)
    expect(rulerLabelParts(27, 'C12', null, false).id).toBe(true)
  })

  it('放不下整个 ID 时不写半截', () => {
    expect(rulerLabelParts(26, 'C11', '开场', false).id).toBe(false)
    expect(rulerLabelParts(27, 'C11', '开场', false).id).toBe(true)
    expect(rulerLabelParts(32, 'C11', '开场', false)).toEqual({ id: true, name: false, loop: false, compact: false })
  })

  it('ID 之外还要留够 40px 才写名字', () => {
    expect(rulerLabelParts(60, 'C5', '上千部爆款训练', false)).toEqual({
      id: true,
      name: false,
      loop: false,
      compact: false,
    })
    expect(rulerLabelParts(80, 'C5', '上千部爆款训练', false)).toEqual({
      id: true,
      name: true,
      loop: false,
      compact: false,
    })
  })

  it('没有名字时不写名字', () => {
    expect(rulerLabelParts(200, 'C5', '', false).name).toBe(false)
  })

  it('循环的条先保证循环标记', () => {
    expect(rulerLabelParts(20, 'C1', '', true)).toEqual({ id: false, name: false, loop: true, compact: true })
    expect(rulerLabelParts(32, 'C11', '', true)).toEqual({ id: false, name: false, loop: true, compact: false })
    expect(rulerLabelParts(48, 'C11', '', true)).toEqual({ id: true, name: false, loop: true, compact: false })
  })
})

describe('firstNewTrack', () => {
  it('找第一条原来没有的轨道', () => {
    const before = new Set(['voice', 'video-1', 'audio-1'])
    expect(firstNewTrack(before, [{ id: 'voice' }, { id: 'video-1' }, { id: 'audio-1' }, { id: 'image-1' }])).toBe(3)
  })

  it('没有新轨道时返回 null', () => {
    expect(firstNewTrack(new Set(['a']), [{ id: 'a' }])).toBeNull()
  })
})
