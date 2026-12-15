import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { panelSpans, shotTimeline } from '../../../shared/timeline'
import { lineMap } from './format'
import { panelLinks, panelOverlaps } from './panel-links'
import { jointsOf, nextOf, rhythmOf, sameMaterial, seatsOf } from './rhythm'
import { board, shot } from './testing'

vi.hoisted(() => {
  const page = Object.assign(new EventTarget(), { location: new URL('http://localhost/') })
  Object.assign(page, { parent: page })
  Object.assign(globalThis, { window: page })
})

const { groupCard, referred } = await import('./refer')
const { RhythmBar } = await import('./rhythm-bar')

const ref = (name: string) => ({ ref: name, label: name, missing: null })

function film() {
  const state = board()
  state.shots = [
    shot('s1', 1, ['l1'], ['p1'], { voiceSeconds: 30, refs: [ref('asset:a')] }),
    shot('s2', 2, ['l2', 'l3'], ['p1', 'p2'], { voiceSeconds: 28, panelSeconds: [7, 21] }),
    shot('s3', 3, ['l3'], ['p2'], { voiceSeconds: 10, startText: '三', refs: [ref('asset:a'), ref('asset:a')] }),
    shot('s4', 4, [], ['p2'], { seconds: null, refs: [ref('asset:b')] }),
  ]
  state.motions = []
  state.seams = [
    { after: 's1', before: 's2', motions: ['m1'], relay: { kind: 'linked', names: ['卡', '框'] } },
    { after: 's2', before: 's3', motions: ['m1'], relay: { kind: 'unrelayed', names: [] } },
    { after: 's3', before: 's4', motions: [], relay: { kind: 'unmeasured', names: [] } },
  ]
  return state
}

function at<T>(list: readonly T[], index: number): T {
  const item = list[index]
  if (item === undefined) throw new Error(`没有第 ${index} 个`)
  return item
}

describe('镜头的起止和落在每个分镜的哪一段', () => {
  it('前面有估的，后面的起点也是估的；跨分镜的按每个分镜的口播分，量不出来时平分', () => {
    const state = film()
    state.shots.push(shot('s5', 5, [], ['p2'], { seconds: 2 }))
    const { shots, total, rough } = shotTimeline(state.shots)
    expect(shots.map((entry) => [entry.start, entry.estimated, entry.roughStart])).toEqual([
      [0, false, false],
      [30, false, false],
      [58, false, false],
      [68, true, false],
      [69.5, false, true],
    ])
    expect([total, rough]).toEqual([71.5, true])
    expect(panelSpans(at(shots, 1))).toEqual([
      { panel: 'p1', start: 30, end: 37 },
      { panel: 'p2', start: 37, end: 58 },
    ])
    const even = { ...at(shots, 1), shot: { panels: ['p1', 'p2'], panelSeconds: [0, 0] } }
    expect(panelSpans(even).map((span) => span.end)).toEqual([44, 58])
  })
})

describe('节奏条', () => {
  it('只画当前镜头开始的那一分钟，分镜开始的隔开，跨分镜的里面有一道', () => {
    const { shots, total } = shotTimeline(film().shots)
    const first = rhythmOf(shots, total, at(shots, 0), new Set(['s1', 's3']))
    expect([first.from, first.to, first.average, first.estimated]).toEqual([0, 60, 22.7, false])
    expect(first.cells.map((cell) => [cell.entry.shot.id, cell.opens, cell.cuts, cell.same])).toEqual([
      ['s1', true, [], true],
      ['s2', false, [0.25], false],
      ['s3', false, [], true],
    ])
    const last = rhythmOf(shots, total, at(shots, 3), new Set())
    expect([last.from, last.to, last.cells.length, last.estimated]).toEqual([60, 69.5, 1, true])
  })

  it('写在每个分镜里第几个，和前一个镜头怎么接；量不出来的不写', () => {
    const state = film()
    expect(seatsOf(state.shots, at(state.shots, 1))).toEqual([
      { panel: 'p1', at: 2, total: 2 },
      { panel: 'p2', at: 1, total: 3 },
    ])
    expect([0, 1, 2, 3].map((index) => jointsOf(state, index))).toEqual([
      [{ kind: 'first' }],
      [{ kind: 'linked', names: ['卡', '框'] }],
      [{ kind: 'sameLine' }, { kind: 'unrelayed' }],
      [{ kind: 'open' }],
    ])
    state.relayProblem = '没有 Chrome'
    expect([1, 2, 3].map((index) => jointsOf(state, index))).toEqual([[], [{ kind: 'sameLine' }], [{ kind: 'open' }]])
  })

  it('素材完全一样才算同素材，没用素材的不算，到最后一个再从头', () => {
    const { shots } = film()
    expect(sameMaterial(shots, at(shots, 0)).map(({ id }) => id)).toEqual(['s1', 's3'])
    expect(sameMaterial(shots, at(shots, 1))).toEqual([])
    expect(sameMaterial(shots, at(shots, 3))).toEqual([])
    expect([nextOf(['s1', 's3'], 's1'), nextOf(['s1', 's3'], 's3'), nextOf([], 's1')]).toEqual(['s3', 's1', null])
  })

  it('只有当前镜头在 Tab 的路上，估的带 ~', () => {
    const state = film()
    const { shots, total } = shotTimeline(state.shots)
    const html = renderToStaticMarkup(
      createElement(RhythmBar, { state, shots, total, current: at(shots, 3), onLocate: () => undefined }),
    )
    expect(html.match(/tabindex="0"/g)).toHaveLength(1)
    expect(html).toContain('P02 第 3/3 个')
    expect(html).toContain('没盖住')
    expect(html).toContain('01:00–01:10 · 1 个镜头 · 平均 ≈1.5 秒')
    expect(html).not.toContain('rhythm-same')
  })
})

describe('对应分镜', () => {
  it('列出全部，写重叠的起止、几秒和这一段说的话', () => {
    const state = film()
    const { shots } = shotTimeline(state.shots)
    const links = panelLinks(panelOverlaps(state, lineMap(state), [at(shots, 1)]))
    expect(links.map(({ code, title, range, seconds, text }) => [code, title, range, seconds, text])).toEqual([
      ['P01', '开场', '00:30–00:37', 7, '第二句，'],
      ['P02', '', '00:37–00:58', 21, '第三句。'],
    ])
    const loose = { ...at(shots, 3), shot: shot('s9', 9, [], []) }
    expect(panelOverlaps(state, lineMap(state), [loose])).toEqual([])
  })
})

describe('引用镜头', () => {
  it('一个镜头用原来的卡；几个合成一张，按镜头表的顺序，先后不同也是同一张', () => {
    const state = board()
    expect(groupCard(state, ['s2'])).toMatchObject({ first: 's2', title: 'S02 第二句，第三句。' })
    const group = groupCard(state, ['m1', 's2', 's1'])
    expect(group).toMatchObject({ first: 's1', title: '2 个镜头、1 条动效' })
    expect(group?.text).toContain('s1, s2')
    expect(group?.text).toContain('m1 (s1–s2)')
    expect(groupCard(state, ['s1', 'm1', 's2'])?.handoff).toBe(group?.handoff)
    expect(groupCard(state, ['m1'])).toMatchObject({ first: 's1', title: '1 条动效' })
    expect(groupCard(state, ['gone'])).toBeNull()
  })

  it('拖勾选里的一个带上全部勾选，拖没勾的只带它自己', () => {
    const state = board()
    expect(referred(state, new Set(['s1', 's2']), 's1')).toEqual(['s1', 's2'])
    expect(referred(state, new Set(['s1', 's2']), 's3')).toEqual(['s3'])
  })
})
