import { createReadStream, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { frameCellThumbWidths, frameThumbWidth } from '../shared/api.ts'
import type { FrameTrace } from './service.ts'

const KEPT = 'private, max-age=31536000, immutable'
const FIRST_GUESS_MS = 400
const RETRY_MIN_S = 1
const RETRY_MAX_S = 30
const SETTLE_MS = 1500

export interface ThumbSource {
  readonly snapshotsAvailable: boolean
  readonly board: { width: number; height: number }
  frameKeyOf(shotId: string): string | null
  blocksKnown(key: string): boolean
  shotsWithFrames(): string[]
  frameTraceOf(shotId: string): FrameTrace | null
  subscribe(listener: () => void): () => void
  snapshot(
    shotId: string,
    options: { scale: number; format: 'webp' },
  ): Promise<{ ok: true; snapshot: { data: string } } | { ok: false; error: string }>
}

interface Job {
  shot: string
  width: number
}

export class FrameThumbs {
  readonly #source: ThumbSource
  readonly #dir: string
  readonly #queue = new Map<string, Job>()
  readonly #failed = new Set<string>()
  readonly #seen = new Map<string, FrameTrace>()
  readonly #settleMs: number
  #busy = false
  #averageMs = FIRST_GUESS_MS
  #settling: ReturnType<typeof setTimeout> | null = null
  #stop: (() => void) | null = null

  constructor(options: { source: ThumbSource; cacheDir: string; settleMs?: number }) {
    this.#source = options.source
    this.#dir = path.join(options.cacheDir, 'frames')
    this.#settleMs = options.settleMs ?? SETTLE_MS
  }

  watch() {
    if (!this.#source.snapshotsAvailable || this.#stop) return
    for (const shot of this.#source.shotsWithFrames()) {
      const trace = this.#source.frameTraceOf(shot)
      if (!trace) continue
      this.#seen.set(shot, trace)
      if (!this.#source.blocksKnown(trace.key)) this.#enqueueMeasure(shot, trace.key)
    }
    void this.#drain()
    this.#stop = this.#source.subscribe(() => {
      if (this.#settling) clearTimeout(this.#settling)
      this.#settling = setTimeout(() => this.#look(), this.#settleMs)
      this.#settling.unref?.()
    })
  }

  close() {
    this.#stop?.()
    this.#stop = null
    if (this.#settling) clearTimeout(this.#settling)
  }

  #look() {
    this.#settling = null
    const shots = this.#source.shotsWithFrames()
    for (const shot of [...this.#seen.keys()]) if (!shots.includes(shot)) this.#seen.delete(shot)
    for (const shot of shots) {
      const trace = this.#source.frameTraceOf(shot)
      if (!trace) continue
      const before = this.#seen.get(shot)
      this.#seen.set(shot, trace)
      if (before && (before.key === trace.key || onlyLearned(before, trace)) && this.#source.blocksKnown(trace.key))
        continue
      this.#enqueueCells(shot, trace.key)
    }
    void this.#drain()
  }

  #enqueueMeasure(shot: string, key: string) {
    const { width, height } = this.#source.board
    const [first] = frameCellThumbWidths(width, height)
    if (first) this.#enqueue(shot, key, first)
  }

  #enqueueCells(shot: string, key: string) {
    const { width, height } = this.#source.board
    for (const thumbWidth of frameCellThumbWidths(width, height)) this.#enqueue(shot, key, thumbWidth)
  }

  #enqueue(shot: string, key: string, width: number) {
    for (const [name, job] of this.#queue)
      if (job.shot === shot && job.width === width && !name.startsWith(`${key}-`)) this.#queue.delete(name)
    const name = `${key}-${width}`
    if (this.#queue.has(name) || this.#failed.has(name)) return
    if (existsSync(this.#file(name)) && this.#source.blocksKnown(key)) return
    this.#queue.set(name, { shot, width })
  }

  get(shot: string, asked: string | null, wanted: number, match: string | null): Response {
    const key = this.#source.frameKeyOf(shot)
    if (!key) return gone()
    if (!this.#source.snapshotsAvailable) return gone()
    const width = frameThumbWidth(wanted, this.#source.board.width)
    const name = `${key}-${width}`
    const file = this.#file(name)
    if (existsSync(file)) return this.#send(file, name, asked === key, match)
    if (this.#failed.has(name)) return gone()
    this.#enqueue(shot, key, width)
    void this.#drain()
    const ahead = [...this.#queue.keys()].indexOf(name) + 1
    const wait = Math.ceil((ahead * this.#averageMs) / 1000)
    return Response.json(
      { pending: true },
      {
        status: 202,
        headers: {
          'Cache-Control': 'no-store',
          'Retry-After': String(Math.min(RETRY_MAX_S, Math.max(RETRY_MIN_S, wait))),
        },
      },
    )
  }

  #file(name: string) {
    return path.join(this.#dir, `${name}.webp`)
  }

  #send(file: string, name: string, current: boolean, match: string | null): Response {
    const tag = `"${name}"`
    const headers = { ETag: tag, 'Cache-Control': current ? KEPT : 'no-cache' }
    if (match === tag) return new Response(null, { status: 304, headers })
    const stream = createReadStream(file)
    stream.on('error', () => {})
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      headers: {
        ...headers,
        'Content-Type': 'image/webp',
        'Content-Length': String(statSync(file).size),
        'X-Content-Type-Options': 'nosniff',
      },
    })
  }

  async #drain() {
    if (this.#busy) return
    this.#busy = true
    try {
      for (let next = this.#queue.entries().next(); !next.done; next = this.#queue.entries().next()) {
        const [name, job] = next.value
        await this.#take(name, job)
        this.#queue.delete(name)
      }
    } finally {
      this.#busy = false
    }
  }

  async #take(name: string, job: Job) {
    const key = this.#source.frameKeyOf(job.shot)
    if (!key || !name.startsWith(`${key}-`)) return
    if (existsSync(this.#file(name)) && this.#source.blocksKnown(key)) return
    const started = Date.now()
    const taken = await this.#source.snapshot(job.shot, {
      scale: job.width / this.#source.board.width,
      format: 'webp',
    })
    this.#averageMs = (this.#averageMs + (Date.now() - started)) / 2
    if (!taken.ok) {
      this.#failed.add(name)
      return
    }
    if (this.#source.frameKeyOf(job.shot) !== key) return
    const file = this.#file(name)
    mkdirSync(this.#dir, { recursive: true })
    const part = `${file.slice(0, -5)}.${process.pid}.part.webp`
    writeFileSync(part, Buffer.from(taken.snapshot.data, 'base64'))
    renameSync(part, file)
  }
}

function onlyLearned(before: FrameTrace, now: FrameTrace) {
  if (before.html !== now.html || before.refs.length !== now.refs.length) return false
  let learned = false
  for (const [at, ref] of now.refs.entries()) {
    const old = before.refs[at]
    if (!old || old.ref !== ref.ref) return false
    if (old.stamp === ref.stamp && old.missing === ref.missing) continue
    if (old.stamp !== '' || old.missing !== null) return false
    learned = true
  }
  return learned
}

function gone() {
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
}
