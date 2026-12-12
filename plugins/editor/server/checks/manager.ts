import path from 'node:path'
import type { EngineProject } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { checksText } from '../agent-text/checks.ts'
import { type CheckRequest, type PanelsResult, type RunOutcome, runChecks } from './run.ts'
import type { CheckSession } from './session.ts'

const say = () => agentCopy(checksText)

const KEEP_DONE = 8

export interface CheckJobRequest extends CheckRequest {
  dir: string
  composition: string | null
  root?: string
}

export interface CheckManagerOptions {
  cacheDir: string
  session(request: CheckJobRequest, tempDir: string): Promise<CheckSession | string>
  panels(): Promise<PanelsResult>
  revision(project: Pick<EngineProject, 'engine' | 'dir'>): Promise<string | null>
  now?: () => number
  limitMs?: number
}

export type JobState = 'waiting' | 'running' | 'done'

export interface CheckJob {
  key: string
  request: CheckJobRequest
  state: JobState
  progress: string
  queuedAt: number
  startedAt: number | null
  finishedAt: number | null
  revision: string | null
  outcome: RunOutcome | null
  done: Promise<RunOutcome>
}

export function requestKey(request: CheckJobRequest) {
  const thresholds = Object.fromEntries(
    Object.entries(request.thresholds)
      .filter(([, value]) => value.source === 'given')
      .sort(([a], [b]) => a.localeCompare(b)),
  )
  return JSON.stringify({
    engine: request.engine,
    dir: request.dir,
    root: request.root ?? null,
    composition: request.composition,
    shots: request.shots ? [...request.shots].sort() : null,
    kinds: [...request.kinds].sort(),
    thresholds,
    voice: request.voice ? [...request.voice].sort() : null,
  })
}

export class CheckManager {
  readonly #options: CheckManagerOptions
  readonly #jobs: CheckJob[] = []
  readonly #closing = new AbortController()
  #queue: Promise<unknown> = Promise.resolve()
  #next = 0

  constructor(options: CheckManagerOptions) {
    this.#options = options
  }

  #now() {
    return (this.#options.now ?? Date.now)()
  }

  async submit(request: CheckJobRequest): Promise<{ job: CheckJob; reused: boolean }> {
    const key = requestKey(request)
    const pending = this.#jobs.find((job) => job.key === key && job.state !== 'done')
    if (pending) return { job: pending, reused: false }
    const finished = this.#jobs.findLast((job) => job.key === key && job.state === 'done')
    const revision = request.root
      ? null
      : await this.#options.revision({ engine: request.engine, dir: request.dir }).catch(() => null)
    if (finished?.outcome?.ok && finished.revision !== null && finished.revision === revision)
      return { job: finished, reused: true }
    return { job: this.#start(key, request, revision), reused: false }
  }

  #start(key: string, request: CheckJobRequest, revision: string | null) {
    let resolve: (outcome: RunOutcome) => void = () => {}
    const done = new Promise<RunOutcome>((settle) => {
      resolve = settle
    })
    const job: CheckJob = {
      key,
      request,
      state: 'waiting',
      progress: say().k120,
      queuedAt: this.#now(),
      startedAt: null,
      finishedAt: null,
      revision,
      outcome: null,
      done,
    }
    this.#jobs.push(job)
    const run = this.#queue.then(() => this.#run(job))
    this.#queue = run.catch(() => {})
    void run.then(
      (outcome) => this.#finish(job, outcome, resolve),
      (error) => this.#finish(job, { ok: false, error: (error as Error).message ?? String(error) }, resolve),
    )
    return job
  }

  #finish(job: CheckJob, outcome: RunOutcome, resolve: (outcome: RunOutcome) => void) {
    job.state = 'done'
    job.outcome = outcome
    job.finishedAt = this.#now()
    job.progress = say().k119
    const done = this.#jobs.filter((entry) => entry.state === 'done')
    for (const old of done.slice(0, Math.max(0, done.length - KEEP_DONE))) this.#jobs.splice(this.#jobs.indexOf(old), 1)
    resolve(outcome)
  }

  async #run(job: CheckJob): Promise<RunOutcome> {
    if (this.#closing.signal.aborted) return { ok: false, error: say().k118 }
    job.state = 'running'
    job.startedAt = this.#now()
    job.progress = say().k117
    const id = this.#next++
    const base = path.join(this.#options.cacheDir, 'checks')
    const session = await this.#options.session(job.request, path.join(base, 'tmp'))
    if (typeof session === 'string') return { ok: false, error: session }
    try {
      return await runChecks(job.request, {
        session,
        panels: this.#options.panels,
        workDir: path.join(base, `run-${id}`),
        signal: this.#closing.signal,
        limitMs: this.#options.limitMs,
        now: this.#options.now,
        onProgress: (text) => {
          job.progress = text
        },
      })
    } finally {
      await session.close().catch(() => {})
    }
  }

  async wait(job: CheckJob, ms: number) {
    if (job.state === 'done' || ms <= 0) return
    let timer: NodeJS.Timeout | undefined
    await Promise.race([job.done, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))])
    clearTimeout(timer)
  }

  close() {
    this.#closing.abort()
  }
}
