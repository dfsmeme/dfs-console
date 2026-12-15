import { describe, expect, it } from 'vitest'
import type { EditorBoard } from '../../../shared/panels'
import { spokenLines, withNarration } from './narration'
import { referenceKey, type TimelineItem, type Track } from './tracks'

const fps = 30
const item = (given: Partial<TimelineItem>): TimelineItem => ({
  key: 'voice@0',
  elements: ['voice'],
  kind: 'audio',
  label: 'voice.wav',
  names: ['voice.wav'],
  from: 0,
  to: 300,
  src: 'voice.wav',
  media: { start: 0, rate: 1 / fps },
  loops: null,
  at: null,
  outerAt: null,
  muted: false,
  sound: false,
  ...given,
})
const track = (items: TimelineItem[], kind: Track['kind'] = 'audio'): Track => ({
  id: kind,
  kind,
  label: '声音',
  items,
})
const line = (id: string, start: number, end: number, path = 'video/voice.wav') => ({
  id,
  text: `句 ${id}`,
  panel: 'p1',
  number: 1,
  path,
  start,
  end,
})
const pathOf = (src: string | null) => (src ? `video/${src}` : null)
const spans = (tracks: readonly Track[]) =>
  tracks.map(({ kind, items }) => [kind, items.map(({ label, from, to }) => [label, from, to])])

describe('口播一句一块', () => {
  it('分镜表里有录音段、素材也在工程里的句子才算', () => {
    const board = {
      panels: [
        {
          id: 'p1',
          name: '',
          voiceover: '',
          visual: '',
          lines: [
            { id: 'l1', text: '第一句', take: { assetId: 'a', start: 1, end: 2 } },
            { id: 'l2', text: '没录', take: null },
            { id: 'l3', text: '素材不在', take: { assetId: 'gone', start: 1, end: 2 } },
          ],
        },
      ],
      shots: [],
      motions: [],
      shotsProblem: null,
    } as unknown as EditorBoard
    expect(spokenLines(board, (id) => (id === 'a' ? 'video/voice.wav' : null))).toEqual([
      { id: 'l1', text: '第一句', panel: 'p1', number: 1, path: 'video/voice.wav', start: 1, end: 2 },
    ])
    expect(spokenLines(null, () => 'x')).toEqual([])
  })

  it('一段录音盖住几句就切成几块，长的空档留在声音里', () => {
    const cut = withNarration([track([item({})])], [line('a', 1, 3), line('b', 3, 5)], pathOf, fps)
    expect(spans(cut)).toEqual([
      [
        'narration',
        [
          ['句 a', 30, 90],
          ['句 b', 90, 150],
        ],
      ],
      [
        'audio',
        [
          ['voice.wav', 0, 30],
          ['voice.wav', 150, 300],
        ],
      ],
    ])
    const [first, second] = cut[0]?.items ?? []
    expect(second?.media?.start).toBeCloseTo(3)
    expect(first && referenceKey(first)).toBe('voice@0')
  })

  it('一句剪成几段就是几块，按用到的时间相交认，不管倍速', () => {
    const cut = withNarration(
      [
        track([
          item({ key: 'v@0', from: 0, to: 30, media: { start: 1, rate: 1 / fps } }),
          item({ key: 'v@60', from: 60, to: 75, media: { start: 2, rate: 2 / fps } }),
        ]),
      ],
      [line('a', 1, 3)],
      pathOf,
      fps,
    )
    expect(spans(cut)).toEqual([
      [
        'narration',
        [
          ['句 a', 0, 30],
          ['句 a', 60, 75],
        ],
      ],
    ])
  })

  it('别的文件、没有录音段、循环的声音不认，原样留着', () => {
    const tracks = [track([item({})]), track([item({ kind: 'video' })], 'video')]
    expect(withNarration(tracks, [], pathOf, fps)).toEqual(tracks)
    expect(withNarration(tracks, [line('a', 1, 2, 'video/other.wav')], pathOf, fps)).toEqual(tracks)
    const looped = [track([item({ loops: 3 })])]
    expect(withNarration(looped, [line('a', 1, 2)], pathOf, fps)).toEqual(looped)
  })
})
