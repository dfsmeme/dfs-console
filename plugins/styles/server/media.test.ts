import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { Blobs } from './blobs.ts'
import { coverTime, Media, parseProbe, parseScores, pickFrameTimes, type Run } from './media.ts'

describe('按画面变化抽帧', () => {
  it('读出每帧的变化分数', () => {
    const text = [
      '[Parsed_metadata_2 @ 0x1] frame:0    pts:0       pts_time:0',
      '[Parsed_metadata_2 @ 0x1] lavfi.scene_score=0.000000',
      '[Parsed_metadata_2 @ 0x1] frame:1    pts:512     pts_time:0.0333',
      '[Parsed_metadata_2 @ 0x1] lavfi.scene_score=0.043123',
    ].join('\n')
    expect(parseScores(text)).toEqual([
      { at: 0, score: 0 },
      { at: 0.0333, score: 0.043123 },
    ])
  })

  it('先取开头，再按分数从高到低取，彼此隔开；不够的均匀补上', () => {
    const scores = [
      { at: 4.3, score: 0.04 },
      { at: 4.4, score: 0.039 },
      { at: 14, score: 0.03 },
      { at: 2, score: 0.001 },
    ]
    const times = pickFrameTimes(scores, 20, 4)
    expect(times[0]).toBe(0)
    expect(times).toContain(4.5)
    expect(times).toContain(14.2)
    expect(times).not.toContain(4.6)
    expect(times).toHaveLength(4)
    expect(pickFrameTimes([], 16, 3)).toEqual([0, 4, 8])
    expect(pickFrameTimes([], null, 3)).toEqual([0])
  })

  it('读时长和画面大小，封面取前 10% 或第 10 秒', () => {
    const json = JSON.stringify({
      streams: [{ codec_type: 'audio' }, { codec_type: 'video', width: 1920, height: 1080 }],
      format: { duration: '20.400000' },
    })
    expect(parseProbe(json)).toEqual({ duration: 20.4, width: 1920, height: 1080 })
    expect(parseProbe('nope')).toEqual({ duration: null, width: null, height: null })
    expect(coverTime(20.4)).toBe(2.04)
    expect(coverTime(300)).toBe(10)
    expect(coverTime(null)).toBe(0)
  })
})

const [A, V, B] = ['a', 'b', 'c'].map((char) => char.repeat(64)) as [string, string, string]

describe('示例小图', () => {
  it('按宽度档做 WebP、缓存；视频取封面那一刻；做不了以后不再试', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'media-'))
    const calls: string[][] = []
    let works = true
    const run: Run = async (command, args) => {
      calls.push([command, ...args])
      if (command === 'ffprobe') return { ok: true, stdout: '{"format":{"duration":"20"}}', stderr: '' }
      if (works) writeFileSync(args.at(-1) as string, 'webp')
      return { ok: works, stdout: '', stderr: '' }
    }
    const blobs = new Blobs(dir)
    const media = new Media({ cacheDir: dir, blobs, run })
    expect(media.thumb(A, 'image', 300)).toEqual({ state: 'pending' })
    await media.thumbDone(A, 'image', 300)
    const ready = media.thumb(A, 'image', 301)
    expect(ready).toMatchObject({ state: 'ready', name: `${A}-320` })
    expect(ready.state === 'ready' && existsSync(ready.file)).toBe(true)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain("scale='min(320,iw)':-2")
    expect(calls[0]).not.toContain('-ss')
    await media.thumbDone(V, 'video', 5000)
    expect(calls.at(-1)).toEqual(expect.arrayContaining(['-ss', '2.000', "scale='min(1600,iw)':-2"]))
    works = false
    await media.thumbDone(B, 'image', 300)
    expect(media.thumb(B, 'image', 300)).toEqual({ state: 'none' })
    rmSync(dir, { recursive: true, force: true })
  })
})
