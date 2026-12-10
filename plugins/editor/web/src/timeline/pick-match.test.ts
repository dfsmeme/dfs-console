import { describe, expect, it } from 'vitest'
import type { PickTarget } from '@/pick/selection'
import type { JsxSource } from '@/pick/sources'
import type { ObservedElement, Span } from './observed'
import { matchPick } from './pick-match'
import { elementKey, type TimelineElement } from './sequences'
import { buildTracks } from './tracks'

const ROOT = '/work/video/remotion/src'
const TOLERANCE = 15

function where(file: string, line: number, column = 5): JsxSource {
  return { fileName: `${ROOT}/${file}`, lineNumber: line, columnNumber: column }
}

function element(
  kind: TimelineElement['kind'],
  name: string,
  from: number,
  to: number,
  extra: Partial<TimelineElement> = {},
): TimelineElement {
  const parent = extra.parentKey ?? null
  return {
    key: elementKey(kind, parent ? [parent] : [], name, from, to),
    id: `${name}@${from}`,
    parentId: null,
    parentKey: parent,
    kind,
    name,
    from,
    to,
    src: kind === 'sequence' ? null : `/static/intro/clips/${name}`,
    media: kind === 'audio' || kind === 'video' ? { start: 0, rate: 1 / 30 } : null,
    loops: null,
    muted: true,
    at: null,
    outerAt: null,
    ...extra,
  }
}

function observed(entry: TimelineElement, spans: Span[] = [{ from: entry.from, to: entry.to }]): ObservedElement {
  return { element: entry, spans, settled: true }
}

function target(frame: number, sources: JsxSource[], extra: Partial<PickTarget> = {}): PickTarget {
  return { frame, sources, src: null, keys: { inner: [], outer: [] }, ...extra }
}

const CLIP = where('intro/screen.tsx', 618)
const CLIP_SEQUENCE = where('intro/screen.tsx', 617)

describe('选中的东西对到时间线上的片段', () => {
  const clips = ['m01.mp4', 'm02.mp4', 'm03.mp4'].map((name, index) =>
    element('video', name, index * 200, index * 200 + 100, { at: CLIP, outerAt: CLIP_SEQUENCE }),
  )
  const voiced = element('video', 'film.mp4', 700, 900, { at: where('intro/film.tsx', 20), muted: false })
  const tracks = buildTracks(
    [...clips, voiced].map((entry) => observed(entry)),
    [],
  )

  it('同一行用了很多次：按当前帧对到画面上的那一次，写出第几次和起止', () => {
    const match = matchPick(tracks, target(250, [CLIP, CLIP_SEQUENCE]), TOLERANCE)
    expect(match?.item.label).toBe('m02.mp4')
    expect([match?.item.from, match?.item.to]).toEqual([200, 300])
    expect(match?.track).toBe('视频 1')
    expect(match?.occurrence).toEqual({ index: 2, total: 3 })
    expect(match?.keys).toEqual(new Set([match?.item.key]))
  })

  it('当前帧落在取样的空隙里时，取一个取样间隔以内最近的那一次', () => {
    expect(matchPick(tracks, target(105, [CLIP]), TOLERANCE)?.item.label).toBe('m01.mp4')
    expect(matchPick(tracks, target(150, [CLIP]), TOLERANCE)).toBeNull()
  })

  it('同一行同一帧挂了几个时按 src 分', () => {
    const twins = [
      element('video', 'left.mp4', 0, 100, { at: CLIP }),
      element('video', 'right.mp4', 0, 100, { at: CLIP }),
    ]
    const both = buildTracks(
      twins.map((entry) => observed(entry)),
      [],
    )
    const match = matchPick(both, target(50, [CLIP], { src: '/static/intro/clips/right.mp4' }), TOLERANCE)
    expect(match?.item.label).toBe('right.mp4')
  })

  it('带声音的视频：高亮画面和它的声音，报的是画面那一段', () => {
    const match = matchPick(tracks, target(800, [where('intro/film.tsx', 20)]), TOLERANCE)
    expect(match?.item.kind).toBe('video')
    expect(match?.keys.size).toBe(2)
    expect(match?.occurrence).toBeNull()
  })

  it('选中的是 Sequence 里面的标签：往外找，取最里面那个在时间线上的', () => {
    const card = element('sequence', '卡片', 0, 600, { at: where('Film.tsx', 40) })
    const photo = element('image', 'photo.jpg', 100, 200, {
      at: where('Film.tsx', 52),
      outerAt: where('Film.tsx', 40),
      parentKey: card.key,
    })
    const nested = buildTracks([observed(card), observed(photo)], [], true)
    const chain = [where('Film.tsx', 53), where('Film.tsx', 52), where('Film.tsx', 40)]
    expect(matchPick(nested, target(150, chain), TOLERANCE)?.item.label).toBe('photo.jpg')
    expect(matchPick(nested, target(400, chain), TOLERANCE)?.item.label).toBe('卡片')
  })

  it('选中包着媒体、自己不上时间线的那层 Sequence：对到它里面的媒体', () => {
    const match = matchPick(tracks, target(450, [CLIP_SEQUENCE, where('intro/screen.tsx', 653)]), TOLERANCE)
    expect(match?.item.label).toBe('m03.mp4')
    expect(match?.occurrence).toEqual({ index: 3, total: 3 })
  })

  it('代码位置对不上时用登记：里面的登记先于外面各层的代码位置', () => {
    const unlocated = element('image', 'wall.jpg', 0, 300)
    const outer = element('sequence', '卡片', 0, 300, { at: where('Film.tsx', 40) })
    const shown = buildTracks([observed(unlocated), observed(outer)], [], true)
    const picked = target(10, [where('Film.tsx', 41), where('Film.tsx', 40)], {
      keys: { inner: [unlocated.key], outer: [outer.key] },
    })
    expect(matchPick(shown, picked, TOLERANCE)?.item.label).toBe('wall.jpg')
    const outerOnly = target(10, [where('Film.tsx', 41)], { keys: { inner: [], outer: [outer.key] } })
    expect(matchPick(shown, outerOnly, TOLERANCE)?.item.label).toBe('卡片')
  })

  it('都对不上时没有', () => {
    expect(matchPick(tracks, target(250, [where('intro/other.tsx', 1)]), TOLERANCE)).toBeNull()
    expect(matchPick(tracks, target(250, [], { keys: { inner: ['missing'], outer: [] } }), TOLERANCE)).toBeNull()
    expect(matchPick([], target(250, [CLIP]), TOLERANCE)).toBeNull()
  })

  it('收着的轨道上的片段不算', () => {
    const card = element('sequence', '卡片', 0, 300, { at: where('Film.tsx', 40) })
    const collapsed = buildTracks([observed(card)], [], false)
    expect(matchPick(collapsed, target(10, [where('Film.tsx', 40)]), TOLERANCE)).toBeNull()
  })
})
