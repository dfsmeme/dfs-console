import type { ShotListShotBrief } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import type { EditorBoard } from '../../../shared/panels'
import { motionLabelMarks, motionMarks, motionRows, motionSegments } from './motions'
import type { ObservedElement } from './observed'
import { codeSpansOf, finestSegmentAt, matchPanels, rulerRows, segmentPlayAfterSeek } from './panels'
import { rulerMenuModel } from './ruler-menu-model'
import { rulerCount } from './ruler-toggle'
import { elementKey, type TimelineElement } from './sequences'
import { isOnTrack } from './tracks'

const shot = (id: string, number: number): ShotListShotBrief => ({
  id,
  number,
  lines: [],
  voiceover: '',
  panels: ['p1'],
  seconds: null,
})
const board: EditorBoard = {
  panels: [{ id: 'p1', name: '', voiceover: '', visual: '' }],
  shots: [shot('s1', 1), shot('s2', 2), shot('s3', 3)],
  motions: [
    { id: 'm1', from: 's1', to: 's3', text: '卡片一直留着\n最后变成底' },
    { id: 'm2', from: 's1', to: 's2', text: '推进' },
    { id: 'm3', from: 's3', to: 's3', text: '收尾' },
  ],
  shotsProblem: null,
}
const spans = matchPanels(
  [
    { code: 's1', from: 0, to: 100, note: null },
    { code: 's2', from: 100, to: 200, note: null },
    { code: 's3', from: 200, to: 300, note: null },
  ],
  board,
)

function sequence(name: string, from: number, to: number): TimelineElement {
  return {
    key: elementKey('sequence', [], name, from, to),
    id: `${name}-${from}`,
    parentId: null,
    parentKey: null,
    kind: 'sequence',
    name,
    from,
    to,
    src: null,
    media: null,
    loops: null,
    muted: false,
    at: null,
    outerAt: null,
  }
}
const seen = (element: TimelineElement): ObservedElement => ({
  element,
  spans: [{ from: element.from, to: element.to }],
  settled: true,
})

describe('动效一行', () => {
  it('Remotion 认 motion:ID 的空 Sequence，HyperFrames 认开头和结尾两个标签', () => {
    const observed = [seen(sequence('motion:m1', 10, 250)), seen(sequence('shot:s1', 0, 100))]
    expect(motionMarks(observed)).toEqual([{ id: 'm1', from: 10, to: 250 }])
    expect(
      motionLabelMarks(
        [
          { name: 'motion:m2', time: 1 },
          { name: 'motion:m2:end', time: 3 },
          { name: 'motion:m3', time: 5 },
        ],
        30,
        300,
      ),
    ).toEqual([{ id: 'm2', from: 30, to: 90 }])
  })

  it('有标记的按标记画，没标记的按挂的镜头起止画成虚线，重叠的分成几行', () => {
    const segments = motionSegments(board, [{ id: 'm1', from: 10, to: 250 }], spans)
    expect(segments.map((segment) => [segment.label, segment.from, segment.to, segment.missing])).toEqual([
      ['m1', 10, 250, false],
      ['m2', 0, 200, true],
      ['m3', 200, 300, true],
    ])
    expect(segments[1]?.detail).toContain('样片里没有这条动效的标记')
    expect(segments[0]?.motion).toMatchObject({ id: 'm1', range: '挂在第 1–3 个镜头', marked: true })
    const rows = motionRows(segments)
    expect(rows.map((row) => [row.name, row.segments.map((segment) => segment.label)])).toEqual([
      ['动效', ['m2', 'm3']],
      ['', ['m1']],
    ])
  })

  it('动效不进轨道、不算没对上的段、跳出循环的动效就停，右键是添加意见不是爬坡', () => {
    expect(isOnTrack(sequence('motion:m1', 0, 10), [], [])).toBe(false)
    expect(codeSpansOf([seen(sequence('motion:m1', 0, 10)), seen(sequence('intro', 0, 10))])).toEqual([
      { code: 'intro', from: 0, to: 10, note: null },
    ])
    const rows = [...rulerRows(spans), ...motionRows(motionSegments(board, [], spans))]
    expect(rulerCount(rows)).toBe(rulerCount(rulerRows(spans)))
    expect(finestSegmentAt(rows, 50)?.layer).toBe('shot')
    const motion = rows.at(-1)?.segments[0]
    if (!motion) throw new Error('no motion')
    expect(segmentPlayAfterSeek(rows, { key: motion.key, loop: true }, 250)).toBeNull()
    const actions = rulerMenuModel(motion, { play: null, embedded: true }).map((entry) => entry.action)
    expect(actions).toContain('note')
    expect(actions).not.toContain('climb')
  })
})
