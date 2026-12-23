import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { setPriority } from 'node:os'
import path from 'node:path'
import { ASSET_SMALL_SIDE, copyOf } from '@dfs/contracts'
import type { AssetsSettings, DerivedState, DerivedStatus } from '../shared/api.ts'
import { WAVEFORM_PEAKS } from '../shared/api.ts'
import { deriveCopy } from './copy/derive.ts'
import type { AssetRecord } from './library.ts'
import { originalPlayable } from './probe.ts'

const ERROR_TAIL = 1500
export const THUMB_WIDTH = 480
const IMAGE_PREVIEW_SIDE = 2048
const AUDIO_PREVIEW_KBPS = 128
const WAVEFORM_RATE = 8000
const WAVEFORM_STEP = 80
const FAST_CONCURRENCY = 2
const SMALL_WEBP_QUALITY = 80

export type FfmpegRun = (
  args: string[],
  options: { signal?: AbortSignal; onStdout?: (chunk: Buffer) => void },
) => Promise<{ ok: true } | { ok: false; error: string }>

export const runFfmpeg: FfmpegRun = (args, options) =>
  new Promise((resolve) => {
    const child = spawn('ffmpeg', args, {
      windowsHide: true,
      stdio: ['ignore', options.onStdout ? 'pipe' : 'ignore', 'pipe'],
      signal: options.signal,
    })
    if (child.pid) {
      try {
        setPriority(child.pid, 10)
      } catch {}
    }
    let stderr = ''
    if (options.onStdout) child.stdout?.on('data', options.onStdout)
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-ERROR_TAIL)
    })
    child.on('error', (error) => resolve({ ok: false, error: `${stderr}\n${error.message}`.trim() }))
    child.on('close', (code) =>
      resolve(code === 0 ? { ok: true } : { ok: false, error: stderr.trim() || copyOf(deriveCopy).ffmpegExit(code) }),
    )
  })

export function lastLine(text: string) {
  return text.trim().split('\n').at(-1)?.trim().slice(0, 300) ?? ''
}

export function thumbnailTime(duration: number | null) {
  if (!duration) return 0
  return Math.round(Math.min(duration * 0.1, 10) * 1000) / 1000
}

export function thumbnailArgs(src: string, out: string, seconds: number | null) {
  const seek = seconds === null ? [] : ['-ss', seconds.toFixed(3)]
  return [
    '-v',
    'error',
    '-nostdin',
    '-y',
    ...seek,
    '-i',
    src,
    '-frames:v',
    '1',
    '-vf',
    `scale='min(${THUMB_WIDTH},iw)':-2`,
    '-q:v',
    '4',
    '-f',
    'image2',
    out,
  ]
}

export const SMALL_SCALE = `scale=w='min(${THUMB_WIDTH},iw)':h=-2,scale=w='if(gte(iw,ih),-2,min(${ASSET_SMALL_SIDE},iw))':h='if(gte(iw,ih),min(${ASSET_SMALL_SIDE},ih),-2)'`

export function smallThumbnailArgs(src: string, out: string) {
  return [
    '-v',
    'error',
    '-nostdin',
    '-y',
    '-i',
    src,
    '-frames:v',
    '1',
    '-vf',
    SMALL_SCALE,
    '-c:v',
    'libwebp',
    '-quality',
    String(SMALL_WEBP_QUALITY),
    '-f',
    'webp',
    out,
  ]
}

export function videoPreviewArgs(src: string, out: string, settings: AssetsSettings) {
  const side = settings.previewWidth
  const kbps = settings.previewBitrate
  return [
    '-v',
    'error',
    '-nostdin',
    '-y',
    '-i',
    src,
    '-map',
    '0:v:0',
    '-map',
    '0:a:0?',
    '-vf',
    `scale='if(gte(iw,ih),min(${side},iw),-2)':'if(gte(iw,ih),-2,min(${side},ih))',format=yuv420p`,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '23',
    '-maxrate',
    `${kbps}k`,
    '-bufsize',
    `${kbps * 2}k`,
    '-force_key_frames',
    'expr:gte(t,n_forced*1)',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    '-nostats',
    '-f',
    'mp4',
    out,
  ]
}

export function audioPreviewArgs(src: string, out: string) {
  return [
    '-v',
    'error',
    '-nostdin',
    '-y',
    '-i',
    src,
    '-map',
    '0:a:0',
    '-vn',
    '-c:a',
    'aac',
    '-b:a',
    `${AUDIO_PREVIEW_KBPS}k`,
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    '-nostats',
    '-f',
    'mp4',
    out,
  ]
}

export function imagePreviewArgs(src: string, out: string) {
  return [
    '-v',
    'error',
    '-nostdin',
    '-y',
    '-i',
    src,
    '-frames:v',
    '1',
    '-vf',
    `scale='min(${IMAGE_PREVIEW_SIDE},iw)':-2`,
    '-c:v',
    'libwebp',
    '-quality',
    '85',
    '-f',
    'webp',
    out,
  ]
}

export function waveformArgs(src: string) {
  return [
    '-v',
    'error',
    '-nostdin',
    '-i',
    src,
    '-map',
    '0:a:0',
    '-ac',
    '1',
    '-ar',
    String(WAVEFORM_RATE),
    '-f',
    'f32le',
    '-',
  ]
}

export class PeakCollector {
  #peaks: number[] = []
  #current = 0
  #count = 0
  #carry: Buffer = Buffer.alloc(0)

  push(chunk: Buffer) {
    const data = this.#carry.length ? Buffer.concat([this.#carry, chunk]) : chunk
    const usable = data.length - (data.length % 4)
    for (let offset = 0; offset < usable; offset += 4) {
      const value = Math.abs(data.readFloatLE(offset))
      if (value > this.#current) this.#current = value
      this.#count += 1
      if (this.#count === WAVEFORM_STEP) this.#flush()
    }
    this.#carry = data.subarray(usable)
  }

  #flush() {
    this.#peaks.push(Math.min(1, this.#current))
    this.#current = 0
    this.#count = 0
  }

  finish(buckets = WAVEFORM_PEAKS) {
    if (this.#count > 0) this.#flush()
    return downsample(this.#peaks, buckets)
  }
}

export function downsample(peaks: number[], buckets: number) {
  if (peaks.length <= buckets) return peaks.map((value) => Math.round(value * 1000) / 1000)
  const result: number[] = []
  for (let index = 0; index < buckets; index++) {
    const from = Math.floor((index * peaks.length) / buckets)
    const to = Math.max(from + 1, Math.floor(((index + 1) * peaks.length) / buckets))
    let max = 0
    for (let at = from; at < to; at++) max = Math.max(max, peaks[at] ?? 0)
    result.push(Math.round(max * 1000) / 1000)
  }
  return result
}

export function parseProgress(text: string, duration: number | null) {
  if (!duration) return null
  const matches = [...text.matchAll(/out_time_(?:us|ms)=(\d+)/g)]
  const last = matches.at(-1)?.[1]
  if (!last) return null
  return Math.max(0, Math.min(0.99, Number(last) / 1_000_000 / duration))
}

type Work = 'thumbnail' | 'waveform' | 'preview'

export interface DerivedNeeds {
  thumbnail: boolean
  waveform: boolean
  preview: boolean
}

export function needsFor(record: AssetRecord): DerivedNeeds {
  const playable = originalPlayable(record.media, record.ext, record.info)
  switch (record.media) {
    case 'video':
      return { thumbnail: true, waveform: false, preview: true }
    case 'audio':
      return { thumbnail: false, waveform: true, preview: !playable }
    case 'image':
      return { thumbnail: record.ext !== '.svg', waveform: false, preview: !playable }
    default:
      return { thumbnail: false, waveform: false, preview: false }
  }
}

interface Task {
  state: 'pending' | 'running' | 'failed'
  progress: number | null
  error: string | null
}

export class Queue {
  #running = 0
  readonly #waiting: (() => void)[] = []
  readonly #limit: number

  constructor(limit: number) {
    this.#limit = limit
  }

  async run<T>(job: () => Promise<T>): Promise<T> {
    if (this.#running >= this.#limit) await new Promise<void>((resolve) => this.#waiting.push(resolve))
    else this.#running += 1
    try {
      return await job()
    } finally {
      const next = this.#waiting.shift()
      if (next) next()
      else this.#running -= 1
    }
  }
}

export interface DerivedStorage {
  readonly moving: boolean
  readSignal(): AbortSignal
  whenWritable(signal?: AbortSignal): Promise<void>
}

export interface DerivedOptions {
  cacheDir: string
  storage?: DerivedStorage
  source: (record: AssetRecord) => string
  settings: () => AssetsSettings
  onChange?: (record: AssetRecord, status: DerivedStatus, revision: number) => void
  ffmpeg?: FfmpegRun
  previewConcurrency?: number
}

export class DerivedFiles {
  readonly #options: DerivedOptions
  readonly #ffmpeg: FfmpegRun
  readonly #tasks = new Map<string, Task>()
  readonly #fast = new Queue(FAST_CONCURRENCY)
  readonly #slow: Queue
  readonly #stop = new AbortController()
  readonly #inflight = new Set<Promise<void>>()
  readonly #smalls = new Map<string, Promise<string | null>>()
  readonly #smallFailed = new Set<string>()
  #revision = 0

  constructor(options: DerivedOptions) {
    this.#options = options
    this.#ffmpeg = options.ffmpeg ?? runFfmpeg
    this.#slow = new Queue(options.previewConcurrency ?? 1)
  }

  thumbnailFile(record: Pick<AssetRecord, 'hash'>) {
    return path.join(this.#options.cacheDir, 'thumbs', `${record.hash}.jpg`)
  }

  smallThumbnailFile(record: Pick<AssetRecord, 'hash'>) {
    return path.join(this.#options.cacheDir, 'thumbs', `${record.hash}-s.webp`)
  }

  async smallThumbnail(record: Pick<AssetRecord, 'hash'>): Promise<string | null> {
    const out = this.smallThumbnailFile(record)
    if (existsSync(out)) return out
    const src = this.thumbnailFile(record)
    if (this.#smallFailed.has(record.hash) || this.#stop.signal.aborted || !existsSync(src)) return null
    let run = this.#smalls.get(record.hash)
    if (!run) {
      run = this.#fast.run(() => this.#makeSmall(record.hash, src, out)).finally(() => this.#smalls.delete(record.hash))
      this.#smalls.set(record.hash, run)
    }
    return run
  }

  async #makeSmall(hash: string, src: string, out: string) {
    if (existsSync(out)) return out
    const part = `${out}.${process.pid}.part.webp`
    const result = await this.#ffmpeg(smallThumbnailArgs(src, part), { signal: this.#stop.signal })
    if (!result.ok || !existsSync(part)) {
      await rm(part, { force: true })
      if (!this.#stop.signal.aborted) this.#smallFailed.add(hash)
      return null
    }
    await rename(part, out)
    return out
  }

  waveformFile(record: Pick<AssetRecord, 'hash'>) {
    return path.join(this.#options.cacheDir, 'waveforms', `${record.hash}.json`)
  }

  #previewVariant(record: AssetRecord) {
    const settings = this.#options.settings()
    if (record.media === 'video') return { name: `v${settings.previewWidth}-${settings.previewBitrate}`, ext: '.mp4' }
    if (record.media === 'audio') return { name: `a${AUDIO_PREVIEW_KBPS}`, ext: '.m4a' }
    return { name: `i${IMAGE_PREVIEW_SIDE}`, ext: '.webp' }
  }

  previewFile(record: AssetRecord) {
    const variant = this.#previewVariant(record)
    return path.join(this.#options.cacheDir, 'previews', `${record.hash}-${variant.name}${variant.ext}`)
  }

  #file(record: AssetRecord, work: Work) {
    if (work === 'thumbnail') return this.thumbnailFile(record)
    if (work === 'waveform') return this.waveformFile(record)
    return this.previewFile(record)
  }

  #key(record: AssetRecord, work: Work) {
    return `${record.hash}:${work}:${work === 'preview' ? this.#previewVariant(record).name : ''}`
  }

  #state(record: AssetRecord, work: Work, needed: boolean): DerivedState {
    if (!needed) return 'none'
    if (existsSync(this.#file(record, work))) return 'ready'
    return this.#tasks.get(this.#key(record, work))?.state ?? 'pending'
  }

  status(record: AssetRecord): DerivedStatus {
    const needs = needsFor(record)
    const preview = this.#tasks.get(this.#key(record, 'preview'))
    const previewState = this.#state(record, 'preview', needs.preview)
    return {
      thumbnail: this.#state(record, 'thumbnail', needs.thumbnail),
      waveform: this.#state(record, 'waveform', needs.waveform),
      preview: previewState,
      previewProgress: previewState === 'running' ? (preview?.progress ?? null) : null,
      previewError: previewState === 'failed' ? (preview?.error ?? null) : null,
    }
  }

  get revision() {
    return this.#revision
  }

  #emit(record: AssetRecord) {
    this.#revision += 1
    this.#options.onChange?.(record, this.status(record), this.#revision)
  }

  ensure(record: AssetRecord, light = false) {
    const needs = needsFor(record)
    for (const work of ['thumbnail', 'waveform', 'preview'] as const) {
      if (!needs[work] || (light && work === 'preview')) continue
      const key = this.#key(record, work)
      if (this.#tasks.has(key) || existsSync(this.#file(record, work))) continue
      const task: Task = { state: 'pending', progress: null, error: null }
      this.#tasks.set(key, task)
      const queue = work === 'preview' ? this.#slow : this.#fast
      const done = queue
        .run(() => this.#make(record, work, task))
        .catch((error: unknown) => {
          task.state = 'failed'
          task.error = (error as Error).message
        })
        .finally(() => {
          if (task.state !== 'failed') this.#tasks.delete(key)
          this.#inflight.delete(done)
          this.#emit(record)
        })
      this.#inflight.add(done)
    }
  }

  ensureAll(records: AssetRecord[]) {
    for (const record of records) if (!record.preservation) this.ensure(record)
  }

  async #make(record: AssetRecord, work: Work, task: Task): Promise<void> {
    if (this.#stop.signal.aborted) return
    const storage = this.#options.storage
    if (storage?.moving) await storage.whenWritable(this.#stop.signal).catch(() => {})
    if (this.#stop.signal.aborted) return
    const signal = storage ? AbortSignal.any([this.#stop.signal, storage.readSignal()]) : this.#stop.signal
    const pausedForMove = () => !this.#stop.signal.aborted && signal.aborted
    task.state = 'running'
    this.#emit(record)
    const out = this.#file(record, work)
    await mkdir(path.dirname(out), { recursive: true })
    const src = this.#options.source(record)
    const part = `${out}.part${path.extname(out)}`
    if (work === 'waveform') {
      const collector = new PeakCollector()
      const result = await this.#ffmpeg(waveformArgs(src), {
        signal,
        onStdout: (chunk) => collector.push(chunk),
      })
      if (!result.ok && pausedForMove()) return this.#make(record, work, task)
      if (!result.ok) return this.#fail(task, result.error)
      await writeFile(part, JSON.stringify(collector.finish()))
      await rename(part, out)
      return
    }
    let args: string[]
    if (work === 'thumbnail') {
      args = thumbnailArgs(src, part, record.media === 'video' ? thumbnailTime(record.duration) : null)
    } else if (record.media === 'video') args = videoPreviewArgs(src, part, this.#options.settings())
    else if (record.media === 'audio') args = audioPreviewArgs(src, part)
    else args = imagePreviewArgs(src, part)
    let progressText = ''
    const onStdout =
      work === 'preview'
        ? (chunk: Buffer) => {
            progressText = (progressText + chunk.toString()).slice(-2000)
            const progress = parseProgress(progressText, record.duration)
            if (progress !== null && progress !== task.progress) {
              task.progress = progress
              this.#emit(record)
            }
          }
        : undefined
    let result = await this.#ffmpeg(args, { signal, onStdout })
    if (!result.ok && work === 'thumbnail' && record.media === 'video') {
      result = await this.#ffmpeg(thumbnailArgs(src, part, 0), { signal })
    }
    if (!result.ok) {
      await rm(part, { force: true })
      if (pausedForMove()) return this.#make(record, work, task)
      return this.#fail(task, result.error)
    }
    await rename(part, out)
    if (work === 'preview') await this.#dropOtherVariants(record, out)
  }

  #fail(task: Task, error: string) {
    task.state = 'failed'
    task.error = this.#stop.signal.aborted
      ? copyOf(deriveCopy).pluginStopped
      : lastLine(error) || copyOf(deriveCopy).transcodeFailed
  }

  async #dropOtherVariants(record: AssetRecord, keep: string) {
    const dir = path.dirname(keep)
    const names = await readdir(dir).catch(() => [] as string[])
    for (const name of names) {
      const full = path.join(dir, name)
      if (name.startsWith(`${record.hash}-`) && full !== keep && !name.includes('.part'))
        await rm(full, { force: true })
    }
  }

  async waveform(record: AssetRecord): Promise<number[] | null> {
    try {
      return JSON.parse(await readFile(this.waveformFile(record), 'utf8')) as number[]
    } catch {
      return null
    }
  }

  async forget(record: AssetRecord) {
    for (const work of ['thumbnail', 'waveform', 'preview'] as const) this.#tasks.delete(this.#key(record, work))
    await rm(this.thumbnailFile(record), { force: true })
    await rm(this.smallThumbnailFile(record), { force: true })
    this.#smallFailed.delete(record.hash)
    await rm(this.waveformFile(record), { force: true })
    for (const folder of ['previews', 'frames', 'transcripts']) {
      const dir = path.join(this.#options.cacheDir, folder)
      for (const name of await readdir(dir).catch(() => [] as string[])) {
        if (name.startsWith(`${record.hash}-`)) await rm(path.join(dir, name), { force: true })
      }
    }
  }

  retry(record: AssetRecord) {
    this.#smallFailed.delete(record.hash)
    for (const work of ['thumbnail', 'waveform', 'preview'] as const) {
      const key = this.#key(record, work)
      if (this.#tasks.get(key)?.state === 'failed') this.#tasks.delete(key)
    }
    this.ensure(record)
  }

  async close() {
    this.#stop.abort()
    await Promise.allSettled([...this.#inflight])
  }
}
