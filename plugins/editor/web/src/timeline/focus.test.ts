import { describe, expect, it } from 'vitest'
import type { EditorBoard } from '../../../shared/panels'
import { focusCard, focusFace, focusOf, placeOf } from './focus'
import { locatePlace } from './locate'
import { motionRows, motionSegments } from './motions'
import { matchPanels, rulerRows } from './panels'
import type { TimelineItem, Track } from './tracks'

const fps = 30
const board = {
  panels: [
    { id: 'p1', name: '开场', voiceover: '', visual: '', lines: [] },
    { id: 'p2', name: '演示', voiceover: '', visual: '', lines: [] },
  ],
  shots: [
    { id: 's1', number: 1, lines: [], voiceover: '大家好', panels: ['p1'], seconds: null },
    { id: 's2', number: 2, lines: [], voiceover: '', panels: ['p2'], seconds: null },
  ],
  motions: [{ id: 'm1', from: 's1', to: 's2', text: '标题弹出' }],
  shotsProblem: null,
} as unknown as EditorBoard
const code = (name: string, from: number, to: number) => ({ code: name, from, to, note: null })
const spans = matchPanels([code('s1', 0, 90), code('s2', 90, 300)], board)
const rows = [...rulerRows(spans), ...motionRows(motionSegments(board, [{ id: 'm1', from: 30, to: 120 }], spans))]
const item = (given: Partial<TimelineItem>): TimelineItem => ({
  key: 'v@0',
  elements: ['v'],
  kind: 'audio',
  label: 'bgm.mp3',
  names: ['bgm.mp3'],
  from: 0,
  to: 300,
  src: 'bgm.mp3',
  media: { start: 0, rate: 1 / fps },
  loops: null,
  at: null,
  outerAt: null,
  muted: false,
  sound: false,
  ...given,
})
const spoken = item({
  key: 'v#line:l1',
  label: '大家好',
  from: 10,
  to: 80,
  src: 'voice.wav',
  line: { id: 'l1', text: '大家好', panel: 'p1', number: 1 },
})
const tracks: Track[] = [
  { id: 'n', kind: 'narration', label: '口播', items: [spoken] },
  { id: 'a', kind: 'audio', label: '声音', items: [item({})] },
]
const facts = { rows, tracks, spans, fps, total: 300 }
const pathOf = (src: string | null) => src
const none = { range: null, item: null, segmentKey: null, frame: 100 }
const card = (focus: ReturnType<typeof focusOf>, composition: string | null = null) =>
  focusCard(focus, facts, { pathOf, roots: [], composition, clip: null })
const back = (focus: ReturnType<typeof focusOf>) =>
  locatePlace(placeOf(focus, facts, pathOf), { spans, rows, tracks, starts: [], fps, total: 300, pathOf })

describe('底栏和引用认哪一处', () => {
  it('依次是选区、点过的段、选中的块、播放头所在的镜头、这一刻', () => {
    const range = { from: 20, to: 100 }
    expect(focusOf(rows, { ...none, range, item: spoken }).kind).toBe('range')
    expect(focusOf(rows, { ...none, item: spoken, segmentKey: 'motion:m1' })).toMatchObject({
      kind: 'segment',
      from: 30,
    })
    expect(focusOf(rows, { ...none, item: spoken }).kind).toBe('clip')
    expect(focusOf(rows, none)).toMatchObject({ kind: 'segment', from: 90, to: 300 })
    expect(focusOf([], none)).toEqual({ kind: 'moment', from: 100, to: 101 })
  })

  it('写编号、名字、起止和时长，没有口播的镜头用分镜的名字', () => {
    expect(focusFace(focusOf(rows, none), facts)).toEqual({
      code: 'S02',
      title: '演示',
      range: '0:03.0 – 0:10.0 · 7.0 秒',
      open: { layer: 'shot', open: 's2' },
    })
    expect(focusFace(focusOf(rows, { ...none, range: { from: 20, to: 100 } }), facts)).toMatchObject({
      code: 'S01–S02',
      title: '选区',
    })
    expect(focusFace(focusOf(rows, { ...none, item: spoken }), facts)).toMatchObject({
      code: 'P01',
      title: '大家好',
      open: { layer: 'panel', open: 'p1' },
    })
  })

  it('卡片写清涉及的镜头、动效、口播和文件', () => {
    const { text, title, source } = card(focusOf(rows, { ...none, range: { from: 20, to: 100 } }), 'Main')
    expect(title).toBe('S01–S02 选区 · 0:00.7 – 0:03.3 · 2.7 秒')
    expect(text).toContain('- 合成：Main')
    expect(text).toContain('S01 大家好（s1） 至 S02 演示（s2）')
    expect(text).toContain('- 动效 m1（挂在 S01–S02）：标题弹出')
    expect(text).toContain('- 口播 P01（口播句 ID l1，0.33 – 2.67 秒）：「大家好」')
    expect(text).toContain('- 声音 bgm.mp3（0.00 – 10.00 秒）')
    expect(source).toEqual({ window: 'editor', params: { from: 's1+0.667', to: 's2+0.333', composition: 'Main' } })
  })

  it('从卡片回得到原处，不在原来的样片里的找不到', () => {
    expect(back(focusOf(rows, none))).toMatchObject({ from: 90, segment: 's2@90' })
    expect(back(focusOf(rows, { ...none, range: { from: 20, to: 100 } }))).toEqual({ from: 20, to: 100, range: true })
    expect(back(focusOf(rows, { ...none, segmentKey: 'motion:m1' }))).toMatchObject({ from: 30, segment: 'motion:m1' })
    expect(back(focusOf(rows, { ...none, item: spoken }))?.selected?.item.key).toBe('v#line:l1')
    expect(back(focusOf(rows, { ...none, item: item({}) }))?.selected?.item.key).toBe('v@0')
    const gone = locatePlace({ kind: 'motion', id: 'm9' }, { spans, rows, tracks, starts: [], fps, total: 300, pathOf })
    expect(gone).toBeNull()
  })
})
