import { describe, expect, it } from 'vitest'
import { firstNewTrack, floatingRulerLabel, rulerLabelParts, textWidth, uncoveredSlice } from './labels'

describe('textWidth', () => {
  it('中文字比字母宽', () => {
    expect(textWidth('场')).toBeGreaterThan(textWidth('C'))
    expect(textWidth('C11')).toBeCloseTo(19.5)
  })
})

describe('rulerLabelParts', () => {
  it('窄于 14px 的条什么字都不写', () => {
    expect(rulerLabelParts(12, 'A', '', false)).toEqual({ id: false, name: false, loop: false, compact: true })
  })

  it('18px 左右的窄条用小一号的字写 ID', () => {
    expect(rulerLabelParts(18, 'C1', '开场', false)).toEqual({ id: true, name: false, loop: false, compact: true })
    expect(rulerLabelParts(16, 'E5', null, false).id).toBe(true)
    expect(rulerLabelParts(22, 'C12', null, false).id).toBe(true)
  })

  it('放不下整个 ID 时不写半截', () => {
    expect(rulerLabelParts(19, 'C11', '开场', false).id).toBe(false)
    expect(rulerLabelParts(21, 'C11', '开场', false).id).toBe(true)
    expect(rulerLabelParts(30, 'C11', '开场', false)).toEqual({ id: true, name: false, loop: false, compact: false })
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
    expect(rulerLabelParts(28, 'C11', '', true)).toEqual({ id: false, name: false, loop: true, compact: false })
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

describe('当前这条分镜的浮动名字', () => {
  const segment = { id: 'C5', name: '上千部短剧', marked: false }
  const wide = 800

  it('块里连编号都写不下时，在当前这条分镜上浮一个写着编号和名字的牌子，居中对着这一条', () => {
    const parts = rulerLabelParts(12, segment.id, segment.name, false)
    const label = floatingRulerLabel(parts, segment, { left: 300, width: 12 }, 1000, wide)
    const width = Math.round(textWidth('C5') + 4 + textWidth('上千部短剧') + 14)
    expect(label).toEqual({ left: Math.round(306 - width / 2), width, name: '上千部短剧' })
  })

  it('名字只写前 6 个字，靠近两头时不出去', () => {
    const parts = rulerLabelParts(10, 'F', '成片（第 1 集高光节选 38 秒）很长很长的名字', false)
    const named = { id: 'F', name: '成片（第 1 集高光节选 38 秒）很长很长的名字', marked: false }
    const width = Math.round(textWidth('F') + 4 + textWidth('成片（第 1…') + 14)
    expect(floatingRulerLabel(parts, named, { left: 995, width: 5 }, 1000, wide)).toEqual({
      left: 1000 - width,
      width,
      name: '成片（第 1…',
    })
    expect(floatingRulerLabel(parts, named, { left: 0, width: 5 }, 1000, wide)?.left).toBe(0)
  })

  it('时间线窄于 480px 时只写编号，牌子短到只盖住旁边一两条', () => {
    const parts = rulerLabelParts(9, 'A0', '冷开场：《普通人》', false)
    const label = floatingRulerLabel(
      parts,
      { id: 'A0', name: '冷开场：《普通人》', marked: false },
      { left: 0, width: 9 },
      335,
      335,
    )
    expect(label).toEqual({ left: 0, width: Math.round(textWidth('A0') + 14), name: null })
    expect(label?.width).toBeLessThan(30)
    expect(
      floatingRulerLabel(
        parts,
        { id: 'A0', name: '冷开场：《普通人》', marked: false },
        { left: 0, width: 9 },
        479,
        479,
      )?.name,
    ).toBeNull()
    expect(
      floatingRulerLabel(
        parts,
        { id: 'A0', name: '冷开场：《普通人》', marked: false },
        { left: 0, width: 9 },
        480,
        480,
      )?.name,
    ).toBe('冷开场：《普…')
  })

  it('这一条看过时前面多一个状态点，牌子跟着宽 10px', () => {
    const parts = rulerLabelParts(12, segment.id, segment.name, false)
    const plain = floatingRulerLabel(parts, segment, { left: 300, width: 12 }, 1000, wide)
    const marked = floatingRulerLabel(parts, { ...segment, marked: true }, { left: 300, width: 12 }, 1000, wide)
    expect((marked?.width ?? 0) - (plain?.width ?? 0)).toBe(10)
  })

  it('编号很长时最宽 132px', () => {
    const id = 'SCENE-0000000000000000'
    const label = floatingRulerLabel(
      rulerLabelParts(10, id, '开场', false),
      { id, name: '开场', marked: false },
      { left: 0, width: 5 },
      1000,
      wide,
    )
    expect(label?.width).toBe(132)
  })

  it('块里已经写着编号和名字，或者写着编号、这一条没有名字时不浮', () => {
    expect(
      floatingRulerLabel(rulerLabelParts(200, 'C5', '上千部短剧', false), segment, { left: 0, width: 200 }, 1000, wide),
    ).toBeNull()
    expect(
      floatingRulerLabel(
        rulerLabelParts(30, 'B', null, false),
        { id: 'B', name: null, marked: false },
        { left: 0, width: 30 },
        1000,
        wide,
      ),
    ).toBeNull()
  })

  it('块里写得下编号时不浮，免得盖住旁边写着编号的条', () => {
    const parts = rulerLabelParts(30, 'C11', '开场', false)
    expect(parts.id && !parts.name).toBe(true)
    expect(
      floatingRulerLabel(parts, { id: 'C11', name: '开场', marked: false }, { left: 100, width: 30 }, 1000, wide),
    ).toBeNull()
  })
})

describe('被浮动名字盖住的旁边的分镜', () => {
  const floating = { left: 100, width: 80 }

  it('不挨着牌子的条照常写', () => {
    expect(uncoveredSlice({ left: 20, width: 60 }, floating)).toBeNull()
    expect(uncoveredSlice({ left: 200, width: 40 }, floating)).toBeNull()
    expect(uncoveredSlice({ left: 20, width: 60 }, null)).toBeNull()
  })

  it('左边露出来的一截只在露出来的地方写，留 1px 的缝', () => {
    expect(uncoveredSlice({ left: 60, width: 60 }, floating)).toEqual({ start: 0, end: 39 })
  })

  it('右边露出来的一截从牌子右边 1px 开始写', () => {
    expect(uncoveredSlice({ left: 170, width: 60 }, floating)).toEqual({ start: 11, end: 60 })
  })

  it('整个被盖住时没有地方写', () => {
    const slice = uncoveredSlice({ left: 120, width: 20 }, floating)
    expect(slice && slice.end - slice.start).toBe(0)
    expect(rulerLabelParts(0, 'C4', null, false).id).toBe(false)
  })

  it('两头都露出来时写在宽的那一头', () => {
    expect(uncoveredSlice({ left: 90, width: 200 }, floating)).toEqual({ start: 91, end: 200 })
  })
})
