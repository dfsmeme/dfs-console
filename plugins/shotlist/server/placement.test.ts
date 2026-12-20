import { ShotList, StoryboardBrief } from '@dfs/contracts'
import { ASSET_A } from '@dfs/plugin-server/testing'
import { describe, expect, it } from 'vitest'
import { applyOps } from './ops.ts'
import { placement } from './placement.ts'

function board(text = '甲乙丙丁', start = 0) {
  return StoryboardBrief.parse({
    width: 900,
    height: 1600,
    revision: 1,
    panels: [
      { id: 'p1', lines: [{ id: 'a', text, take: { assetId: ASSET_A, start, end: start + 4 } }] },
      { id: 'p2', lines: [{ id: 'b', text: '继续往前' }] },
      { id: 'p3', lines: [] },
    ].map((panel) => ({ ...panel, visual: '', materials: [], notes: '', name: '' })),
  })
}

const list = ShotList.parse({
  shots: [
    { id: 'open' },
    { id: 'lead' },
    { id: 'first', lines: ['a'] },
    { id: 'middle', lines: ['a'], startText: '乙' },
    { id: 'cross', lines: ['a', 'b'], startText: '丁' },
    { id: 'tail' },
    { id: 'hold' },
    { id: 'end', panelId: 'p3' },
  ],
})

describe('口播片段', () => {
  it('连续空拍、片头、跨条和纯画面都落到分镜，手动归属不跟顺序变', () => {
    const p = placement(list, board(), new Map())
    expect(p.shots.map((s) => s.panels)).toEqual([['p1'], ['p1'], ['p1'], ['p1'], ['p1', 'p2'], ['p2'], ['p2'], ['p3']])
    expect(p.check?.emptyPanels).toEqual([])
    expect(p.shots.map((s) => s.panelSeconds.length)).toEqual(p.shots.map((s) => s.panels.length))
    const moved = structuredClone(list)
    moved.shots.unshift(...moved.shots.splice(-1))
    expect(placement(moved, board(), new Map()).shots[0]?.panels).toEqual(['p3'])
    moved.shots.shift()
    expect(placement(moved, board(), new Map()).check?.emptyPanels).toEqual(['p3'])
  })
  it('逐字切分，换录音重新定位，缺逐字按比例估，合起来是完整原句', () => {
    const words = new Map([
      [
        ASSET_A,
        [
          { text: '乙', start: 0.55 },
          { text: '丁', start: 3.25 },
          { text: '乙', start: 5.5 },
          { text: '丁', start: 7 },
        ],
      ],
    ])
    const first = placement(list, board(), words).shots.slice(2, 5)
    expect(first.flatMap((s) => s.fragments)).toEqual(['甲', '乙丙', '丁', '继续往前'])
    expect(first.map((s) => s.voiceSeconds)).toEqual([0.55, 2.7, 1.65])
    expect(first.every((s) => !s.estimated)).toBe(true)
    expect(first[2]?.panelSeconds.map((n) => Math.round(n * 100) / 100)).toEqual([0.75, 0.9])
    expect(
      placement(list, board(undefined, 5), words)
        .shots.slice(2, 5)
        .map((s) => s.voiceSeconds),
    ).toEqual([0.5, 1.5, 2.9])
    const estimated = placement(list, board(), new Map()).shots.slice(2, 5)
    expect(estimated.map((s) => s.voiceSeconds)).toEqual([1, 2, 1.9])
    expect(estimated.every((s) => s.estimated)).toBe(true)
  })
  it('旧镜头整句计时保持原来的合计舍入，句中切入不对每段取整', () => {
    const brief = board()
    const line = brief.panels[0]?.lines[0]
    if (!line?.take) throw new Error('缺录音')
    line.take.end = 4.03
    const whole = ShotList.parse({ shots: [{ id: 'one', lines: ['a'] }] })
    expect(placement(whole, brief, new Map()).shots[0]?.voiceSeconds).toBe(4)
    const parts = placement(list, brief, new Map()).shots.slice(2, 5)
    expect(parts.reduce((total, part) => total + (part.voiceSeconds ?? 0), 0)).toBeCloseTo(4.03 + 0.9)
  })
  it('改稿后起点消失或不唯一，不再猜测', () => {
    for (const [text, broken] of [
      ['甲丙丁', 'start'],
      ['甲乙乙丁', 'ambiguous'],
    ]) {
      const result = placement(list, board(text), new Map())
      expect(result.byId.get('middle')).toMatchObject({ voiceSeconds: null, lineState: { broken } })
      expect(result.byId.get('first')?.fragments).toEqual([''])
    }
  })
  it.each([
    [['甲'], /起点/],
    [['乙', '乙'], /起点/],
    [['丁', '丙'], /起点/],
    [['乙', null, '丁'], /紧接/],
    [[''], /相邻|startText/],
  ] as [Array<string | null>, RegExp][])('拒绝不完整或乱序的切法 %j', (starts, error) => {
    const result = applyOps(
      ShotList.parse({}),
      [
        {
          op: 'add_shots',
          shots: [
            { lines: ['a'] },
            ...starts.map((startText) => (startText === null ? {} : { lines: ['a'], startText })),
          ],
        },
      ],
      { script: [{ id: 'a', text: '甲乙丙丁', panel: 'p1' }], materials: new Set() },
    )
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(error) })
  })
})
