import { existsSync } from 'node:fs'
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { ASSET_SMALL_SIDE } from '@dfs/contracts'
import { type FfmpegRun, Queue, runFfmpeg, SMALL_SCALE } from './derive.ts'
import type { AssetRecord } from './library.ts'

export const FRAME_WIDTH = 480
export const FRAME_WIDTH_MIN = 160
export const FRAME_WIDTH_MAX = 1280
export const FRAMES_KEPT = 2000
const FRAME_CONCURRENCY = 4
const END_MARGIN = 0.05
const PRUNE_EVERY = 50

export interface FrameSource {
  file: string
  variant: string
  compressed: boolean
}

export interface Frame {
  file: string
  at: number
  compressed: boolean
}

export interface FramesOptions {
  cacheDir: string
  source: (record: AssetRecord) => FrameSource
  ffmpeg?: FfmpegRun
  kept?: number
}

export function frameTime(at: number, duration: number | null) {
  const upper = duration === null ? Number.POSITIVE_INFINITY : Math.max(0, duration - END_MARGIN)
  return Math.round(Math.min(Math.max(0, at), upper) * 1000) / 1000
}

export function frameWidth(value: unknown) {
  const width = typeof value === 'string' && value.trim() ? Number(value) : value
  if (typeof width !== 'number' || !Number.isFinite(width)) return FRAME_WIDTH
  return Math.round(Math.min(FRAME_WIDTH_MAX, Math.max(FRAME_WIDTH_MIN, width)) / 2) * 2
}

export type FrameFormat = 'jpg' | 'webp'

export function frameSize(small: boolean, width: unknown): { width: number; format: FrameFormat } {
  return small ? { width: ASSET_SMALL_SIDE, format: 'webp' } : { width: frameWidth(width), format: 'jpg' }
}

const ENCODE: Record<FrameFormat, string[]> = {
  jpg: ['-q:v', '4'],
  webp: ['-c:v', 'libwebp', '-quality', '80'],
}

export function frameArgs(src: string, out: string, at: number, width: number, format: FrameFormat = 'jpg') {
  return [
    '-v',
    'error',
    '-nostdin',
    '-y',
    '-ss',
    at.toFixed(3),
    '-i',
    src,
    '-frames:v',
    '1',
    '-vf',
    format === 'webp' ? SMALL_SCALE : `scale=w='min(${width},iw)':h=-2`,
    ...ENCODE[format],
    out,
  ]
}

export function stillArgs(src: string, out: string, side: number) {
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
    `scale=w='if(gte(iw,ih),min(${side},iw),-2)':h='if(gte(iw,ih),-2,min(${side},ih))'`,
    '-q:v',
    '4',
    '-f',
    'image2',
    out,
  ]
}

export class Frames {
  readonly #options: FramesOptions
  readonly #ffmpeg: FfmpegRun
  readonly #queue = new Queue(FRAME_CONCURRENCY)
  readonly #running = new Map<string, Promise<string | null>>()
  #written = 0

  constructor(options: FramesOptions) {
    this.#options = options
    this.#ffmpeg = options.ffmpeg ?? runFfmpeg
  }

  get #dir() {
    return path.join(this.#options.cacheDir, 'frames')
  }

  async frame(record: AssetRecord, wanted: number, width: number, format: FrameFormat = 'jpg'): Promise<Frame | null> {
    if (record.media !== 'video') return null
    const source = this.#options.source(record)
    const at = frameTime(wanted, record.duration)
    const out = path.join(
      this.#dir,
      `${record.hash}-${source.variant}-${Math.round(at * 1000)}-${format === 'webp' ? 's' : 'w'}${width}.${format}`,
    )
    const file = await this.#make(out, (part) => frameArgs(source.file, part, at, width, format))
    return file ? { file, at, compressed: source.compressed } : null
  }

  async still(record: AssetRecord, side: number): Promise<Frame | null> {
    if (record.media !== 'image') return null
    const source = this.#options.source(record)
    const out = path.join(this.#dir, `${record.hash}-${source.variant}-still-s${side}.jpg`)
    const file = await this.#make(out, (part) => stillArgs(source.file, part, side))
    return file ? { file, at: 0, compressed: source.compressed } : null
  }

  async #make(out: string, args: (part: string) => string[]) {
    if (existsSync(out)) return out
    let run = this.#running.get(out)
    if (!run) {
      run = this.#queue.run(() => this.#grab(out, args)).finally(() => this.#running.delete(out))
      this.#running.set(out, run)
    }
    return run
  }

  async #grab(out: string, args: (part: string) => string[]) {
    if (existsSync(out)) return out
    await mkdir(this.#dir, { recursive: true })
    const ext = path.extname(out)
    const part = `${out.slice(0, -ext.length)}.${process.pid}.part${ext}`
    const result = await this.#ffmpeg(args(part), {})
    if (!result.ok || !existsSync(part)) {
      await rm(part, { force: true })
      return null
    }
    await rename(part, out)
    this.#written += 1
    if (this.#written % PRUNE_EVERY === 0) await this.prune()
    return out
  }

  async prune() {
    const kept = this.#options.kept ?? FRAMES_KEPT
    const names = (await readdir(this.#dir).catch(() => [] as string[])).filter((name) => !name.includes('.part'))
    if (names.length <= kept) return
    const dated = await Promise.all(
      names.map(async (name) => {
        const file = path.join(this.#dir, name)
        const info = await stat(file).catch(() => null)
        return { file, at: info?.mtimeMs ?? 0 }
      }),
    )
    dated.sort((a, b) => a.at - b.at)
    for (const { file } of dated.slice(0, dated.length - kept)) await rm(file, { force: true })
  }
}
