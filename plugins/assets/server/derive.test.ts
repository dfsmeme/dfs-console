import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { DerivedStatus } from '../shared/api.ts'
import {
  DerivedFiles,
  downsample,
  needsFor,
  PeakCollector,
  parseProgress,
  runFfmpeg,
  thumbnailTime,
  videoPreviewArgs,
} from './derive.ts'
import { Importer } from './importer.ts'
import type { AssetRecord } from './library.ts'
import { EMPTY_INFO, ffprobe } from './probe.ts'
import { makeLibrary, makeMedia, tempDir, writeFile } from './testing.ts'

describe('派生文件的规则', () => {
  it('视频要缩略图和压缩版，音频要波形，浏览器放不了的才做压缩版', () => {
    const base = { ext: '.mov', info: { ...EMPTY_INFO, videoCodec: 'h264', hasVideo: true } } as AssetRecord
    expect(needsFor({ ...base, media: 'video' })).toEqual({ thumbnail: true, waveform: false, preview: true })
    const wav = {
      ...base,
      ext: '.wav',
      media: 'audio',
      info: { ...EMPTY_INFO, audioCodec: 'pcm_s16le', hasAudio: true },
    }
    expect(needsFor(wav as AssetRecord)).toEqual({ thumbnail: false, waveform: true, preview: false })
    expect(needsFor({ ...wav, ext: '.aiff' } as AssetRecord).preview).toBe(true)
    expect(needsFor({ ...base, ext: '.png', media: 'image' })).toEqual({
      thumbnail: true,
      waveform: false,
      preview: false,
    })
    expect(needsFor({ ...base, ext: '.heic', media: 'image' }).preview).toBe(true)
    expect(needsFor({ ...base, ext: '.svg', media: 'image' }).thumbnail).toBe(false)
    expect(needsFor({ ...base, ext: '.zip', media: 'other' })).toEqual({
      thumbnail: false,
      waveform: false,
      preview: false,
    })
  })

  it('缩略图取 10% 处，最多 10 秒', () => {
    expect(thumbnailTime(null)).toBe(0)
    expect(thumbnailTime(20)).toBe(2)
    expect(thumbnailTime(600)).toBe(10)
  })

  it('压缩版限制长边、每秒一个关键帧（好拖）', () => {
    const args = videoPreviewArgs('in.mov', 'out.mp4', { previewWidth: 1920, previewBitrate: 4000 }).join(' ')
    expect(args).toContain("scale='if(gte(iw,ih),min(1920,iw),-2)':'if(gte(iw,ih),-2,min(1920,ih))'")
    expect(args).toContain('-force_key_frames expr:gte(t,n_forced*1)')
    expect(args).toContain('-maxrate 4000k')
    expect(args).toContain('-movflags +faststart')
  })

  it('进度按 out_time 和时长算', () => {
    expect(parseProgress('out_time_us=1000000\nprogress=continue\nout_time_us=5000000\n', 10)).toBe(0.5)
    expect(parseProgress('out_time_ms=20000000', 10)).toBe(0.99)
    expect(parseProgress('progress=continue', 10)).toBeNull()
    expect(parseProgress('out_time_us=1', null)).toBeNull()
  })

  it('波形按峰值收，缩成固定个数', () => {
    const collector = new PeakCollector()
    const samples = Buffer.alloc(4 * 160)
    samples.writeFloatLE(-0.5, 0)
    samples.writeFloatLE(0.25, 80 * 4)
    collector.push(samples.subarray(0, 3))
    collector.push(samples.subarray(3))
    expect(collector.finish()).toEqual([0.5, 0.25])
    expect(downsample([0.1, 0.9, 0.2, 0.3], 2)).toEqual([0.9, 0.3])
  })
})

const FFMPEG_WORK_MS = 30_000

async function until(check: () => boolean) {
  while (!check()) await new Promise((resolve) => setTimeout(resolve, 20))
}

describe('用 ffmpeg 做派生文件', { timeout: FFMPEG_WORK_MS }, () => {
  let scratch: ReturnType<typeof tempDir>
  let env: ReturnType<typeof makeLibrary>
  let derived: DerivedFiles
  const changes: DerivedStatus[] = []

  beforeAll(async () => {
    scratch = tempDir('dfs-assets-derive-')
    makeMedia(path.join(scratch.dir, 'src'))
    env = makeLibrary(path.join(scratch.dir, 'storage'), ffprobe)
    const importer = new Importer({ gate: env.gate, ingest: env.ingest })
    await importer.start(path.join(scratch.dir, 'src'), null)
    await importer.whenIdle()
    derived = new DerivedFiles({
      cacheDir: path.join(scratch.dir, 'cache'),
      source: (record) => env.gate.path(record.fileKey),
      settings: () => ({ previewWidth: 160, previewBitrate: 500 }),
      onChange: (_record, status) => changes.push(status),
    })
  }, FFMPEG_WORK_MS)

  afterAll(async () => {
    await derived.close()
    scratch.remove()
  })

  async function settle(record: AssetRecord) {
    derived.ensure(record)
    const busy = () => {
      const status = derived.status(record)
      return [status.thumbnail, status.waveform, status.preview].some((s) => s === 'pending' || s === 'running')
    }
    await until(() => !busy())
    return derived.status(record)
  }

  const byName = (name: string) => env.library.all().find((record) => record.name === name) as AssetRecord

  it('ProRes 的 .mov 转一份浏览器能放的 H.264 压缩版，还有缩略图', async () => {
    const record = byName('pro.mov')
    expect(await settle(record)).toMatchObject({ thumbnail: 'ready', preview: 'ready', waveform: 'none' })
    expect(derived.revision).toBe(changes.length)
    const preview = await ffprobe(derived.previewFile(record))
    expect(preview).toMatchObject({ videoCodec: 'h264', width: 160, height: 90 })
    expect(readFileSync(derived.thumbnailFile(record)).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]))
    expect(changes.some((status) => status.preview === 'running')).toBe(true)
  })

  it('音频有波形，图片有缩略图', async () => {
    const voice = byName('voice.wav')
    expect(await settle(voice)).toMatchObject({ waveform: 'ready', preview: 'none' })
    const peaks = await derived.waveform(voice)
    expect(peaks?.length).toBeGreaterThan(10)
    expect(Math.max(...(peaks ?? []))).toBeCloseTo(0.125, 2)
    const still = byName('still.png')
    expect(await settle(still)).toMatchObject({ thumbnail: 'ready', preview: 'none' })
  })

  it('换了压缩版的设置就按新的再做一份，旧的删掉；删素材时派生文件一起删', async () => {
    const record = byName('clip.mp4')
    await settle(record)
    const old = derived.previewFile(record)
    expect(existsSync(old)).toBe(true)
    const wider = new DerivedFiles({
      cacheDir: path.join(scratch.dir, 'cache'),
      source: (item) => env.gate.path(item.fileKey),
      settings: () => ({ previewWidth: 240, previewBitrate: 500 }),
    })
    expect(wider.status(record).preview).toBe('pending')
    wider.ensure(record)
    await until(() => wider.status(record).preview === 'ready' && !existsSync(old))
    expect(existsSync(wider.previewFile(record))).toBe(true)
    expect(existsSync(old)).toBe(false)
    expect(await wider.smallThumbnail(record)).toBe(wider.smallThumbnailFile(record))
    const transcript = path.join(scratch.dir, 'cache', 'transcripts', `${record.hash}-sv.json`)
    writeFile(transcript, '{}')
    await wider.forget(record)
    expect(existsSync(transcript)).toBe(false)
    expect(existsSync(wider.previewFile(record))).toBe(false)
    expect(existsSync(wider.thumbnailFile(record))).toBe(false)
    expect(existsSync(wider.smallThumbnailFile(record))).toBe(false)
    await wider.close()
  })

  it('小图第一次要时从缩略图缩成短边 128 的 WebP，之后读缓存；缩略图还没有时回 null', async () => {
    const record = byName('pro.mov')
    await settle(record)
    let runs = 0
    const counted = new DerivedFiles({
      cacheDir: path.join(scratch.dir, 'cache'),
      source: (item) => env.gate.path(item.fileKey),
      settings: () => ({ previewWidth: 160, previewBitrate: 500 }),
      ffmpeg: (args, options) => {
        runs += 1
        return runFfmpeg(args, options)
      },
    })
    const [first, same] = await Promise.all([counted.smallThumbnail(record), counted.smallThumbnail(record)])
    expect(first).toBe(counted.smallThumbnailFile(record))
    expect(same).toBe(first)
    expect(runs).toBe(1)
    expect(
      readFileSync(first ?? '')
        .subarray(8, 12)
        .toString(),
    ).toBe('WEBP')
    expect(await ffprobe(first ?? '')).toMatchObject({ width: 228, height: 128 })
    expect(await counted.smallThumbnail(record)).toBe(first)
    expect(runs).toBe(1)
    expect(await counted.smallThumbnail({ hash: 'f'.repeat(64) })).toBeNull()
    const still = byName('still.png')
    await settle(still)
    expect(await ffprobe((await counted.smallThumbnail(still)) ?? '')).toMatchObject({ width: 64, height: 48 })
    await counted.close()
  })

  it('小图缩失败时回 null（接口回落到缩略图），同一个素材不再反复试', async () => {
    const record = byName('clip.mp4')
    await settle(record)
    let runs = 0
    const broken = new DerivedFiles({
      cacheDir: path.join(scratch.dir, 'cache'),
      source: (item) => env.gate.path(item.fileKey),
      settings: () => ({ previewWidth: 160, previewBitrate: 500 }),
      ffmpeg: async () => {
        runs += 1
        return { ok: false, error: 'no webp' }
      },
    })
    expect(await broken.smallThumbnail(record)).toBeNull()
    expect(await broken.smallThumbnail(record)).toBeNull()
    expect(runs).toBe(1)
    expect(existsSync(broken.smallThumbnailFile(record))).toBe(false)
    expect(existsSync(broken.thumbnailFile(record))).toBe(true)
    await broken.close()
  })
})
