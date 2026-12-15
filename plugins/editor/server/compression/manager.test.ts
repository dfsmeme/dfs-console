import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CompressionStatus, MediaKind } from '../../shared/api.ts'
import type { VideoProbe } from '../probe.ts'
import type { EncodeJob, Encoder } from './encoders.ts'
import { type CompressionConfig, keepOriginalMarkerFor, outputFileFor, profileKey, profileOf } from './kinds.ts'
import { CompressionManager, type CompressionManagerOptions } from './manager.ts'

const config: CompressionConfig = {
  enabled: true,
  videoWidth: 1280,
  videoBitrate: 1500,
  audioBitrate: 96,
  imageMaxSide: 1920,
  concurrency: 2,
}

const h264: VideoProbe = { codec: 'h264', pixelFormat: 'yuv420p', width: 1920, height: 1080, alpha: false }
const SOURCE_BYTES = 1000

interface EncoderOptions {
  fail?: string[]
  hold?: string[]
  larger?: string[]
  delay?: number
}

function fakeEncoder(publicDir: string, options: EncoderOptions = {}) {
  const jobs: EncodeJob[] = []
  const aborted: string[] = []
  const held = new Map<string, () => void>()
  const holds = new Map<string, number>()
  const holdWaiters = new Set<{ name: string; count: number; resolve: () => void }>()
  let active = 0
  let maxActive = 0
  const noteHold = (name: string) => {
    holds.set(name, (holds.get(name) ?? 0) + 1)
    for (const waiter of [...holdWaiters]) {
      if ((holds.get(waiter.name) ?? 0) < waiter.count) continue
      holdWaiters.delete(waiter)
      waiter.resolve()
    }
  }
  const encode: Encoder = async (job, signal) => {
    const rel = path.relative(publicDir, job.src).split(path.sep).join('/')
    const name = path.basename(job.src)
    jobs.push(job)
    active++
    maxActive = Math.max(maxActive, active)
    try {
      if (options.hold?.includes(name)) {
        let release = () => {}
        const outcome = await new Promise<'released' | 'aborted'>((resolve) => {
          release = () => resolve('released')
          held.set(name, release)
          if (signal.aborted) resolve('aborted')
          signal.addEventListener('abort', () => resolve('aborted'))
          noteHold(name)
        })
        if (held.get(name) === release) held.delete(name)
        if (outcome === 'aborted') {
          aborted.push(rel)
          return { ok: false, error: 'aborted' }
        }
      } else {
        await new Promise((resolve) => setTimeout(resolve, options.delay ?? 2))
      }
      if (options.fail?.includes(name)) return { ok: false, error: 'boom: 解码失败' }
      const bytes = options.larger?.includes(name) ? SOURCE_BYTES * 2 : 10
      writeFileSync(job.out, `${job.profile.kind}:${name}`.padEnd(bytes, '.'))
      return { ok: true }
    } finally {
      active--
    }
  }
  return {
    encode,
    jobs,
    aborted,
    rels: () => jobs.map((job) => path.relative(publicDir, job.src).split(path.sep).join('/')),
    release: (name: string) => held.get(name)?.(),
    holding: (name: string, count = 1) =>
      (holds.get(name) ?? 0) >= count
        ? Promise.resolve()
        : new Promise<void>((resolve) => holdWaiters.add({ name, count, resolve })),
    maxActive: () => maxActive,
  }
}

function statusWatch() {
  const waiters = new Set<{ test: (status: CompressionStatus) => boolean; resolve: () => void }>()
  return {
    onStatus: (status: CompressionStatus) => {
      for (const waiter of [...waiters]) {
        if (!waiter.test(status)) continue
        waiters.delete(waiter)
        waiter.resolve()
      }
    },
    reached: (manager: CompressionManager, test: (status: CompressionStatus) => boolean) =>
      test(manager.status()) ? Promise.resolve() : new Promise<void>((resolve) => waiters.add({ test, resolve })),
  }
}

describe('CompressionManager', () => {
  let root: string
  let publicDir: string
  let cacheDir: string
  let managers: CompressionManager[]
  const probes: Record<string, VideoProbe> = {}
  const probe = async (file: string) => probes[path.basename(file)] ?? h264

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'editor-compress-'))
    publicDir = path.join(root, 'public')
    cacheDir = path.join(root, 'cache')
    mkdirSync(publicDir, { recursive: true })
    managers = []
    for (const key of Object.keys(probes)) delete probes[key]
  })

  afterEach(async () => {
    await Promise.all(managers.map((manager) => manager.close()))
    rmSync(root, { recursive: true, force: true })
  })

  function source(rel: string, bytes = SOURCE_BYTES) {
    const file = path.join(publicDir, ...rel.split('/'))
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, Buffer.alloc(bytes))
    const past = Date.now() / 1000 - 60
    utimesSync(file, past, past)
    return file
  }

  function olderThan(file: string, src: string) {
    const time = statSync(src).mtimeMs / 1000 - 10
    utimesSync(file, time, time)
  }

  function make(overrides: Partial<CompressionManagerOptions> = {}) {
    const manager = new CompressionManager({
      publicDir,
      cacheDir,
      config,
      probe,
      statusIntervalMs: 0,
      servedIntervalMs: 0,
      debounceMs: 20,
      ...overrides,
    })
    managers.push(manager)
    return manager
  }

  function out(manager: CompressionManager, rel: string, kind: MediaKind, next = config) {
    return outputFileFor(manager.compressedDir, rel, kind, profileKey(profileOf(kind, next)))
  }

  it('旧探测记录漏判透明通道时，即使磁盘上有压缩版也只给原片', async () => {
    const rel = 'alpha.mov'
    const { size, mtimeMs } = statSync(source(rel))
    const manager = make()
    const compressed = out(manager, rel, 'video')
    mkdirSync(path.dirname(compressed), { recursive: true })
    writeFileSync(compressed, 'old preview')
    const record = { size, mtimeMs, probe: { ...h264, pixelFormat: 'bgra' } }
    writeFileSync(path.join(cacheDir, 'probe.json'), JSON.stringify({ [rel]: record }))
    await manager.scan()
    expect(await manager.videoVersions()).toEqual({})
    expect(await manager.choose(rel, { remote: true, version: 0 })).toEqual({ kind: 'original', pending: false })
  })

  it('视频、音频、图片、字体都做；带透明的视频、gif、svg、woff2 不做；先字体、图片、音频，最后视频', async () => {
    for (const rel of [
      'clips/a.mp4',
      'clips/b.mov',
      'clips/alpha.webm',
      'voice/c.wav',
      'sfx/d.mp3',
      'img/e.jpg',
      'img/f.png',
      'img/g.gif',
      'img/h.svg',
      'fonts/i.ttf',
      'fonts/j.otf',
      'fonts/k.woff2',
      'notes.txt',
    ]) {
      source(rel)
    }
    probes['alpha.webm'] = { ...h264, codec: 'vp9', alpha: true }
    const encoder = fakeEncoder(publicDir)
    const manager = make({ encode: encoder.encode, config: { ...config, concurrency: 1 } })
    await manager.scan()
    await manager.whenIdle()
    expect(encoder.rels()).toEqual([
      'fonts/i.ttf',
      'fonts/j.otf',
      'img/e.jpg',
      'img/f.png',
      'sfx/d.mp3',
      'voice/c.wav',
      'clips/a.mp4',
      'clips/b.mov',
    ])
    expect(encoder.maxActive()).toBe(1)
    expect(manager.status()).toMatchObject({
      total: 8,
      ready: 8,
      running: [],
      queued: 0,
      pending: [],
      failed: [],
      kinds: {
        font: { total: 2, ready: 2 },
        image: { total: 2, ready: 2 },
        audio: { total: 2, ready: 2 },
        video: { total: 2, ready: 2 },
      },
    })
    const video = out(manager, 'clips/b.mov', 'video')
    expect(readFileSync(video, 'utf8')).toMatch(/^video:b\.mov/)
    expect(encoder.jobs.find((job) => job.src.endsWith('b.mov'))?.profile).toEqual(profileOf('video', config))
    const leftovers = (await readdir(path.dirname(video))).filter((name) => name.endsWith('.part'))
    expect(leftovers).toEqual([])
    expect(await manager.choose('clips/b.mov', { remote: false })).toEqual({ kind: 'compressed', file: video })
    expect(await manager.choose('img/g.gif', { remote: true })).toEqual({ kind: 'original', pending: false })
    expect(await manager.choose('clips/alpha.webm', { remote: true })).toEqual({ kind: 'original', pending: false })
  })

  it('同时最多几个按设置，调大马上多开，调小不打断正在压的', async () => {
    for (const name of ['a', 'b', 'c', 'd']) source(`clips/${name}.mp4`)
    const encoder = fakeEncoder(publicDir, { hold: ['a.mp4', 'b.mp4', 'c.mp4', 'd.mp4'] })
    const manager = make({ encode: encoder.encode, config: { ...config, concurrency: 1 } })
    await manager.scan()
    expect(manager.status()).toMatchObject({ running: ['clips/a.mp4'], queued: 3 })
    manager.configure({ ...config, concurrency: 3 })
    expect(manager.status()).toMatchObject({ running: ['clips/a.mp4', 'clips/b.mp4', 'clips/c.mp4'], queued: 1 })
    manager.configure({ ...config, concurrency: 1 })
    expect(manager.status().running).toHaveLength(3)
    expect(encoder.aborted).toEqual([])
  })

  it('压出来不比原文件小就记下"用原文件"，不再重压；原文件改了再试', async () => {
    const font = source('fonts/big.ttf')
    const encoder = fakeEncoder(publicDir, { larger: ['big.ttf'] })
    const manager = make({ encode: encoder.encode })
    await manager.scan()
    await manager.whenIdle()
    const key = profileKey(profileOf('font', config))
    expect(existsSync(out(manager, 'fonts/big.ttf', 'font'))).toBe(false)
    expect(existsSync(keepOriginalMarkerFor(manager.compressedDir, 'fonts/big.ttf', key))).toBe(true)
    expect(manager.status()).toMatchObject({ total: 1, ready: 1, pending: [] })
    expect(await manager.choose('fonts/big.ttf', { remote: true })).toEqual({ kind: 'original', pending: false })

    const restarted = make({ encode: encoder.encode })
    await restarted.scan()
    await restarted.whenIdle()
    expect(encoder.rels()).toEqual(['fonts/big.ttf'])

    olderThan(keepOriginalMarkerFor(manager.compressedDir, 'fonts/big.ttf', key), font)
    await restarted.scan()
    await restarted.whenIdle()
    expect(encoder.rels()).toEqual(['fonts/big.ttf', 'fonts/big.ttf'])
  })

  it('失败时删掉 .part、记下错误，原文件不变就不重试；照常给原文件，从别的机器来也不等', async () => {
    source('clips/bad.mp4')
    const encoder = fakeEncoder(publicDir, { fail: ['bad.mp4'] })
    const manager = make({ encode: encoder.encode, holdMs: 5000 })
    await manager.scan()
    await manager.whenIdle()
    expect(manager.status()).toMatchObject({
      total: 1,
      ready: 0,
      pending: [],
      failed: [{ path: 'clips/bad.mp4', error: 'boom: 解码失败' }],
    })
    expect(await readdir(path.dirname(out(manager, 'clips/bad.mp4', 'video')))).toEqual([])
    expect(await manager.choose('clips/bad.mp4', { remote: true })).toEqual({ kind: 'original', pending: false })
    await manager.scan()
    await manager.whenIdle()
    expect(encoder.rels()).toEqual(['clips/bad.mp4'])
  })

  it('原文件比压缩版新时压缩版失效：本机先给原文件，重扫后重压', async () => {
    const src = source('img/a.png')
    const encoder = fakeEncoder(publicDir)
    const manager = make({ encode: encoder.encode })
    await manager.scan()
    await manager.whenIdle()
    const file = out(manager, 'img/a.png', 'image')
    olderThan(file, src)
    expect(await manager.choose('img/a.png', { remote: false })).toEqual({ kind: 'original', pending: true })
    expect(await manager.compressedFile('img/a.png')).toBeNull()
    await vi.waitFor(() => expect(encoder.rels()).toEqual(['img/a.png', 'img/a.png']))
    await manager.whenIdle()
    expect(await manager.choose('img/a.png', { remote: false })).toEqual({ kind: 'compressed', file })
  })

  it('做好一个就报一次这个文件；重启后第一次扫到已有的不报（已经在用）', async () => {
    source('img/a.jpg')
    source('img/b.gif')
    const switched: string[][] = []
    const servedAtSwitch: Promise<string | null>[] = []
    const first: CompressionManager = make({
      encode: fakeEncoder(publicDir).encode,
      onServedChange: (files) => {
        servedAtSwitch.push(first.compressedFile('img/a.jpg'))
        return switched.push(files)
      },
    })
    expect(await first.choose('img/a.jpg', { remote: false })).toEqual({ kind: 'original', pending: true })
    await first.scan()
    await first.whenIdle()
    expect(switched).toEqual([['img/a.jpg']])
    expect(await Promise.all(servedAtSwitch)).toEqual([out(first, 'img/a.jpg', 'image')])

    const restarted: string[][] = []
    const second = make({ encode: fakeEncoder(publicDir).encode, onServedChange: (files) => restarted.push(files) })
    expect(await second.choose('img/a.jpg', { remote: false })).toMatchObject({ kind: 'compressed' })
    await second.scan()
    await second.whenIdle()
    expect(restarted).toEqual([])
    expect(second.status()).toMatchObject({ total: 1, ready: 1 })
  })

  it('扫描途中做好的文件按做好的结果算，不按扫描开始时读到的旧状态撤下、重做、再报一次', async () => {
    source('img/a.jpg')
    const switched: string[][] = []
    const encoder = fakeEncoder(publicDir, { hold: ['a.jpg'] })
    const manager = make({ encode: encoder.encode, onServedChange: (files) => switched.push(files) })
    await manager.scan()
    await encoder.holding('a.jpg')
    const rescan = manager.scan()
    encoder.release('a.jpg')
    await rescan
    await manager.whenIdle()
    expect(encoder.rels()).toEqual(['img/a.jpg'])
    expect(switched).toEqual([['img/a.jpg']])
    expect(manager.status()).toMatchObject({ total: 1, ready: 1 })
  })

  it('本机：做好的压缩版推出去之前一律给原文件，推出去以后只给 ?v= 不小于那一版的；重来的再推一次', async () => {
    const src = source('img/a.png')
    const switched: string[][] = []
    let releaseFlush = () => {}
    const flushed = new Promise<void>((resolve) => {
      releaseFlush = resolve
    })
    const manager = make({
      encode: fakeEncoder(publicDir).encode,
      servedIntervalMs: 60_000,
      onServedChange: (files) => {
        switched.push(files)
        releaseFlush()
        return 10 + switched.length
      },
    })
    await manager.scan()
    await manager.whenIdle()
    await flushed
    const file = out(manager, 'img/a.png', 'image')
    expect(manager.publishedVersions()).toEqual({ 'img/a.png': 11 })
    for (const version of [0, 10]) {
      expect(await manager.choose('img/a.png', { remote: false, version })).toEqual({ kind: 'original', pending: true })
    }
    expect(await manager.choose('img/a.png', { remote: false, version: 11 })).toEqual({ kind: 'compressed', file })
    expect(await manager.choose('img/a.png', { remote: true })).toEqual({ kind: 'compressed', file })

    olderThan(file, src)
    await manager.scan()
    expect(manager.publishedVersions()).toEqual({})
    await manager.whenIdle()
    expect(await manager.choose('img/a.png', { remote: false, version: 11 })).toEqual({
      kind: 'original',
      pending: true,
    })
    expect(await manager.choose('img/a.png', { remote: true })).toEqual({ kind: 'compressed', file })
  })

  it('原文件的时间比现在还晚时，做好的压缩版也算比它新，不会一直重压', async () => {
    const src = source('img/future.png')
    const future = Date.now() / 1000 + 3600
    utimesSync(src, future, future)
    const encoder = fakeEncoder(publicDir)
    const manager = make({ encode: encoder.encode })
    await manager.scan()
    await manager.whenIdle()
    expect(await manager.choose('img/future.png', { remote: false })).toMatchObject({ kind: 'compressed' })
    await manager.scan()
    await manager.whenIdle()
    expect(encoder.rels()).toEqual(['img/future.png'])
  })

  it('ffprobe 结果缓存在磁盘上，已有有效压缩版时不重做', async () => {
    source('clips/a.mp4')
    let probed = 0
    const counting = async (file: string) => {
      probed++
      return probe(file)
    }
    const first = make({ probe: counting, encode: fakeEncoder(publicDir).encode })
    await first.scan()
    await first.whenIdle()
    const encoder = fakeEncoder(publicDir)
    const second = make({ probe: counting, encode: encoder.encode })
    await second.scan()
    await second.whenIdle()
    expect(encoder.rels()).toEqual([])
    expect(probed).toBe(1)
  })

  describe('设置改了', () => {
    it('关掉：清空队列、停掉正在压的，在用的换回原文件并报出来，文件留着；再打开直接用上', async () => {
      source('clips/a.mp4')
      source('clips/b.mp4')
      const switched: string[][] = []
      const encoder = fakeEncoder(publicDir, { hold: ['b.mp4'] })
      const status = statusWatch()
      const manager = make({
        encode: encoder.encode,
        onServedChange: (files) => switched.push(files),
        onStatus: status.onStatus,
      })
      await manager.scan()
      await encoder.holding('b.mp4')
      await status.reached(manager, (current) => current.ready === 1)
      const file = out(manager, 'clips/a.mp4', 'video')
      manager.configure({ ...config, enabled: false })
      await manager.whenIdle()
      expect(encoder.aborted).toEqual(['clips/b.mp4'])
      expect(manager.status()).toMatchObject({ enabled: false, total: 0, ready: 0, running: [], queued: 0 })
      expect(await manager.choose('clips/a.mp4', { remote: true })).toEqual({ kind: 'original', pending: false })
      expect(switched.at(-1)).toEqual(['clips/a.mp4'])
      expect(existsSync(file)).toBe(true)
      expect(existsSync(`${out(manager, 'clips/b.mp4', 'video')}.part`)).toBe(false)
      manager.configure(config)
      await vi.waitFor(() => expect(encoder.rels().sort()).toEqual(['clips/a.mp4', 'clips/b.mp4', 'clips/b.mp4']))
      expect(switched.at(-1)).toEqual(['clips/a.mp4'])
      const reopened = switched.length
      expect(await manager.choose('clips/a.mp4', { remote: false, version: reopened - 1 })).toEqual({
        kind: 'original',
        pending: true,
      })
      expect(await manager.choose('clips/a.mp4', { remote: false, version: reopened })).toEqual({
        kind: 'compressed',
        file,
      })
    })

    it('视频宽度改了：只有视频换回原文件、按新档重压，做好后删掉旧档的；别的类不动', async () => {
      source('clips/a.mp4')
      source('img/b.png')
      const switched: string[][] = []
      const encoder = fakeEncoder(publicDir)
      const manager = make({ encode: encoder.encode, onServedChange: (files) => switched.push(files) })
      await manager.scan()
      await manager.whenIdle()
      const old = out(manager, 'clips/a.mp4', 'video')
      const next = { ...config, videoWidth: 1920 }
      switched.length = 0
      manager.configure(next)
      expect(await manager.choose('clips/a.mp4', { remote: false })).toEqual({ kind: 'original', pending: true })
      expect(switched).toEqual([['clips/a.mp4']])
      await manager.whenIdle()
      expect(encoder.rels().slice(0, 2).sort()).toEqual(['clips/a.mp4', 'img/b.png'])
      expect(encoder.rels().slice(2)).toEqual(['clips/a.mp4'])
      expect(encoder.jobs.at(-1)?.profile).toMatchObject({ kind: 'video', width: 1920 })
      const fresh = out(manager, 'clips/a.mp4', 'video', next)
      expect(await manager.choose('clips/a.mp4', { remote: false, version: 1 })).toEqual({
        kind: 'original',
        pending: true,
      })
      expect(await manager.choose('clips/a.mp4', { remote: false, version: 2 })).toEqual({
        kind: 'compressed',
        file: fresh,
      })
      expect(existsSync(old)).toBe(false)
      expect(await manager.compressedFile('img/b.png')).toBe(out(manager, 'img/b.png', 'image'))
      expect(switched).toEqual([['clips/a.mp4'], ['clips/a.mp4']])
    })

    it('音频码率改了：音频和视频都重压，图片和字体不动；停掉按旧档正在压的', async () => {
      source('clips/a.mp4')
      source('voice/b.wav')
      source('img/c.jpg')
      source('fonts/d.ttf')
      const encoder = fakeEncoder(publicDir, { hold: ['a.mp4'] })
      const status = statusWatch()
      const manager = make({ encode: encoder.encode, onStatus: status.onStatus })
      await manager.scan()
      await encoder.holding('a.mp4')
      await status.reached(manager, (current) => current.ready === 3)
      const next = { ...config, audioBitrate: 128 }
      manager.configure(next)
      await encoder.holding('a.mp4', 2)
      expect(encoder.rels().filter((rel) => rel === 'clips/a.mp4')).toHaveLength(2)
      expect(encoder.aborted).toEqual(['clips/a.mp4'])
      const videoJobs = () => encoder.jobs.filter((job) => job.profile.kind === 'video').map((job) => job.profile)
      expect(videoJobs().at(-1)).toMatchObject({ audioBitrate: 128 })
      encoder.release('a.mp4')
      await manager.whenIdle()
      expect(encoder.rels().sort()).toEqual([
        'clips/a.mp4',
        'clips/a.mp4',
        'fonts/d.ttf',
        'img/c.jpg',
        'voice/b.wav',
        'voice/b.wav',
      ])
      expect(videoJobs()).toMatchObject([{ audioBitrate: 96 }, { audioBitrate: 128 }])
      expect(manager.status()).toMatchObject({ total: 4, ready: 4 })
    })

    it('图片的最长边改了：图片重压，换回旧值时旧档已经删了也会重压', async () => {
      source('img/a.jpg')
      const encoder = fakeEncoder(publicDir)
      const manager = make({ encode: encoder.encode })
      await manager.scan()
      await manager.whenIdle()
      manager.configure({ ...config, imageMaxSide: 1080 })
      await manager.whenIdle()
      expect(encoder.jobs.map((job) => job.profile)).toEqual([
        { kind: 'image', maxSide: 1920 },
        { kind: 'image', maxSide: 1080 },
      ])
      manager.configure(config)
      await manager.whenIdle()
      expect(encoder.jobs).toHaveLength(3)
    })
  })

  describe('从别的机器来的请求', () => {
    it('还没压好：挪到队头、槽位满了也多开一个，挂着等，压好了给压缩版', async () => {
      source('clips/long.mp4')
      source('img/z.png')
      const encoder = fakeEncoder(publicDir, { hold: ['long.mp4'] })
      const manager = make({ encode: encoder.encode, config: { ...config, concurrency: 1 } })
      await manager.scan()
      await vi.waitFor(() => expect(manager.status().running).toEqual(['img/z.png']))
      await vi.waitFor(() => expect(manager.status().running).toEqual(['clips/long.mp4']))
      source('img/a.png')
      source('fonts/late.ttf')
      await manager.scan()
      expect(manager.status()).toMatchObject({ running: ['clips/long.mp4'], queued: 2 })
      const choice = await manager.choose('img/a.png', { remote: true })
      expect(choice).toEqual({ kind: 'compressed', file: out(manager, 'img/a.png', 'image') })
      expect(encoder.rels()).toEqual(['img/z.png', 'clips/long.mp4', 'img/a.png'])
      expect(manager.status()).toMatchObject({ running: ['clips/long.mp4'], queued: 1 })
      await vi.waitFor(() => expect(encoder.rels()).toContain('clips/long.mp4'))
      encoder.release('long.mp4')
      await manager.whenIdle()
      expect(encoder.rels().at(-1)).toBe('fonts/late.ttf')
    })

    it('等到时限还没好就不给了（回 503），不给原文件', async () => {
      source('clips/slow.mp4')
      const encoder = fakeEncoder(publicDir, { hold: ['slow.mp4'] })
      const manager = make({ encode: encoder.encode, holdMs: 60 })
      await manager.scan()
      const started = Date.now()
      expect(await manager.choose('clips/slow.mp4', { remote: true })).toEqual({ kind: 'unavailable' })
      expect(Date.now() - started).toBeGreaterThanOrEqual(55)
      expect(manager.status().pending).toEqual(['clips/slow.mp4'])
    })

    it('请求断了就不再等', async () => {
      source('clips/slow.mp4')
      const encoder = fakeEncoder(publicDir, { hold: ['slow.mp4'] })
      const manager = make({ encode: encoder.encode })
      await manager.scan()
      const controller = new AbortController()
      const waiting = manager.choose('clips/slow.mp4', { remote: true, signal: controller.signal })
      controller.abort()
      expect(await waiting).toEqual({ kind: 'unavailable' })
    })

    it('启动后还没扫完、或刚加的文件还在防抖：马上扫，然后接着等', async () => {
      source('img/a.png')
      const manager = make({ encode: fakeEncoder(publicDir).encode, debounceMs: 60_000 })
      expect(await manager.choose('img/a.png', { remote: true })).toEqual({
        kind: 'compressed',
        file: out(manager, 'img/a.png', 'image'),
      })
      source('img/new.png')
      manager.scheduleScan()
      expect(await manager.choose('img/new.png', { remote: true })).toMatchObject({ kind: 'compressed' })
    })

    it('不做压缩版的、扫过也认不出来的照常给原文件', async () => {
      source('img/a.gif')
      source('data.json')
      const manager = make({ encode: fakeEncoder(publicDir).encode })
      await manager.scan()
      expect(await manager.choose('img/a.gif', { remote: true })).toEqual({ kind: 'original', pending: false })
      expect(await manager.choose('data.json', { remote: true })).toEqual({ kind: 'original', pending: false })
      expect(await manager.choose('missing.png', { remote: true })).toEqual({ kind: 'original', pending: false })
    })

    it('等着的时候压缩关了：给原文件', async () => {
      source('clips/slow.mp4')
      const encoder = fakeEncoder(publicDir, { hold: ['slow.mp4'] })
      const manager = make({ encode: encoder.encode })
      await manager.scan()
      const waiting = manager.choose('clips/slow.mp4', { remote: true })
      manager.configure({ ...config, enabled: false })
      expect(await waiting).toEqual({ kind: 'original', pending: false })
    })
  })

  it('本机的请求没压好时给原文件，并把它排到前面', async () => {
    for (const name of ['a', 'b', 'c']) source(`img/${name}.png`)
    const encoder = fakeEncoder(publicDir, { hold: ['a.png'] })
    const manager = make({ encode: encoder.encode, config: { ...config, concurrency: 1 } })
    await manager.scan()
    expect(await manager.choose('img/c.png', { remote: false })).toEqual({ kind: 'original', pending: true })
    await vi.waitFor(() => expect(encoder.rels()).toEqual(['img/a.png']))
    encoder.release('a.png')
    await manager.whenIdle()
    expect(encoder.rels()).toEqual(['img/a.png', 'img/c.png', 'img/b.png'])
  })

  it('启动时删掉旧版本的 proxies/ 和压了一半的 .part', async () => {
    source('clips/a.mp4')
    const legacy = path.join(cacheDir, 'proxies', 'w1280', 'clips', 'a.mp4.mp4')
    mkdirSync(path.dirname(legacy), { recursive: true })
    writeFileSync(legacy, 'old proxy')
    const manager = make({ encode: fakeEncoder(publicDir).encode })
    const part = `${out(manager, 'clips/old.mp4', 'video')}.part`
    mkdirSync(path.dirname(part), { recursive: true })
    writeFileSync(part, 'half')
    manager.start()
    await vi.waitFor(() => expect(manager.status()).toMatchObject({ scanning: false, total: 1, ready: 1 }))
    expect(existsSync(path.join(cacheDir, 'proxies'))).toBe(false)
    expect(existsSync(part)).toBe(false)
  })

  it('一秒内做好的合成一次报，第一遍压的时候页面不用每个文件重挂一次', async () => {
    for (const name of ['a', 'b', 'c', 'd', 'e']) source(`img/${name}.png`)
    const switched: string[][] = []
    const manager = make({
      encode: fakeEncoder(publicDir).encode,
      servedIntervalMs: 200,
      onServedChange: (files) => switched.push(files),
    })
    await manager.scan()
    await manager.whenIdle()
    await vi.waitFor(() =>
      expect(switched.flat().sort()).toEqual(['img/a.png', 'img/b.png', 'img/c.png', 'img/d.png', 'img/e.png']),
    )
    expect(switched.length).toBeLessThan(5)
  })

  it('状态按间隔合并推送，最后一次是最新的', async () => {
    for (const name of ['a', 'b', 'c', 'd']) source(`img/${name}.png`)
    const statuses: number[] = []
    const manager = make({
      encode: fakeEncoder(publicDir).encode,
      statusIntervalMs: 30,
      onStatus: (status) => statuses.push(status.ready),
    })
    await manager.scan()
    await manager.whenIdle()
    await vi.waitFor(() => expect(statuses.at(-1)).toBe(4))
    expect(statuses.length).toBeLessThan(10)
  })
})
