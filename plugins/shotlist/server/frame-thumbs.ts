import { createReadStream, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { frameCellThumbWidths, frameThumbWidth } from '../shared/api.ts'
import type { FrameTrace, SnapshotOptions, SnapshotResult } from './service.ts'

const KEPT = 'private, max-age=31536000, immutable'
const FIRST_GUESS_MS = 400
const RETRY_MIN_S = 1
const RETRY_MAX_S = 30
const SETTLE_MS = 1500
const TURN_MS = 1500
const RETRY_MS = [5_000, 15_000, 30_000, 60_000, 60_000, 120_000, 120_000, 120_000]
const REST_MS = 600_000
const RECHECK_MS = 60_000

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
    options: Pick<SnapshotOptions, 'scale' | 'format' | 'refuse' | 'beforeRender'>,
  ): Promise<SnapshotResult>
}

interface Job {
  shot: string
  width: number
  recheck?: boolean
}

interface Held {
  kind: 'retrying' | 'resting' | 'absent'
  job: Job
  tries: number
  until: number
  timer?: ReturnType<typeof setTimeout>
}

export interface ThumbTimings {
  settleMs?: number
  turnMs?: number
  retryMs?: readonly number[]
  restMs?: number
  recheckMs?: number
}

export class FrameThumbs {
  readonly #source: ThumbSource
  readonly #dir: string
  readonly #queue = new Map<string, Job>()
  readonly #running = new Set<string>()
  readonly #held = new Map<string, Held>()
  readonly #seen = new Map<string, FrameTrace>()
  readonly #timings: Required<ThumbTimings>
  #busy = false
  #rendering: Promise<unknown> = Promise.resolve()
  #averageMs = FIRST_GUESS_MS
  #settling: ReturnType<typeof setTimeout> | null = null
  #stop: (() => void) | null = null

  constructor(options: { source: ThumbSource; cacheDir: string; timings?: ThumbTimings }) {
    this.#source = options.source
    this.#dir = path.join(options.cacheDir, 'frames')
    this.#timings = {
      settleMs: SETTLE_MS,
      turnMs: TURN_MS,
      retryMs: RETRY_MS,
      restMs: REST_MS,
      recheckMs: RECHECK_MS,
      ...options.timings,
    }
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
      this.#settling = setTimeout(() => this.#look(), this.#timings.settleMs)
      this.#settling.unref?.()
    })
  }

  close() {
    this.#stop?.()
    this.#stop = null
    if (this.#settling) clearTimeout(this.#settling)
    for (const held of this.#held.values()) clearTimeout(held.timer)
    this.#held.clear()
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
    const outdated = (name: string, job: Job) => job.shot === shot && job.width === width && !name.startsWith(`${key}-`)
    for (const [name, job] of this.#queue) if (outdated(name, job)) this.#queue.delete(name)
    for (const [name, { job }] of this.#held) if (outdated(name, job)) this.#release(name)
    const name = `${key}-${width}`
    if (this.#queue.has(name) || this.#running.has(name) || this.#held.has(name)) return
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
    const held = this.#held.get(name)
    if (held && held.kind !== 'retrying') {
      if (Date.now() < held.until) return gone()
      this.#release(name)
      if (held.kind === 'absent') this.#queue.set(name, { ...held.job, recheck: true })
    }
    this.#enqueue(shot, key, width)
    void this.#drain()
    const ahead = [...this.#queue.keys()].indexOf(name) + 1
    const rest = held?.kind === 'retrying' ? held.until - Date.now() : 0
    const waitMs = Math.max(rest, ahead * this.#averageMs)
    const wait = Math.ceil(waitMs / 1000)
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

  #release(name: string) {
    clearTimeout(this.#held.get(name)?.timer)
    this.#held.delete(name)
  }

  async #drain() {
    if (this.#busy) return
    this.#busy = true
    try {
      for (let next = this.#queue.entries().next(); !next.done; next = this.#queue.entries().next()) {
        const [name, job] = next.value
        this.#queue.delete(name)
        await this.#run(name, job)
      }
    } finally {
      this.#busy = false
    }
  }

  async #run(name: string, job: Job) {
    this.#running.add(name)
    let timer: ReturnType<typeof setTimeout> | undefined
    const slow = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.#timings.turnMs)
    })
    let finish = () => {}
    const finished = new Promise<void>((resolve) => {
      finish = resolve
    })
    const beforeRender = async () => {
      clearTimeout(timer)
      const before = this.#rendering
      this.#rendering = finished
      await before
    }
    const taken = this.#take(name, job, beforeRender)
      .catch(() => this.#retryLater(name, job))
      .finally(() => {
        clearTimeout(timer)
        this.#running.delete(name)
        finish()
      })
    await Promise.race([taken, slow])
  }

  async #take(name: string, job: Job, beforeRender: () => Promise<void>) {
    const key = this.#source.frameKeyOf(job.shot)
    if (!key || !name.startsWith(`${key}-`)) return this.#release(name)
    if (existsSync(this.#file(name)) && this.#source.blocksKnown(key)) return this.#release(name)
    let started = Date.now()
    const taken = await this.#source.snapshot(job.shot, {
      scale: job.width / this.#source.board.width,
      format: 'webp',
      refuse: job.recheck ? 'incomplete' : 'late',
      beforeRender: async () => {
        await beforeRender()
        started = Date.now()
      },
    })
    if (this.#source.frameKeyOf(job.shot) !== key) return this.#release(name)
    if (!taken.ok) return taken.temporary ? this.#retryLater(name, job) : this.#waitForMaterial(name, job)
    this.#averageMs = (this.#averageMs + (Date.now() - started)) / 2
    if (taken.snapshot.absent.length) return this.#waitForMaterial(name, job)
    const file = this.#file(name)
    mkdirSync(this.#dir, { recursive: true })
    const part = `${file.slice(0, -5)}.${process.pid}.part.webp`
    writeFileSync(part, Buffer.from(taken.snapshot.data, 'base64'))
    renameSync(part, file)
    this.#release(name)
    this.#wakeOtherWidths(key)
  }

  #wakeOtherWidths(key: string) {
    for (const [name, { job }] of this.#held) {
      if (!name.startsWith(`${key}-`) || this.#running.has(name)) continue
      this.#release(name)
      this.#queue.set(name, job)
    }
    void this.#drain()
  }

  #retryLater(name: string, job: Job) {
    const tries = (this.#held.get(name)?.tries ?? 0) + 1
    const wait = this.#timings.retryMs[tries - 1]
    this.#release(name)
    if (wait === undefined) {
      this.#held.set(name, { kind: 'resting', job, tries, until: Date.now() + this.#timings.restMs })
      return
    }
    const timer = setTimeout(() => {
      this.#queue.set(name, job)
      void this.#drain()
    }, wait)
    timer.unref?.()
    this.#held.set(name, { kind: 'retrying', job, tries, until: Date.now() + wait, timer })
  }

  #waitForMaterial(name: string, job: Job) {
    this.#release(name)
    this.#held.set(name, { kind: 'absent', job, tries: 0, until: Date.now() + this.#timings.recheckMs })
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
