import { describe, expect, it } from 'vitest'
import type { MediaTag } from '../../../shared/api'
import type { FrameFault } from './frame-player'
import { blockedUrls, faultProblem, frameFileOf, issueProblems, versionNote, visibleFaults } from './problems'
import {
  clipIds,
  type FrameClip,
  frameTracks,
  locateClips,
  parseFacts,
  parseMarkers,
  parseTimeline,
  sameTimeline,
} from './timeline-message'

const clip = (id: string | null, kind: string, start: number, duration: number, rest = {}) => ({
  id,
  label: id ?? 'Img',
  kind,
  start,
  duration,
  compositionId: null,
  parentCompositionId: null,
  assetUrl: null,
  tagName: null,
  playbackStart: 0,
  playbackRate: 1,
  ...rest,
})

const MESSAGE = {
  type: 'timeline',
  fps: { numerator: 30000, denominator: 1001 },
  compositionWidth: 1080,
  compositionHeight: 1920,
  durationInFrames: 600,
  scenes: [
    { id: 'b', label: '第二段', start: 10, duration: 10 },
    { id: 'a', label: 'a', start: 0, duration: 12 },
    { id: 'caps', label: 'caps', start: 0, duration: 20 },
  ],
  clips: [
    clip('a', 'composition', 0, 12, { compositionId: 'a' }),
    clip('b', 'composition', 10, 10, { compositionId: 'b' }),
    clip('caps', 'composition', 0, 20, { compositionId: 'caps' }),
    clip('c1', 'element', 0, 2, { parentCompositionId: 'caps' }),
    clip('c2', 'element', 2, 2, { parentCompositionId: 'caps' }),
    clip('v1', 'video', 0, 4, { parentCompositionId: 'a', assetUrl: 'http://h/x/v%201.mp4?a' }),
    clip('v2', 'video', 3, 4, { parentCompositionId: 'a' }),
    clip('voice', 'audio', 0, 20),
    ...Array.from({ length: 40 }, () => clip(null, 'image', 0, 12, { parentCompositionId: 'a' })),
    clip(null, 'element', 0, Number.NaN),
  ],
}

describe('时间线', () => {
  const timeline = parseTimeline({ ...MESSAGE, fps: { numerator: 30, denominator: 1 } })
  if (!timeline) throw new Error('解析不出来')

  it('尺寸、帧率、时长从消息里读，缺的不认', () => {
    expect(parseTimeline(MESSAGE)?.fps).toBeCloseTo(29.97, 2)
    expect(timeline).toMatchObject({ fps: 30, width: 1080, height: 1920, durationInFrames: 600 })
    expect(parseTimeline({ ...MESSAGE, compositionWidth: 0 })).toBeNull()
    expect(parseTimeline({})).toBeNull()
    expect(sameTimeline(timeline, parseTimeline({ ...MESSAGE, fps: { numerator: 30, denominator: 1 } }) as never)).toBe(
      true,
    )
  })

  it('自己的场是分镜的段：按先后排、画到下一段开头；没有 ID 的小元素收进所属的段', () => {
    const { panels, all } = frameTracks(timeline, parseFacts({ caps: { track: 'captions' } }))
    expect(panels).toEqual([
      { code: 'a', note: '另有 40 个小元素', from: 0, to: 300 },
      { code: 'b', note: '标签：第二段', from: 300, to: 600 },
    ])
    expect(all.flatMap((track) => track.items)).toHaveLength(5)
  })

  it('主时间线上有 shot: 标签时按标签认镜头：一个到下一个标签、最后一个到片尾，场不再上标尺', () => {
    const markers = parseMarkers([
      { name: 'shot:p1_s2', time: 4 },
      { name: 'intro', time: 1 },
      { name: 'shot:p1_s1', time: 0 },
      { name: 'shot:late', time: 30 },
      { name: 'bad' },
    ])
    const { panels } = frameTracks(timeline, parseFacts({ caps: { track: 'captions' } }), markers)
    expect(panels).toEqual([
      { code: 'p1_s1', note: null, from: 0, to: 120 },
      { code: 'p1_s2', note: null, from: 120, to: 600 },
    ])
  })

  it('字幕写它的字，片段和声音分行，重叠的另起一行', () => {
    const facts = parseFacts({ caps: { track: 'captions' }, c1: { text: ' 难怪  都说 ', track: 'captions' }, bad: 1 })
    const { all } = frameTracks(timeline, facts)
    expect(all.map(({ label, items }) => [label, items.map((item) => item.label)])).toEqual([
      ['视频', ['v1']],
      ['视频', ['v2']],
      ['声音', ['voice']],
      ['字幕', ['难怪 都说', 'c2']],
    ])
    expect(all[0]?.items[0]).toMatchObject({ from: 0, to: 120 })
    expect(all[3]).toMatchObject({ kind: 'sequence', jumps: true })
    expect(all[3]?.items[0]?.note).toEqual(['ID：c1'])
    expect(clipIds(timeline)).toContain('voice')
  })
})

describe('时间线上的素材块', () => {
  const tag = (given: Partial<MediaTag>): MediaTag => ({
    file: 'hf/index.html',
    line: 1,
    column: 3,
    tag: 'audio',
    id: null,
    src: null,
    muted: false,
    ...given,
  })
  const frame = (given: Partial<FrameClip>): FrameClip => ({
    id: null,
    label: 'x',
    kind: 'audio',
    start: 0,
    duration: 1,
    compositionId: null,
    parentCompositionId: null,
    assetUrl: null,
    tagName: null,
    playbackStart: 0,
    playbackRate: 1,
    ...given,
  })

  it('有 ID 的按 ID 对，没 ID 的按标签和文件，同一个文件几处时按先后', () => {
    const clips = [
      frame({ id: 'bgm', tagName: 'audio' }),
      frame({ tagName: 'audio' }),
      frame({ tagName: 'audio' }),
      frame({ tagName: 'video', kind: 'video' }),
      frame({ id: 'gone' }),
    ]
    const rels = ['a/bgm.mp3', 'a/tap.wav', 'a/tap.wav', 'a/v.mp4', null]
    const tags = [
      tag({ id: 'bgm', src: 'a/bgm.mp3', line: 4 }),
      tag({ src: 'a/tap.wav', line: 5 }),
      tag({ src: 'a/tap.wav', line: 6 }),
      tag({ tag: 'video', src: 'a/v.mp4', line: 7 }),
    ]
    expect(locateClips(clips, rels, tags).map((found) => found?.line ?? null)).toEqual([4, 5, 6, 7, null])
    expect(locateClips(clips.slice(1, 2), rels.slice(1, 2), tags)).toEqual([null])
  })

  it('视频、声音、图片块带文件、用的那段、代码位置；没 ID 的声音也是一块，没 ID 的图片照旧收进段里', () => {
    const timeline = parseTimeline({
      ...MESSAGE,
      fps: { numerator: 30, denominator: 1 },
      scenes: [],
      clips: [
        clip('screen', 'video', 2, 4, {
          assetUrl: 'u:a/screen.mp4',
          tagName: 'video',
          playbackStart: 3,
          playbackRate: 2,
        }),
        clip(null, 'audio', 0, 10, { assetUrl: 'u:a/bgm.mp3', tagName: 'audio' }),
        clip('logo', 'image', 1, 2, { assetUrl: 'u:a/logo.png', tagName: 'img' }),
        clip(null, 'image', 1, 2, { assetUrl: 'u:a/dot.png', tagName: 'img' }),
        clip('dyn', 'audio', 5, 1, { assetUrl: 'blob:x', tagName: 'audio' }),
      ],
    })
    if (!timeline) throw new Error('解析不出来')
    const { tracks } = frameTracks(timeline, new Map(), [], {
      relOf: (url) => (url?.startsWith('u:') ? url.slice(2) : null),
      tags: [tag({ tag: 'video', id: 'screen', src: 'a/screen.mp4', muted: true, line: 9 }), tag({ src: 'a/bgm.mp3' })],
      lengthOf: (path) => (path === 'a/bgm.mp3' ? 8 : null),
    })
    const items = tracks.flatMap((track) => track.items)
    expect(tracks.map((track) => [track.kind, track.label])).toEqual([
      ['video', '视频'],
      ['audio', '声音'],
      ['audio', '声音'],
      ['image', '图片'],
    ])
    expect(items.find((item) => item.label === 'screen')).toMatchObject({
      key: '/screen',
      kind: 'video',
      src: 'a/screen.mp4',
      from: 60,
      to: 180,
      media: { start: 3, rate: 2 / 30 },
      at: { fileName: 'hf/index.html', lineNumber: 9 },
      muted: true,
    })
    expect(items.find((item) => item.label === 'bgm.mp3')).toMatchObject({
      key: '/audio:a/bgm.mp3@0',
      src: 'a/bgm.mp3',
      fileLength: 8,
      at: { lineNumber: 1 },
    })
    expect(items.find((item) => item.label === 'dyn')).toMatchObject({ src: null, at: null })
    expect(items.find((item) => item.label === 'logo')).toMatchObject({ kind: 'image', media: null })
    expect(items.some((item) => item.src === 'a/dot.png')).toBe(false)
  })
})

describe('出错', () => {
  const PAGE = '/b/sandbox/pass/hf/index.html'
  const fault = (given: Partial<FrameFault>): FrameFault => ({
    kind: 'error',
    message: 'boom',
    url: null,
    line: null,
    column: null,
    lines: [],
    ...given,
  })

  it('写出文件、行、列；找到了的用找到的', () => {
    expect(frameFileOf('http://h/b/sandbox/pass/hf/lib/%E7%89%87.js?v=1', PAGE)).toBe('lib/片.js')
    expect(frameFileOf('http://h/other.js', PAGE)).toBeNull()
    const at = { url: `http://h${PAGE.replace('index.html', 'lib/a.js')}`, line: 3, column: 5 }
    expect(faultProblem(fault(at), PAGE)).toMatchObject({ where: 'lib/a.js:3:5', message: 'boom' })
    expect(faultProblem(fault({ ...at, lines: ['x()'] }), PAGE).where).toBeNull()
    expect(faultProblem(fault({ lines: ['x()'] }), PAGE, { file: 'a.html', line: 9 }).where).toBe('a.html:9')
    expect(faultProblem(fault({ kind: 'resource', url: at.url }), PAGE).message).toContain('lib/a.js 载入失败')
    expect(issueProblems([{ file: 'index.html', line: null, column: null, message: '没有根合成' }])[0]?.where).toBe(
      'index.html',
    )
  })

  it('外网的单独说；静态检查已经写明的不重复', () => {
    const faults = [
      fault({ kind: 'blocked', url: 'https://a/x.js' }),
      fault({ kind: 'resource', url: 'https://a/x.js' }),
      fault({ message: "Uncaught SyntaxError: Unexpected token ';'" }),
      fault({ message: '合成 a.html 载入失败：HTTP 404' }),
      fault({}),
    ]
    expect(blockedUrls(faults)).toEqual(['https://a/x.js'])
    expect(visibleFaults(faults).map(({ message }) => message)).toHaveLength(3)
    const issues = [{ file: 'index.html', line: 3, column: 1, message: '合成 a.html 不在' }]
    expect(visibleFaults(faults, issues)).toEqual([fault({})])
    const script = fault({ kind: 'resource', url: PAGE.replace('index.html', 'lib.js?v=1') })
    const image = fault({ kind: 'resource', url: PAGE.replace('index.html', 'logo.png') })
    const missing = { file: 'index.html', line: 2, column: 1, message: '脚本 lib.js 不存在', missingScript: 'lib.js' }
    expect(visibleFaults([script, image], [missing], PAGE)).toEqual([image])
  })

  it('版本不一致才写两边', () => {
    expect(versionNote({ project: ['0.10.4'], editor: '0.10.6' })).toBe('项目 0.10.4 · 剪辑 0.10.6')
    expect(versionNote({ project: ['0.10.6'], editor: '0.10.6' })).toBeNull()
    expect(versionNote({ project: [], editor: '0.10.6' })).toBeNull()
  })
})
