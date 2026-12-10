import { describe, expect, it } from 'vitest'
import type { ObservedElement, Span } from './observed'
import { elementKey, type TimelineElement } from './sequences'
import {
  activeItemAt,
  buildTracks,
  clipToMedia,
  isOnTrack,
  itemsInRange,
  itemsOf,
  packLanes,
  packTracks,
  referenceKey,
  type TimelineItem,
  type Track,
  UNNAMED_SEQUENCE,
} from './tracks'

function element(
  kind: TimelineElement['kind'],
  name: string,
  from: number,
  to: number,
  parent: TimelineElement | null = null,
  extra: Partial<TimelineElement> = {},
): TimelineElement {
  return {
    key: elementKey(kind, parent ? [parent.key] : [], name, from, to),
    id: name,
    parentId: parent?.id ?? null,
    parentKey: parent?.key ?? null,
    kind,
    name,
    from,
    to,
    src: kind === 'sequence' ? null : `/static/${name}`,
    media: kind === 'audio' || kind === 'video' ? { start: 2, rate: 1 / 30 } : null,
    loops: null,
    muted: kind === 'video',
    at: null,
    outerAt: null,
    ...extra,
  }
}

function observed(entry: TimelineElement, spans: Span[] = [{ from: entry.from, to: entry.to }]): ObservedElement {
  return { element: entry, spans, settled: true }
}

const panels: Span[] = [
  { from: 0, to: 300 },
  { from: 300, to: 600 },
]

const labels = (tracks: Track[]) =>
  tracks.map(
    (track) => `${track.label}: ${track.items.map((item) => `${item.label}[${item.from}-${item.to}]`).join(' ')}`,
  )

describe('哪些元素上轨道', () => {
  const panelBox = element('sequence', 'hook', 0, 300)
  const title = element('sequence', '标题', 20, 120, panelBox)
  const underline = element('sequence', '', 40, 80)
  const wrap = element('sequence', '', 100, 200)
  const clip = element('video', 'm01.mp4', 100, 200, wrap)
  const namedWrap = element('sequence', '片头视频', 300, 400)
  const namedClip = element('video', 'open.mp4', 300, 400, namedWrap)
  const panelLeaf = element('sequence', '', 300, 600)

  it('媒体都上', () => {
    expect(isOnTrack(clip, [], panels)).toBe(true)
    expect(isOnTrack(element('audio', 'voice.wav', 0, 600), [], panels)).toBe(true)
  })

  it('包着别的 Sequence 的外层不上', () => {
    expect(isOnTrack(panelBox, [title], panels)).toBe(false)
    expect(isOnTrack(element('sequence', '片头', 10, 200), [title], [])).toBe(false)
  })

  it('没名字、只包着媒体的 Sequence 并进媒体', () => {
    expect(isOnTrack(wrap, [clip], panels)).toBe(false)
  })

  it('有名字的 Sequence 包着媒体也上', () => {
    expect(isOnTrack(namedWrap, [namedClip], panels)).toBe(true)
  })

  it('什么都没包的 Sequence 上，没名字的叫 Sequence', () => {
    expect(isOnTrack(underline, [], panels)).toBe(true)
    const items = itemsOf([observed(underline)], [])
    expect(items.map((item) => item.label)).toEqual([UNNAMED_SEQUENCE])
  })

  it('和某一条分镜范围一样的 Sequence 不上（标尺上已经有），没有分镜的段时照常', () => {
    expect(isOnTrack(panelLeaf, [], panels)).toBe(false)
    expect(isOnTrack(element('sequence', '', 301, 599), [], panels)).toBe(false)
    expect(isOnTrack(panelLeaf, [], [])).toBe(true)
  })

  it('扫描还没过它的结尾时 Sequence 先不上，媒体照常', () => {
    const items = itemsOf(
      [
        { ...observed(underline), settled: false },
        { ...observed(clip), settled: false },
      ],
      [],
    )
    expect(items.map((item) => item.label)).toEqual(['m01.mp4'])
  })

  it('按实际挂着的时间切成几个片段，媒体时间跟着挪', () => {
    const video = element('video', 'm03.mp4', 0, 600)
    const items = itemsOf(
      [
        observed(video, [
          { from: 30, to: 90 },
          { from: 300, to: 330 },
        ]),
      ],
      [],
    )
    expect(items.map((item) => [item.from, item.to])).toEqual([
      [30, 90],
      [300, 330],
    ])
    expect(items[0]?.media?.start).toBeCloseTo(3)
    expect(items[1]?.media?.start).toBeCloseTo(12)
    expect(new Set(items.map((item) => item.key)).size).toBe(2)
  })

  it('同一个父级下同时出现同时消失的图片并成一个片段', () => {
    const wall = ['t_03.jpg', 't_01.jpg', 't_02.jpg'].map((name) => element('image', name, 0, 900))
    const lone = element('image', 'board.jpg', 0, 900)
    const items = itemsOf(
      [...wall.map((entry) => observed(entry, [{ from: 150, to: 210 }])), observed(lone, [{ from: 150, to: 240 }])],
      [],
    )
    expect(items.map((item) => [item.label, item.names, item.from, item.to])).toEqual([
      ['t_01.jpg 等 3 张', ['t_01.jpg', 't_02.jpg', 't_03.jpg'], 150, 210],
      ['board.jpg', ['board.jpg'], 150, 240],
    ])
  })
})

describe('排轨', () => {
  const all = [
    element('audio', 'voice.wav', 100, 800),
    element('audio', 'tap.wav', 50, 110),
    element('audio', 'tap.wav', 120, 180),
    element('audio', 'swell.wav', 0, 60),
    element('video', 'm01.mp4', 320, 500),
    element('video', 'm02.mp4', 480, 560),
    element('video', 'm03.mp4', 560, 700),
    element('image', 'cx.jpg', 0, 300),
    element('sequence', '标题', 20, 200),
  ].map((entry) => observed(entry))

  it('展开全部轨道时从上到下：视频、音频、图片、文字和组件；不重叠的排在同一条，重叠时另起一条', () => {
    expect(labels(buildTracks(all, [], true))).toEqual([
      '视频 1: m01.mp4[320-500] m03.mp4[560-700]',
      '视频 2: m02.mp4[480-560]',
      '音频 1: swell.wav[0-60] voice.wav[100-800]',
      '音频 2: tap.wav[50-110] tap.wav[120-180]',
      '图片 1: cx.jpg[0-300]',
      '文字和组件 1: 标题[20-200]',
    ])
  })

  it('默认只有视频和音频，图片、文字和组件收起来', () => {
    expect(buildTracks(all, [], false).map((track) => track.id)).toEqual(['video-1', 'video-2', 'audio-1', 'audio-2'])
  })

  it('没出现的类不显示', () => {
    const audioOnly = buildTracks(all.slice(0, 2), [])
    expect(audioOnly.map((track) => track.id)).toEqual(['audio-1', 'audio-2'])
  })

  it('同一组元素不管报上来的顺序，排出来总是一样', () => {
    const forward = labels(buildTracks(all, []))
    const backward = labels(buildTracks([...all].reverse(), []))
    expect(forward).toHaveLength(6)
    const shuffled = labels(
      buildTracks([all[4], all[0], all[7], all[2], all[8], all[1], all[6], all[3], all[5]] as ObservedElement[], []),
    )
    expect(backward).toEqual(forward)
    expect(shuffled).toEqual(forward)
  })

  it('同起点按终点、再按 key 排', () => {
    const items: TimelineItem[] = ['b', 'a'].map((name) => ({
      key: name,
      elements: [name],
      kind: 'audio',
      label: name,
      names: [name],
      from: 0,
      to: 10,
      src: null,
      media: null,
      loops: null,
      at: null,
      outerAt: null,
      muted: false,
      sound: false,
    }))
    const long = { ...items[0], key: 'c', label: 'c', to: 40 } as TimelineItem
    expect(labels(packTracks([long, ...items]))).toEqual(['音频 1: a[0-10]', '音频 2: b[0-10]', '音频 3: c[0-40]'])
  })
})

describe('当前帧和视野里的片段', () => {
  const track = buildTracks(
    [element('video', 'a.mp4', 0, 100), element('video', 'b.mp4', 100, 160), element('video', 'c.mp4', 300, 400)].map(
      (entry) => observed(entry),
    ),
    [],
  )[0] as Track

  it('当前帧正在显示的片段，每条轨道最多一个', () => {
    expect(activeItemAt(track.items, 0)?.label).toBe('a.mp4')
    expect(activeItemAt(track.items, 99)?.label).toBe('a.mp4')
    expect(activeItemAt(track.items, 100)?.label).toBe('b.mp4')
    expect(activeItemAt(track.items, 200)).toBeNull()
    expect(activeItemAt(track.items, 400)).toBeNull()
  })

  it('只取和视野相交的片段', () => {
    expect(itemsInRange(track.items, 120, 310).map((item) => item.label)).toEqual(['b.mp4', 'c.mp4'])
    expect(itemsInRange(track.items, 160, 300)).toEqual([])
    expect(itemsInRange(track.items, 0, 1000).length).toBe(3)
  })
})

describe('视频和音频的引用', () => {
  it('带声音的视频在音频轨上另有一块，代表同一处引用', () => {
    const film = element('video', 'film.mp4', 100, 400, null, { muted: false })
    const silent = element('video', 'm01.mp4', 0, 90)
    const items = itemsOf([observed(film), observed(silent)], [])
    const sound = items.find((item) => item.kind === 'audio')
    expect(items.map((item) => [item.kind, item.label, item.sound])).toEqual([
      ['video', 'film.mp4', false],
      ['audio', 'film.mp4', true],
      ['video', 'm01.mp4', false],
    ])
    expect(referenceKey(sound as TimelineItem)).toBe(items[0]?.key)
  })

  it('代码位置跟着元素带到片段上', () => {
    const at = { fileName: '/work/video/remotion/src/sound.tsx', lineNumber: 76, columnNumber: 11 }
    const room = element('audio', 'room.wav', 0, 960, null, { at })
    expect(itemsOf([observed(room)], [])[0]?.at).toEqual(at)
  })

  it('收起时图片、文字和组件不排，展开后照旧', () => {
    const elements = [
      observed(element('image', 'a.jpg', 0, 10)),
      observed(element('sequence', '标题', 0, 10)),
      observed(element('video', 'b.mp4', 0, 10)),
    ]
    expect(buildTracks(elements, [], false).map((track) => track.kind)).toEqual(['video'])
    expect(buildTracks(elements, [], true).map((track) => track.kind)).toEqual(['video', 'image', 'sequence'])
  })
})

describe('排轨的规则', () => {
  it('按起点放进第一条放得下的，放不下另起一条；首尾相接不算重叠', () => {
    const lanes = packLanes([
      { key: 'c', from: 30, to: 50 },
      { key: 'a', from: 0, to: 30 },
      { key: 'b', from: 10, to: 40 },
      { key: 'd', from: 40, to: 60 },
    ])
    expect(lanes.map((lane) => lane.map((item) => item.key))).toEqual([
      ['a', 'c'],
      ['b', 'd'],
    ])
  })
})

describe('音频画到文件本身的长度为止', () => {
  const sfx = element('audio', 'tap.wav', 69, 300, null, { media: { start: 0, rate: 1 / 30 } })

  it('不循环的音频在文件放完的地方结束，所在的分镜跟着对', () => {
    const lengths = (src: string | null) => (src === '/static/tap.wav' ? 0.25 : null)
    const [item] = itemsOf([observed(sfx)], panels, lengths)
    expect([item?.from, item?.to]).toEqual([69, 77])
  })

  it('音视频都记下文件长度，视频不截（放完停在最后一帧）', () => {
    const clip = element('video', 'clip.mp4', 150, 300, null, { media: { start: 0, rate: 1 / 30 }, muted: false })
    const [video, sound] = itemsOf([observed(clip)], panels, () => 2)
    expect([video?.to, video?.fileLength, sound?.fileLength]).toEqual([300, 2, 2])
    expect(itemsOf([observed(clip)], panels)[0]?.fileLength).toBeUndefined()
  })

  it('从文件中间开始用的，剩下多少画多少；变速按速度换算', () => {
    const trimmed = element('audio', 'swell.wav', 100, 400, null, { media: { start: 1, rate: 2 / 30 } })
    const [item] = itemsOf([observed(trimmed)], panels, () => 2)
    expect([item?.from, item?.to]).toEqual([100, 115])
  })

  it('循环的、视频的声音、不知道长度的、本来就短的不动', () => {
    const base = itemsOf([observed(sfx)], panels)[0] as TimelineItem
    expect(clipToMedia({ ...base, loops: 3 }, 0.25).to).toBe(300)
    expect(clipToMedia({ ...base, sound: true }, 0.25).to).toBe(300)
    expect(clipToMedia(base, null).to).toBe(300)
    expect(clipToMedia(base, 100).to).toBe(300)
    expect(clipToMedia({ ...base, media: { start: 5, rate: 1 / 30 } }, 0.25).to).toBe(70)
  })

  it('短的音效不再占着轨道，和后面的排在同一条', () => {
    const later = element('audio', 'hit.wav', 120, 140, null)
    const tracks = buildTracks([observed(sfx), observed(later)], panels, false, (src) =>
      src === '/static/tap.wav' ? 0.25 : null,
    )
    expect(labels(tracks)).toEqual(['音频 1: tap.wav[69-77] hit.wav[120-140]'])
  })
})
