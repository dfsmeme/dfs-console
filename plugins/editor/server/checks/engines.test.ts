import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { SHOT_MARKER_PREFIX } from '@dfs/contracts'
import { afterAll, describe, expect, it } from 'vitest'
import type { ProbeFrame } from '../frames/probe.ts'
import { PROBE_LOG_PREFIX, parseProbeLog, REMOTION_PROBE } from '../frames/probe.ts'
import { markerSpans, rowClips, sceneSpans, timelineRows } from './hyperframes-session.ts'
import { clipsOf, layoutOf, spansOf } from './remotion.ts'

const dir = mkdtempSync(path.join(tmpdir(), 'checks-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('Remotion 的检查脚本', () => {
  it('认镜头的标记和截帧进程里用的是同一个前缀，脚本能解析', () => {
    expect(REMOTION_PROBE).toContain(`indexOf('${SHOT_MARKER_PREFIX}')`)
    expect(() => new Function(REMOTION_PROBE)).not.toThrow()
  })

  it('只收带前缀的日志', () => {
    expect(parseProbeLog(`${PROBE_LOG_PREFIX}{"f":3,"a":[]}`)).toEqual({ f: 3, a: [] })
    expect(parseProbeLog('hello')).toBeNull()
    expect(parseProbeLog(`${PROBE_LOG_PREFIX}{oops`)).toBeNull()
  })

  it('有镜头的标记时只用标记，去掉前缀，帧换成秒；没有时用最外层有名字的段', () => {
    const frames: ProbeFrame[] = [
      {
        f: 0,
        a: [],
        k: [
          { n: 'shot:p1_s1', s: 0, e: 60, k: 'm', x: true },
          { n: 'Intro', s: 0, e: 90, k: 's', x: true },
        ],
      },
      { f: 30, a: [], k: [{ n: 'shot:p1_s2', s: 60, e: 90, k: 'm', x: false }] },
      { f: 45, a: [], k: [{ n: 'shot:p1_s2', s: 60, e: 90, k: 'm', x: true }] },
    ]
    expect(spansOf(frames, 30)).toEqual([
      { name: 'p1_s1', start: 0, end: 2, kind: 'marker' },
      { name: 'p1_s2', start: 2, end: 3, kind: 'marker' },
    ])
    expect(spansOf([{ f: 0, a: [], k: [{ n: 'Intro', s: 0, e: 90, k: 's', x: true }] }], 30)).toEqual([
      { name: 'Intro', start: 0, end: 3, kind: 'segment' },
    ])
  })

  it('排版只收量过的帧', () => {
    const layout = { w: 1080, h: 1920, texts: [], media: [] }
    expect(
      layoutOf(
        [
          { f: 8, a: [], l: layout },
          { f: 9, a: [] },
        ],
        30,
      ),
    ).toEqual([{ ...layout, t: 8 / 30 }])
  })

  it('声音按每帧收到的连成几段：public 里的文件认出来，跳回去（循环）另起一段，音量变了记下每一帧', async () => {
    const publicDir = path.join(dir, 'public')
    mkdirSync(publicDir, { recursive: true })
    writeFileSync(path.join(publicDir, 'voice.wav'), 'x')
    const src = 'http://localhost:3000/public/voice.wav'
    const seen = new Map([
      [
        'a1',
        [0, 1, 2, 3].map((frame) => ({
          frame,
          asset: { id: 'a1', src, v: frame < 2 ? 1 : 0.5, m: frame === 3 ? 0 : frame, r: 1, k: 'audio' },
        })),
      ],
      ['a2', [{ frame: 5, asset: { id: 'a2', src: 'https://cdn.example.com/x.mp3', v: 1, m: 0, r: 1, k: 'audio' } }]],
    ])
    const { clips, notes } = await clipsOf(seen, 10, publicDir)
    expect(clips.map((clip) => [clip.label, clip.start, clip.end, clip.file !== null])).toEqual([
      ['voice.wav', 0, 0.3, true],
      ['voice.wav', 0.3, 0.4, true],
      ['x.mp3', 0.5, 0.6, false],
    ])
    expect(clips[0]?.volume).toEqual([
      { t: 0, v: 1 },
      { t: 0.1, v: 1 },
      { t: 0.2, v: 0.5 },
    ])
    expect(notes).toEqual(['x.mp3 不是工程 public 里的文件，没法单独量它'])
  })
})

describe('HyperFrames', () => {
  it('镜头的标记一个画到下一个，最后一个到片尾；不是标记的标签不算', () => {
    expect(markerSpans({ 'shot:b': 4, intro: 1, 'shot:a': 0 }, 10)).toEqual([
      { name: 'a', start: 0, end: 4, kind: 'marker' },
      { name: 'b', start: 4, end: 10, kind: 'marker' },
    ])
  })

  it('没有标记时用运行时报的场，字幕那一层不算', () => {
    expect(
      sceneSpans([
        { id: 'intro', start: 0, duration: 3 },
        { id: 'captions', start: 0, duration: 10 },
        { id: 'bad', start: 1, duration: 0 },
      ]),
    ).toEqual([{ name: 'intro', start: 0, end: 3, kind: 'segment' }])
  })

  it('从 hyperframes timeline --json 取声音：静音的视频不算，工程外的文件写明', async () => {
    writeFileSync(path.join(dir, 'vo.wav'), 'x')
    writeFileSync(path.join(dir, 'clip.mp4'), 'x')
    const stdout = `npm notice\n${JSON.stringify({
      timeline: {
        tracks: [
          {
            rows: [
              { id: 'vo', kind: 'audio', src: 'vo.wav', absStart: 1, absEnd: 5, mediaStart: 0.5, volume: null },
              { id: 'b', kind: 'video', src: 'clip.mp4', absStart: 0, absEnd: 2, mediaStart: 0 },
              { id: 'm', kind: 'audio', src: 'https://x/y.mp3', absStart: 0, absEnd: 2, playbackRate: 2, volume: 0.3 },
              { id: 't', kind: 'graphics', absStart: 0, absEnd: 2 },
            ],
          },
        ],
      },
    })}`
    const rows = timelineRows(stdout)
    expect(rows).toHaveLength(4)
    const { clips, notes } = await rowClips(rows, dir, [{ id: 'b', src: 'clip.mp4', muted: true }])
    expect(
      clips.map((clip) => [clip.key, clip.file ? path.basename(clip.file) : null, clip.volume, clip.rate]),
    ).toEqual([
      ['vo', 'vo.wav', 1, 1],
      ['m', null, 0.3, 2],
    ])
    expect(notes).toEqual(['#m（https://x/y.mp3） 不是工程里的文件，没法单独量它'])
    expect(timelineRows('no json')).toEqual([])
  })
})
