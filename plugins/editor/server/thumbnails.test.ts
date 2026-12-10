import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { THUMBNAIL_TILE_HEIGHT, THUMBNAIL_TILE_WIDTH } from '../shared/api.ts'
import { derivedKey, JobQueue, probeDuration } from './media-jobs.ts'
import {
  parseThumbnailQuery,
  renderStrip,
  ThumbnailMaker,
  thumbnailArgs,
  thumbnailCacheFile,
  tileTimes,
} from './thumbnails.ts'
import type { SourceFile } from './waveform.ts'

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0

describe('缩略图请求', () => {
  it('from、to、count 都对才收', () => {
    expect(parseThumbnailQuery(new URLSearchParams('from=0&to=11.2&count=16'))).toEqual({
      from: 0,
      to: 11.2,
      count: 16,
    })
    expect(parseThumbnailQuery(new URLSearchParams('from=2&to=2&count=4'))).toBeNull()
    expect(parseThumbnailQuery(new URLSearchParams('from=-1&to=2&count=4'))).toBeNull()
    expect(parseThumbnailQuery(new URLSearchParams('from=0&to=2&count=0'))).toBeNull()
    expect(parseThumbnailQuery(new URLSearchParams('from=0&to=2&count=33'))).toBeNull()
    expect(parseThumbnailQuery(new URLSearchParams('from=0&to=2&count=1.5'))).toBeNull()
    expect(parseThumbnailQuery(new URLSearchParams('to=2&count=2'))).toEqual({ from: 0, to: 2, count: 2 })
  })

  it('每张取这一格开头的时间，超过片长的停在结尾前', () => {
    expect(tileTimes({ from: 1, to: 3, count: 4 }, null)).toEqual([1, 1.5, 2, 2.5])
    expect(tileTimes({ from: 8, to: 12, count: 4 }, 10)).toEqual([8, 9, 9.95, 9.95])
  })

  it('每张单独 seek，横着拼成一张', () => {
    const args = thumbnailArgs('/v.mp4', [0, 1.5], '/out.jpg')
    expect(args.filter((arg) => arg === '-i')).toHaveLength(2)
    expect(args.slice(args.indexOf('-ss'), args.indexOf('-ss') + 4)).toEqual(['-ss', '0.000', '-i', '/v.mp4'])
    const filter = args[args.indexOf('-filter_complex') + 1]
    expect(filter).toContain(`scale=${THUMBNAIL_TILE_WIDTH}:${THUMBNAIL_TILE_HEIGHT}`)
    expect(filter).toContain('[v0][v1]hstack=inputs=2[out]')
    expect(args.at(-1)).toBe('/out.jpg')
  })

  it('只有一张时不拼', () => {
    const filter = thumbnailArgs('/v.mp4', [3], '/o.jpg').find((arg) => arg.includes('scale='))
    expect(filter).toMatch(/\[0:v\].*\[out\]$/)
    expect(filter).not.toContain('hstack')
  })
})

describe('缩略图缓存', () => {
  const source = { rel: 'clips/m01.mp4', size: 13_739_584, mtimeMs: 1_700_000_000_000.5 }
  const query = { from: 0, to: 11.2, count: 16 }

  it('按文件和取的时间区分', () => {
    const file = thumbnailCacheFile('/c', source, query)
    expect(path.dirname(file)).toBe(path.join('/c', 'thumbnails'))
    expect(file.endsWith('.jpg')).toBe(true)
    expect(thumbnailCacheFile('/c', { ...source }, { ...query })).toBe(file)
    for (const changed of [
      thumbnailCacheFile('/c', { ...source, size: 1 }, query),
      thumbnailCacheFile('/c', { ...source, mtimeMs: 1 }, query),
      thumbnailCacheFile('/c', { ...source, rel: 'clips/m02.mp4' }, query),
      thumbnailCacheFile('/c', source, { ...query, from: 1 }),
      thumbnailCacheFile('/c', source, { ...query, to: 12 }),
      thumbnailCacheFile('/c', source, { ...query, count: 8 }),
    ]) {
      expect(changed).not.toBe(file)
    }
  })

  it('派生文件的 key 只看内容', () => {
    expect(derivedKey(['a', 1])).toBe(derivedKey(['a', 1]))
    expect(derivedKey(['a', 1])).not.toBe(derivedKey(['a1']))
    expect(derivedKey(['x'])).toHaveLength(32)
  })

  describe('生成一次，之后读缓存', () => {
    let dir: string
    beforeEach(() => {
      dir = mkdtempSync(path.join(tmpdir(), 'thumbs-'))
    })
    afterEach(() => rmSync(dir, { recursive: true, force: true }))

    it('同时来的请求只生成一次，片长只探一次', async () => {
      let renders = 0
      let probes = 0
      const maker = new ThumbnailMaker(
        dir,
        new JobQueue(1),
        async (_src, times, out) => {
          renders += 1
          writeFileSync(out, Buffer.from(times.join(',')))
          return { ok: true }
        },
        async () => {
          probes += 1
          return 5
        },
      )
      const file: SourceFile = { ...source, file: '/clip.mp4' }
      const [a, b] = await Promise.all([maker.strip(file, '/proxy.mp4', query), maker.strip(file, '/proxy.mp4', query)])
      const again = await maker.strip(file, '/proxy.mp4', query)
      expect(renders).toBe(1)
      expect(probes).toBe(1)
      expect(a.ok && b.ok && again.ok).toBe(true)
      if (again.ok) expect(again.body.toString()).toBe(tileTimes(query, 5).join(','))
    })

    it('生成失败时报 404，不留半成品', async () => {
      const maker = new ThumbnailMaker(
        dir,
        new JobQueue(),
        async (_src, _times, out) => {
          writeFileSync(out, 'partial')
          return { ok: false, error: 'boom' }
        },
        async () => null,
      )
      const result = await maker.strip({ ...source, file: '/x.mp4' }, '/x.mp4', query)
      expect(result).toEqual({ ok: false, status: 404, error: 'boom' })
      expect(() => statSync(thumbnailCacheFile(dir, source, query))).toThrow()
    })
  })
})

describe.skipIf(!hasFfmpeg)('ffmpeg 抽出来的缩略图', { timeout: 30_000 }, () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'thumbs-ff-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('4 张拼成一条，每张 128×72，片长探得出来', async () => {
    const video = path.join(dir, 'clip.mp4')
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x180:rate=30:duration=2',
      '-pix_fmt',
      'yuv420p',
      video,
    ])
    expect(await probeDuration(video)).toBeCloseTo(2, 1)
    const out = path.join(dir, 'strip.jpg')
    const result = await renderStrip(video, tileTimes({ from: 0, to: 4, count: 4 }, 2), out)
    expect(result.ok).toBe(true)
    const size = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', out])
      .toString()
      .trim()
    expect(size).toBe(`${THUMBNAIL_TILE_WIDTH * 4},${THUMBNAIL_TILE_HEIGHT}`)
  })
})
