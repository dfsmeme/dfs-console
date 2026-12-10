import { type ChildProcess, fork } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { copyOf, listSeparator } from '@dfs/contracts'
import { grabberCopy } from '../copy/frames/grabber.ts'
import { sourceFingerprint } from './fingerprint.ts'
import { PROBE_VERSION, REMOTION_PROBE } from './probe.ts'
import {
  type CheckCapture,
  type CheckRenderRequest,
  type CompositionInfo,
  FRAME_TIMEOUT_MS,
  type FrameOutcome,
  type FrameTarget,
  JPEG_QUALITY,
  type WorkerFailure,
  type WorkerMessage,
  type WorkerReply,
  type WorkerRequest,
  type WorkerResults,
} from './protocol.ts'

export const WORKER_FILE = fileURLToPath(new URL('./worker.ts', import.meta.url))
export const IDLE_CLOSE_MS = 5 * 60 * 1000
const BUNDLE_TIMEOUT_MS = 5 * 60 * 1000
const CLOSE_GRACE_MS = 6000
const WATCHDOG_MARGIN_MS = 15_000
const STATE_FILE = 'bundle.json'
const PROBE_FILE = 'check-probe.js'

export class WorkerError extends Error {
  readonly failure: WorkerFailure

  constructor(failure: WorkerFailure) {
    super(failure.message)
    this.failure = failure
  }
}

export interface FrameWorker {
  request<K extends WorkerRequest['kind']>(
    request: Extract<WorkerRequest, { kind: K }>,
    timeoutMs: number,
  ): Promise<WorkerResults[K]>
  close(): Promise<void>
  readonly alive: boolean
}

export interface FrameLayout {
  remotionDir: string
  entryFile: string
  publicDir: string
}

export interface FrameGrabberOptions {
  layout: FrameLayout
  cacheDir: string
  missingDependencies: () => string[]
  maxImageSide: () => number
  spawn?: (remotionDir: string, tempDir: string) => FrameWorker
  fingerprint?: () => Promise<string>
  idleMs?: number
  frameTimeoutMs?: number
}

export type Failed = { ok: false; failure: WorkerFailure }
export type CompositionListing = { ok: true; compositions: CompositionInfo[] } | Failed
export type FrameGrab = { ok: true; composition: CompositionInfo; frames: FrameOutcome[] } | Failed
export type CheckResult = ({ ok: true } & CheckCapture) | Failed
export interface GrabRequest {
  composition: string | null
  targets: FrameTarget[]
  maxSide?: number
}
export type CheckRender = Omit<CheckRenderRequest, 'kind' | 'serveUrl' | 'frameTimeoutMs'>

export function missingDependenciesMessage(missing: readonly string[]) {
  return copyOf(grabberCopy).notInstalled(missing.join(listSeparator()))
}

function failureOf(error: unknown): WorkerFailure {
  if (error instanceof WorkerError) return error.failure
  return { kind: 'render', message: error instanceof Error ? error.message : String(error) }
}

export function spawnFrameWorker(remotionDir: string, tempDir: string): FrameWorker {
  const child: ChildProcess = fork(WORKER_FILE, [remotionDir], {
    cwd: remotionDir,
    env: { ...process.env, TMPDIR: tempDir },
    execArgv: [],
    serialization: 'advanced',
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  })
  let alive = true
  let nextId = 1
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>()
  const exited = new Promise<void>((resolve) => {
    child.once('exit', (code, signal) => {
      alive = false
      const reason = code !== null ? copyOf(grabberCopy).exitCode(code) : copyOf(grabberCopy).signal(signal)
      for (const entry of pending.values()) {
        entry.reject(new WorkerError({ kind: 'render', message: copyOf(grabberCopy).exited(reason) }))
      }
      pending.clear()
      resolve()
    })
    child.once('error', () => {
      alive = false
    })
  })
  child.on('message', (message: WorkerReply) => {
    const entry = pending.get(message.id)
    if (!entry) return
    pending.delete(message.id)
    if (message.ok) entry.resolve(message.result)
    else entry.reject(new WorkerError(message.failure))
  })
  const kill = () => {
    if (alive) child.kill('SIGKILL')
  }
  return {
    get alive() {
      return alive
    },
    request<K extends WorkerRequest['kind']>(request: Extract<WorkerRequest, { kind: K }>, timeoutMs: number) {
      return new Promise<WorkerResults[K]>((resolve, reject) => {
        if (!alive) {
          reject(new WorkerError({ kind: 'render', message: copyOf(grabberCopy).alreadyExited }))
          return
        }
        const id = nextId++
        const timer = setTimeout(() => {
          pending.delete(id)
          kill()
          reject(
            new WorkerError({ kind: 'render', message: copyOf(grabberCopy).timeout(Math.round(timeoutMs / 1000)) }),
          )
        }, timeoutMs)
        pending.set(id, {
          resolve: (value) => {
            clearTimeout(timer)
            resolve(value as WorkerResults[K])
          },
          reject: (error) => {
            clearTimeout(timer)
            reject(error)
          },
        })
        const message: WorkerMessage = { id, request }
        child.send(message)
      })
    },
    async close() {
      if (!alive) return
      const message: WorkerMessage = { id: 0, kind: 'close' }
      child.send(message)
      const graceful = await Promise.race([
        exited.then(() => true),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), CLOSE_GRACE_MS)),
      ])
      if (!graceful) {
        kill()
        await exited
      }
    },
  }
}

export class FrameGrabber {
  readonly #layout: FrameLayout
  readonly #framesDir: string
  readonly #bundleDir: string
  readonly #tempDir: string
  readonly #missingDependencies: () => string[]
  readonly #maxImageSide: () => number
  readonly #spawn: (remotionDir: string, tempDir: string) => FrameWorker
  readonly #fingerprint: () => Promise<string>
  readonly #idleMs: number
  readonly #frameTimeoutMs: number
  #worker: FrameWorker | null = null
  #bundled: string | null
  readonly #pending: { urgent: boolean; start: () => void }[] = []
  #busy = false
  #idleTimer: NodeJS.Timeout | null = null
  #closed = false

  constructor(options: FrameGrabberOptions) {
    this.#layout = options.layout
    this.#framesDir = path.join(options.cacheDir, 'frames')
    this.#bundleDir = path.join(this.#framesDir, 'bundle')
    this.#tempDir = path.join(this.#framesDir, 'tmp')
    this.#missingDependencies = options.missingDependencies
    this.#maxImageSide = options.maxImageSide
    this.#spawn = options.spawn ?? spawnFrameWorker
    this.#fingerprint =
      options.fingerprint ?? (() => sourceFingerprint(options.layout.remotionDir, [options.layout.publicDir]))
    this.#idleMs = options.idleMs ?? IDLE_CLOSE_MS
    this.#frameTimeoutMs = options.frameTimeoutMs ?? FRAME_TIMEOUT_MS
    this.#bundled = this.#readState()
  }

  get bundleDir() {
    return this.#bundleDir
  }

  #readState() {
    try {
      const state = JSON.parse(readFileSync(path.join(this.#framesDir, STATE_FILE), 'utf8')) as {
        fingerprint?: unknown
      }
      return typeof state.fingerprint === 'string' ? state.fingerprint : null
    } catch {
      return null
    }
  }

  #writeState(fingerprint: string | null) {
    this.#bundled = fingerprint
    mkdirSync(this.#framesDir, { recursive: true })
    writeFileSync(path.join(this.#framesDir, STATE_FILE), `${JSON.stringify({ fingerprint })}\n`)
  }

  #run<T>(work: () => Promise<T>, urgent = false): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        this.#busy = true
        if (this.#idleTimer) clearTimeout(this.#idleTimer)
        this.#idleTimer = null
        work()
          .then(resolve, reject)
          .finally(() => {
            this.#busy = false
            if (!this.#pending.length) this.#scheduleIdle()
            this.#pump()
          })
      }
      const at = urgent ? this.#pending.findIndex((entry) => !entry.urgent) : -1
      if (at < 0) this.#pending.push({ urgent, start })
      else this.#pending.splice(at, 0, { urgent, start })
      this.#pump()
    })
  }

  #pump() {
    if (this.#busy) return
    this.#pending.shift()?.start()
  }

  #scheduleIdle() {
    if (this.#closed || !this.#worker) return
    this.#idleTimer = setTimeout(() => {
      this.#idleTimer = null
      void this.#run(() => this.#closeWorker())
    }, this.#idleMs)
    this.#idleTimer.unref()
  }

  async #closeWorker() {
    const worker = this.#worker
    this.#worker = null
    await worker?.close()
  }

  #ensureWorker() {
    if (this.#worker?.alive) return this.#worker
    rmSync(this.#tempDir, { recursive: true, force: true, maxRetries: 2 })
    mkdirSync(this.#tempDir, { recursive: true })
    this.#worker = this.#spawn(this.#layout.remotionDir, this.#tempDir)
    return this.#worker
  }

  async #prepare() {
    const missing = this.#missingDependencies()
    if (missing.length) throw new WorkerError({ kind: 'dependencies', message: missingDependenciesMessage(missing) })
    const fingerprint = `${await this.#fingerprint()}#probe${PROBE_VERSION}`
    const worker = this.#ensureWorker()
    if (fingerprint === this.#bundled && existsSync(path.join(this.#bundleDir, 'index.html'))) {
      return { worker, serveUrl: this.#bundleDir }
    }
    this.#writeState(null)
    const probeFile = path.join(this.#framesDir, PROBE_FILE)
    writeFileSync(probeFile, REMOTION_PROBE)
    await worker.request(
      {
        kind: 'bundle',
        entryFile: this.#layout.entryFile,
        probeFile,
        remotionDir: this.#layout.remotionDir,
        publicDir: this.#layout.publicDir,
        outDir: this.#bundleDir,
        webpackCacheDir: path.join(this.#framesDir, 'webpack'),
      },
      BUNDLE_TIMEOUT_MS,
    )
    this.#writeState(fingerprint)
    return { worker, serveUrl: this.#bundleDir }
  }

  compositions(): Promise<CompositionListing> {
    return this.#run(async () => {
      try {
        const { worker, serveUrl } = await this.#prepare()
        const compositions = await worker.request(
          { kind: 'compositions', serveUrl },
          this.#frameTimeoutMs + WATCHDOG_MARGIN_MS,
        )
        return { ok: true as const, compositions }
      } catch (error) {
        return { ok: false as const, failure: failureOf(error) }
      }
    })
  }

  warm(): Promise<void> {
    return this.#run(async () => {
      try {
        await this.#prepare()
      } catch {}
    }, true)
  }

  grab(request: GrabRequest, urgent = false): Promise<FrameGrab> {
    return this.#run(async () => {
      try {
        const { worker, serveUrl } = await this.#prepare()
        const perFrame = this.#frameTimeoutMs + WATCHDOG_MARGIN_MS
        const result = await worker.request(
          {
            kind: 'stills',
            serveUrl,
            composition: request.composition,
            targets: request.targets,
            maxSide: request.maxSide ?? this.#maxImageSide(),
            jpegQuality: JPEG_QUALITY,
            frameTimeoutMs: this.#frameTimeoutMs,
          },
          perFrame * (request.targets.length + 3),
        )
        return { ok: true as const, ...result }
      } catch (error) {
        return { ok: false as const, failure: failureOf(error) }
      }
    }, urgent)
  }

  checkSpans(request: { composition: string | null; everySeconds: number }, timeoutMs: number): Promise<CheckResult> {
    return this.#run(async () => {
      try {
        const { worker, serveUrl } = await this.#prepare()
        const result = await worker.request(
          { kind: 'check-spans', serveUrl, frameTimeoutMs: this.#frameTimeoutMs, ...request },
          timeoutMs,
        )
        return { ok: true as const, ...result }
      } catch (error) {
        return { ok: false as const, failure: failureOf(error) }
      }
    })
  }

  checkRender(request: CheckRender, timeoutMs: number): Promise<CheckResult> {
    return this.#run(async () => {
      try {
        const { worker, serveUrl } = await this.#prepare()
        const result = await worker.request(
          { kind: 'check-render', serveUrl, frameTimeoutMs: this.#frameTimeoutMs, ...request },
          timeoutMs,
        )
        return { ok: true as const, ...result }
      } catch (error) {
        return { ok: false as const, failure: failureOf(error) }
      }
    })
  }

  async close() {
    this.#closed = true
    if (this.#idleTimer) clearTimeout(this.#idleTimer)
    this.#idleTimer = null
    await this.#closeWorker()
  }
}
