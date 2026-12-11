import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { exampleThumbWidth } from '../shared/api.ts'
import type { Blobs } from './blobs.ts'

export const FRAMES_WANTED = 8
export const FRAME_SIDE = 768
export const AGENT_IMAGE_SIDE = 1600
export const AGENT_IMAGE_BYTES = 1_000_000
export const COVER_SIDE = 1600
const TIMEOUT_MS = 120_000
const OUTPUT_TAIL = 4 << 20

export interface RunResult {
  ok: boolean
  stdout: string
  stderr: string
}

export type Run = (command: 'ffmpeg' | 'ffprobe', args: string[]) => Promise<RunResult>

export const runTool: Run = (command, args) =>
  new Promise((resolve) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: TIMEOUT_MS })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => {
      stdout = (stdout + chunk.toString()).slice(-OUTPUT_TAIL)
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-OUTPUT_TAIL)
    })
    child.on('error', (error) => resolve({ ok: false, stdout, stderr: `${stderr}\n${error.message}` }))
    child.on('close', (code) => resolve({ ok: code === 0, stdout, stderr }))
  })

export interface Probe {
  duration: number | null
  width: number | null
  height: number | null
}

export interface Frame {
  at: number
  file: string
}

function number(value: unknown) {
  const parsed = typeof value === 'string' ? Number(value) : value
  return typeof parsed === 'number' && Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

export function parseProbe(json: string): Probe {
  try {
    const body = JSON.parse(json) as {
      format?: { duration?: unknown }
      streams?: { codec_type?: string; width?: unknown; height?: unknown }[]
    }
    const video = body.streams?.find((stream) => stream.codec_type === 'video')
    return {
      duration: number(body.format?.duration),
      width: number(video?.width),
      height: number(video?.height),
    }
  } catch {
    return { duration: null, width: null, height: null }
  }
}

export interface Score {
  at: number
  score: number
}

export function parseScores(text: string): Score[] {
  const scores: Score[] = []
  let at: number | null = null
  for (const line of text.split('\n')) {
    const time = /pts_time:([0-9.]+)/.exec(line)
    if (time) {
      at = Number(time[1])
      continue
    }
    const score = /lavfi\.scene_score=([0-9.]+)/.exec(line)
    if (score && at !== null) {
      scores.push({ at, score: Number(score[1]) })
      at = null
    }
  }
  return scores
}

export function pickFrameTimes(scores: readonly Score[], duration: number | null, wanted = FRAMES_WANTED) {
  const length = duration ?? scores.at(-1)?.at ?? 0
  if (length <= 0) return [0]
  const gap = Math.max(0.5, length / (wanted * 2))
  const picked = [0]
  const ranked = [...scores].filter((item) => item.score > 0).sort((a, b) => b.score - a.score)
  for (const item of ranked) {
    if (picked.length >= wanted) break
    const at = Math.min(item.at + 0.2, Math.max(0, length - 0.05))
    if (picked.every((other) => Math.abs(other - at) >= gap)) picked.push(at)
  }
  for (let step = 1; picked.length < wanted && step < wanted * 4; step += 1) {
    const at = (length * step) / (wanted + 1)
    if (picked.every((other) => Math.abs(other - at) >= gap / 2)) picked.push(at)
  }
  return picked.map((at) => Math.round(at * 100) / 100).sort((a, b) => a - b)
}

function scaleFilter(side: number) {
  return `scale='min(${side},iw)':'min(${side},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`
}

export function stillArgs(src: string, out: string, at: number, side: number) {
  return [
    '-v',
    'error',
    '-nostdin',
    '-y',
    ...(at > 0 ? ['-ss', at.toFixed(3)] : []),
    '-i',
    src,
    '-frames:v',
    '1',
    '-vf',
    scaleFilter(side),
    '-q:v',
    '4',
    out,
  ]
}

export function scoreArgs(src: string) {
  return [
    '-v',
    'info',
    '-nostdin',
    '-i',
    src,
    '-an',
    '-sn',
    '-dn',
    '-vf',
    "scale=160:-2,select='gte(scene,0)',metadata=print:key=lavfi.scene_score",
    '-f',
    'null',
    '-',
  ]
}

export function thumbArgs(src: string, out: string, at: number, width: number) {
  return [
    '-v',
    'error',
    '-nostdin',
    '-y',
    ...(at > 0 ? ['-ss', at.toFixed(3)] : []),
    '-i',
    src,
    '-frames:v',
    '1',
    '-vf',
    `scale='min(${width},iw)':-2`,
    '-c:v',
    'libwebp',
    '-quality',
    '80',
    out,
  ]
}

export type Thumb = { state: 'ready'; file: string; name: string } | { state: 'pending' } | { state: 'none' }

export interface MediaOptions {
  cacheDir: string
  blobs: Blobs
  run?: Run
}

export class Media {
  readonly #options: MediaOptions
  readonly #run: Run
  readonly #probes = new Map<string, Promise<Probe>>()
  readonly #frames = new Map<string, Promise<Frame[]>>()
  readonly #thumbs = new Map<string, Promise<void>>()
  readonly #thumbsFailed = new Set<string>()
  #thumbQueue: Promise<void> = Promise.resolve()

  constructor(options: MediaOptions) {
    this.#options = options
    this.#run = options.run ?? runTool
  }

  #cache(...parts: string[]) {
    return path.join(this.#options.cacheDir, 'media', ...parts)
  }

  probe(hash: string): Promise<Probe> {
    let found = this.#probes.get(hash)
    if (!found) {
      const args = ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json']
      found = this.#run('ffprobe', [...args, this.#options.blobs.file(hash)]).then((result) =>
        result.ok ? parseProbe(result.stdout) : { duration: null, width: null, height: null },
      )
      this.#probes.set(hash, found)
    }
    return found
  }

  async #still(hash: string, at: number, side: number, out: string) {
    if (existsSync(out)) return out
    mkdirSync(path.dirname(out), { recursive: true })
    const part = `${out}.${process.pid}.part.jpg`
    const result = await this.#run('ffmpeg', stillArgs(this.#options.blobs.file(hash), part, at, side))
    if (!result.ok || !existsSync(part)) {
      rmSync(part, { force: true })
      return null
    }
    renameSync(part, out)
    return out
  }

  frames(hash: string): Promise<Frame[]> {
    let found = this.#frames.get(hash)
    if (!found) {
      found = this.#grabFrames(hash).catch(() => [])
      this.#frames.set(hash, found)
      void found.then((frames) => {
        if (!frames.length) this.#frames.delete(hash)
      })
    }
    return found
  }

  async #grabFrames(hash: string): Promise<Frame[]> {
    const dir = this.#cache('frames', hash)
    const index = path.join(dir, 'index.json')
    try {
      const saved = JSON.parse(readFileSync(index, 'utf8')) as Frame[]
      if (saved.every((frame) => existsSync(frame.file))) return saved
    } catch {}
    const probe = await this.probe(hash)
    const scored = await this.#run('ffmpeg', scoreArgs(this.#options.blobs.file(hash)))
    const times = pickFrameTimes(scored.ok ? parseScores(scored.stderr) : [], probe.duration)
    const frames: Frame[] = []
    for (const at of times) {
      const file = await this.#still(hash, at, FRAME_SIDE, path.join(dir, `${Math.round(at * 1000)}.jpg`))
      if (file) frames.push({ at, file })
    }
    if (frames.length) writeFileSync(index, JSON.stringify(frames))
    return frames
  }

  async agentImage(hash: string, type: string, size: number): Promise<{ bytes: Buffer; mimeType: string } | null> {
    const direct = ['image/png', 'image/jpeg', 'image/webp'].includes(type) && size <= AGENT_IMAGE_BYTES
    if (direct) {
      const bytes = this.#options.blobs.read(hash)
      return bytes ? { bytes, mimeType: type } : null
    }
    const file = await this.#still(hash, 0, AGENT_IMAGE_SIDE, this.#cache('images', `${hash}-${AGENT_IMAGE_SIDE}.jpg`))
    return file ? { bytes: readFileSync(file), mimeType: 'image/jpeg' } : null
  }

  async stillOfFile(file: string, at: number): Promise<Buffer | null> {
    const out = this.#cache('stills', `${process.pid}-${randomBytes(6).toString('hex')}.jpg`)
    mkdirSync(path.dirname(out), { recursive: true })
    try {
      const result = await this.#run('ffmpeg', stillArgs(file, out, at, COVER_SIDE))
      return result.ok && existsSync(out) ? readFileSync(out) : null
    } finally {
      rmSync(out, { force: true })
    }
  }

  thumb(hash: string, kind: 'image' | 'video', wanted: number): Thumb {
    const width = exampleThumbWidth(wanted)
    const name = `${hash}-${width}`
    const file = this.#cache('thumbs', `${name}.webp`)
    if (existsSync(file)) return { state: 'ready', file, name }
    if (this.#thumbsFailed.has(name)) return { state: 'none' }
    if (!this.#thumbs.has(name)) {
      const made = this.#thumbQueue.then(() => this.#makeThumb(hash, kind, width, file, name))
      this.#thumbQueue = made
      this.#thumbs.set(name, made)
    }
    return { state: 'pending' }
  }

  thumbDone(hash: string, kind: 'image' | 'video', wanted: number): Promise<void> {
    this.thumb(hash, kind, wanted)
    return this.#thumbs.get(`${hash}-${exampleThumbWidth(wanted)}`) ?? Promise.resolve()
  }

  async #makeThumb(hash: string, kind: 'image' | 'video', width: number, out: string, name: string) {
    try {
      const at = kind === 'video' ? coverTime((await this.probe(hash)).duration) : 0
      mkdirSync(path.dirname(out), { recursive: true })
      const part = `${out.slice(0, -5)}.${process.pid}.part.webp`
      const result = await this.#run('ffmpeg', thumbArgs(this.#options.blobs.file(hash), part, at, width))
      if (result.ok && existsSync(part)) renameSync(part, out)
      else {
        rmSync(part, { force: true })
        this.#thumbsFailed.add(name)
      }
    } catch {
      this.#thumbsFailed.add(name)
    } finally {
      this.#thumbs.delete(name)
    }
  }

  async coverFrom(hash: string, kind: 'image' | 'video'): Promise<Buffer | null> {
    const at = kind === 'video' ? coverTime((await this.probe(hash)).duration) : 0
    const out = this.#cache('covers', `${hash}-${Math.round(at * 1000)}.jpg`)
    const file = await this.#still(hash, at, COVER_SIDE, out)
    return file ? readFileSync(file) : null
  }
}

export function coverTime(duration: number | null) {
  if (!duration) return 0
  return Math.round(Math.min(duration * 0.1, 10) * 1000) / 1000
}
