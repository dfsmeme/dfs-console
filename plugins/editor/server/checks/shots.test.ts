import { describe, expect, it } from 'vitest'
import type { EditorBoard } from '../../shared/panels.ts'
import { captureRanges, cutPoints, pickScope, planChunks, shotGroups } from './shots.ts'
import type { CodeSpan } from './types.ts'

const composition = { width: 1080, height: 1920, fps: 30, duration: 14, frames: 420 }

const shot = (id: string, number: number, panels: string[]) => ({
  id,
  number,
  lines: [],
  voiceover: '',
  panels,
  seconds: null,
})

const panels: EditorBoard = {
  panels: [
    { id: 'p1', name: '开场', voiceover: '', visual: '', lines: [] },
    { id: 'p2', name: '数字', voiceover: '', visual: '', lines: [] },
  ],
  shots: [shot('s1', 1, ['p1']), shot('s2', 2, ['p1', 'p2']), shot('s3', 3, ['p2'])],
  motions: [],
  shotsProblem: null,
}

function span(name: string, start: number, end: number): CodeSpan {
  return { name, start, end, kind: 'marker' }
}

const spans = [span('s1', 0, 3.5), span('s2', 3.5, 7.9), span('s3', 7.9, 11.8), span('intro', 12, 14)]

describe('按镜头分', () => {
  it('对上镜头表写第几个镜头和落在哪几条，对不上写代码里的段名，没被盖住的时间算不在镜头里', () => {
    const groups = shotGroups(composition, spans, panels)
    expect(groups.map((group) => [group.short, group.kind, group.from, group.to])).toEqual([
      ['1', 'shot', 0, 3.5],
      ['2', 'shot', 3.5, 7.9],
      ['3', 'shot', 7.9, 11.8],
      ['不在镜头里', 'gap', 11.8, 12],
      ['intro', 'code', 12, 14],
    ])
    expect(groups[0]?.title).toBe('第 1 个镜头（s1）')
    expect(groups[1]?.panels).toEqual([
      { id: 'p1', number: 1 },
      { id: 'p2', number: 2 },
    ])
  })

  it('没有标记也没有段时整片一段', () => {
    expect(shotGroups(composition, [], panels).map((group) => group.kind)).toEqual(['film'])
  })

  it('取不到分镜时都写代码里的名字，标题分清是镜头的标记还是代码里的段', () => {
    expect(shotGroups(composition, spans.slice(0, 1), null)[0]).toMatchObject({
      short: 's1',
      kind: 'code',
      title: '镜头的标记 s1',
    })
    const segment: CodeSpan = { name: 'intro', start: 0, end: 2, kind: 'segment' }
    expect(shotGroups(composition, [segment], null)[0]?.title).toBe('代码里的段 intro')
  })

  it('范围认第几个镜头、镜头 ID、"第 n 条"、分镜 ID 和段名；一条分镜取落在它里面的所有镜头', () => {
    const groups = shotGroups(composition, spans, panels)
    const names = (wanted: string[]) => {
      const picked = pickScope(groups, wanted)
      return picked.ok ? picked.groups.map((group) => group.short) : picked.error
    }
    expect(names(['2'])).toEqual(['2'])
    expect(names(['第 3 个镜头'])).toEqual(['3'])
    expect(names(['镜头 1', 'shot 3'])).toEqual(['1', '3'])
    expect(names(['s3', 'intro'])).toEqual(['3', 'intro'])
    expect(names(['第 1 条'])).toEqual(['1', '2'])
    expect(names(['panel 2'])).toEqual(['2', '3'])
    expect(names(['p2'])).toEqual(['2', '3'])
    expect(names(['9'])).toContain(
      '片子里找不到 9。能查的：第 1 个镜头（s1）、第 2 个镜头（s2）、第 3 个镜头（s3）、intro',
    )
    expect(pickScope(groups, null)).toMatchObject({ ok: true, whole: true })
  })

  it('只查一部分时前后多留一点给切点，挨着的合成一段', () => {
    const groups = shotGroups(composition, spans, panels)
    const picked = [groups[1], groups[2]].filter((group) => group !== undefined)
    expect(captureRanges(picked, 14, 1)).toEqual([{ from: 2.5, to: 12.8 }])
  })

  it('分段不超过上限，尽量断在镜头的边界上', () => {
    const groups = shotGroups(composition, spans, panels)
    const chunks = planChunks([{ from: 0, to: 14 }], groups, 30, 420, 10)
    expect(chunks.map((chunk) => [chunk.firstFrame, chunk.endFrame])).toEqual([
      [0, 237],
      [237, 420],
    ])
    expect(planChunks([{ from: 0, to: 14 }], [], 30, 420, 5).map((chunk) => chunk.endFrame)).toEqual([150, 300, 420])
  })

  it('切点是两个镜头挨着的地方，片头片尾和挨着不在镜头里的时间不算', () => {
    const groups = shotGroups(composition, spans, panels)
    expect(cutPoints(groups, groups, 14)).toEqual([3.5, 7.9])
    expect(
      cutPoints(
        [groups[0]].filter((group) => group !== undefined),
        groups,
        14,
      ),
    ).toEqual([3.5])
  })
})
