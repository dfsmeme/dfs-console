import { describe, expect, it } from 'vitest'
import type { JsxSource } from '@/pick/sources'
import { matchPanels } from './panels'
import {
  adjacentSelected,
  codeLocationOf,
  fileRangeOf,
  findSelected,
  groupByFile,
  locationText,
  occurrenceOf,
  occurrenceText,
  otherReferences,
  referenceContext,
  referenceItems,
  reselect,
  type Selected,
  shortLocationText,
} from './references'
import { packTracks, type TimelineItem } from './tracks'

const REPO = '/work/901'
const ROOTS = [REPO, `${REPO}/remotion`]

function where(line: number, file = 'remotion/src/intro/sound.tsx'): JsxSource {
  return { fileName: `${REPO}/${file}`, lineNumber: line, columnNumber: 11 }
}

function item(key: string, src: string, from: number, to: number, extra: Partial<TimelineItem> = {}): TimelineItem {
  const name = src.split('/').pop() as string
  return {
    key,
    elements: [key],
    kind: 'audio',
    label: name,
    names: [name],
    from,
    to,
    src,
    media: { start: 1, rate: 1 / 30 },
    loops: null,
    at: where(136),
    outerAt: where(135),
    muted: false,
    sound: false,
    ...extra,
  }
}

const pathOf = (src: string | null) =>
  src?.startsWith('/static/') ? (src.slice('/static/'.length).split('?')[0] ?? null) : null

const tapA = item('tap@0', '/static/intro/fx/tap.wav', 0, 30)
const tapB = item('tap@90', '/static/intro/fx/tap.wav?v=3', 90, 120)
const swell = item('swell@60', '/static/intro/fx/swell.wav', 60, 100)
const room = item('room@0', '/static/intro/fx/room.wav', 0, 960, { at: where(76), outerAt: where(75) })
const film = item('film@300', '/static/intro/film.mp4', 300, 600, { kind: 'video', at: where(119), outerAt: null })
const filmSound = { ...film, key: 'film@300#sound', kind: 'audio' as const, sound: true }
const outside = item('cdn@0', 'https://cdn.example.com/a.wav', 0, 10, { at: null })
const items = [tapB, room, swell, tapA, film, filmSound, outside]

describe('代码位置', () => {
  it('换成相对工程根目录的 文件:行', () => {
    const location = codeLocationOf(where(76), ROOTS)
    expect(location).toEqual({ file: 'remotion/src/intro/sound.tsx', line: 76, column: 11 })
    expect(locationText(location as NonNullable<typeof location>)).toBe('remotion/src/intro/sound.tsx:76')
    expect(codeLocationOf(null, ROOTS)).toBeNull()
  })

  it('面板上只写文件名和行，完整路径放在停留提示里', () => {
    expect(shortLocationText({ file: 'remotion/src/intro/screen.tsx', line: 618, column: 3 })).toBe('screen.tsx:618')
    expect(shortLocationText({ file: 'Root.tsx', line: 4, column: 1 })).toBe('Root.tsx:4')
  })

  it('同一段代码用了几次说的是代码，不是文件', () => {
    expect(occurrenceText({ index: 1, total: 36 })).toBe('此段代码在片中使用 36 次（当前为第 1 次）')
  })
})

describe('按文件归组', () => {
  const groups = groupByFile(items, pathOf)

  it('同一个文件的引用归在一起，按起点排；地址带 ?v= 也算同一个；不在 public 里的不算', () => {
    expect([...groups.keys()].sort()).toEqual([
      'intro/film.mp4',
      'intro/fx/room.wav',
      'intro/fx/swell.wav',
      'intro/fx/tap.wav',
    ])
    expect(groups.get('intro/fx/tap.wav')?.map((entry) => entry.key)).toEqual(['tap@0', 'tap@90'])
  })

  it('视频和它自带的声音只算一处引用', () => {
    expect(groups.get('intro/film.mp4')?.map((entry) => entry.key)).toEqual(['film@300'])
    expect(otherReferences(groups, 'intro/film.mp4', filmSound)).toEqual([])
  })

  it('别的引用不含自己', () => {
    expect(otherReferences(groups, 'intro/fx/tap.wav', tapB).map((entry) => entry.key)).toEqual(['tap@0'])
    expect(otherReferences(groups, 'intro/fx/none.wav', tapB)).toEqual([])
  })

  it('同一行代码挂了几次、这是第几次', () => {
    expect(occurrenceOf(items, tapB)).toEqual({ index: 3, total: 3 })
    expect(occurrenceOf(items, swell)).toEqual({ index: 2, total: 3 })
    expect(occurrenceOf(items, room)).toBeNull()
    expect(occurrenceOf(items, { ...room, at: null })).toBeNull()
  })
})

describe('选中和热更新后重新找到', () => {
  const tracks = packTracks(items)

  it('按 key 找到片段', () => {
    expect(findSelected(tracks, 'tap@90')).toEqual({ kind: 'reference', item: tapB })
    expect(findSelected(tracks, 'missing')).toBeNull()
    expect(referenceItems(tracks)).toHaveLength(items.length)
  })

  it('代码改了、key 变了：同一个文件同一行里离原来最近的那一处', () => {
    const moved = { ...tapB, key: 'tap@95', from: 95, to: 125 }
    const next = packTracks([tapA, moved, swell])
    expect(reselect(next, { kind: 'reference', item: tapB })).toEqual({ kind: 'reference', item: moved })
    expect(reselect(packTracks([swell]), { kind: 'reference', item: tapB })).toBeNull()
  })

  it('还在扫描时只认同一块和同一句口播，扫完才就近找', () => {
    const line = (id: string, from: number) =>
      item(`vo@${from}#line:${id}`, '/static/vo.wav', from, from + 30, { line: { id, text: id } as never })
    const before: Selected = { kind: 'reference', item: line('p05_2', 300) }
    const partial = packTracks([line('p02_1', 120)])
    expect(reselect(partial, before, false)).toBe(before)
    expect(reselect(packTracks([line('p02_1', 120), line('p05_2', 360)]), before, false)?.item.line?.id).toBe('p05_2')
    expect(reselect(partial, before)?.item.line?.id).toBe('p02_1')
  })
})

describe('交给助手要用到的信息', () => {
  const panels = matchPanels(
    [
      { code: 'A1', from: 0, to: 60, note: null },
      { code: 'A2', from: 60, to: 200, note: null },
    ],
    {
      panels: [{ id: 'A1', name: '开场', voiceover: '', visual: '', lines: [] }],
      shots: [],
      motions: [],
      shotsProblem: null,
    },
  )

  it('用了文件的哪一段：从媒体时间算，按速度换算', () => {
    expect(fileRangeOf(tapB)).toEqual({ from: 1, to: 2 })
    expect(fileRangeOf({ ...tapB, media: { start: 0.5, rate: 2 / 30 } })).toEqual({ from: 0.5, to: 2.5 })
    expect(fileRangeOf({ ...tapB, media: null })).toBeNull()
  })

  it('视频比挂着的时间短：用到的段截到文件长度，剩下的帧是定格', () => {
    const held = { ...film, media: { start: 0, rate: 1 / 30 }, fileLength: 2 }
    expect(fileRangeOf(held)).toEqual({ from: 0, to: 2, holdFrames: 240 })
    expect(fileRangeOf({ ...held, media: { start: 3, rate: 1 / 30 } })).toEqual({ from: 2, to: 2, holdFrames: 300 })
    expect(fileRangeOf({ ...held, fileLength: 10 })).toEqual({ from: 0, to: 10 })
    expect(fileRangeOf({ ...held, fileLength: 9.99 })).toEqual({ from: 0, to: 9.99 })
    expect(fileRangeOf({ ...held, loops: 5 })).toEqual({ from: 0, to: 2 })
    const context = referenceContext(held, { path: 'intro/film.mp4', fps: 30, panels, roots: ROOTS, items, others: 0 })
    expect([context.fileFrom, context.fileTo, context.fileHold]).toEqual([0, 2, 8])
  })

  it('文件、代码位置、起止、所在的分镜、同一行第几次、别的引用有几处', () => {
    const context = referenceContext(tapB, {
      path: 'intro/fx/tap.wav',
      fps: 30,
      panels,
      roots: ROOTS,
      items,
      others: 1,
    })
    expect(context).toEqual({
      kind: 'audio',
      sound: false,
      path: 'intro/fx/tap.wav',
      at: { file: 'remotion/src/intro/sound.tsx', line: 136, column: 11 },
      outerAt: { file: 'remotion/src/intro/sound.tsx', line: 135, column: 11 },
      from: 90,
      to: 120,
      fps: 30,
      fileFrom: 1,
      fileTo: 2,
      fileHold: 0,
      loops: null,
      panels: [panels[1]],
      occurrence: { index: 3, total: 3 },
      others: 1,
      asset: null,
      filesIn: 'public',
    })
  })
})

describe('上一段、下一段', () => {
  const tracks = packTracks(items)

  it('音频按起点排，视频的声音也算音频', () => {
    const current = { kind: 'reference' as const, item: tapA }
    expect(adjacentSelected(tracks, current, 1)?.item.key).toBe('room@0')
    expect(adjacentSelected(tracks, { kind: 'reference', item: swell }, 1)?.item.key).toBe('tap@90')
    expect(adjacentSelected(tracks, { kind: 'reference', item: tapB }, 1)?.item.key).toBe('film@300#sound')
  })

  it('视频只在视频里找，到头了没有', () => {
    expect(adjacentSelected(tracks, { kind: 'reference', item: film }, 1)).toBeNull()
    expect(adjacentSelected(tracks, { kind: 'reference', item: film }, -1)).toBeNull()
    expect(adjacentSelected(tracks, { kind: 'reference', item: tapA }, -1)?.item.key).toBe('cdn@0')
    expect(adjacentSelected(tracks, { kind: 'reference', item: outside }, -1)).toBeNull()
  })
})
