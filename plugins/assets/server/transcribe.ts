import { fork } from 'node:child_process'
import { mkdir, opendir, readFile, rename, writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import { transcribeCopy } from './copy/transcribe.ts'
import { Queue } from './derive.ts'
import type { AssetRecord, Library, SearchFilter } from './library.ts'
import { MODEL_TAG, ModelError, type ModelStore } from './transcribe-model.ts'
import type { TranscribeView } from './transcribe-tool.ts'
import {
  type SpeechPiece,
  sentencesOf,
  type TranscriptSentence,
  type WorkerJob,
  type WorkerMessage,
} from './transcript.ts'

export const TRANSCRIBE_THREADS = Math.max(1, Math.min(8, availableParallelism()))
const STDERR_TAIL = 2000

export interface Transcript {
  model: string
  duration: number
  elapsedMs: number
  createdAt: number
  sentences: TranscriptSentence[]
}

export type TranscribeStage = 'model' | 'waiting' | 'loading' | 'running' | 'done' | 'failed'

export interface TranscribeJob {
  hash: string
  stage: TranscribeStage
  duration: number | null
  heard: number
  queuedAt: number
  startedAt: number | null
  transcript: Transcript | null
  cached: boolean
  error: string | null
  seen: boolean
  finished: Promise<void>
}

export interface TranscribeRun {
  pieces: SpeechPiece[]
  seconds: number
}

export type RunTranscription = (
  job: WorkerJob,
  onMessage: (message: WorkerMessage) => void,
  signal: AbortSignal,
) => Promise<TranscribeRun>

export interface TranscriberOptions {
  cacheDir: string
  models: ModelStore
  source: (record: AssetRecord) => string
  run?: RunTranscription
  now?: () => number
}

export const forkTranscription: RunTranscription = (job, onMessage, signal) =>
  new Promise((resolve, reject) => {
    const child = fork(new URL('./transcribe-worker.ts', import.meta.url), [], {
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      serialization: 'advanced',
      signal,
    })
    let stderr = ''
    let outcome: TranscribeRun | string | null = null
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-STDERR_TAIL)
    })
    child.on('message', (message: WorkerMessage) => {
      if (message.type === 'done') outcome = { pieces: message.pieces, seconds: message.seconds }
      else if (message.type === 'failed') outcome = message.error
      else onMessage(message)
    })
    child.on('error', (error) => reject(signal.aborted ? new Error(copyOf(transcribeCopy).interrupted) : error))
    child.on('exit', (code, signal) => {
      if (outcome && typeof outcome === 'object') resolve(outcome)
      else if (typeof outcome === 'string') reject(new Error(outcome))
      else
        reject(
          new Error(
            copyOf(transcribeCopy).workerExited(signal ?? copyOf(transcribeCopy).exitCode(code), stderr.trim()),
          ),
        )
    })
    child.send(job)
  })

export class Transcriber {
  readonly #options: TranscriberOptions
  readonly #run: RunTranscription
  readonly #now: () => number
  readonly #queue = new Queue(1)
  readonly #jobs = new Map<string, TranscribeJob>()
  readonly #stop = new AbortController()

  constructor(options: TranscriberOptions) {
    this.#options = options
    this.#run = options.run ?? forkTranscription
    this.#now = options.now ?? Date.now
  }

  file(record: Pick<AssetRecord, 'hash'>) {
    return path.join(this.#options.cacheDir, 'transcripts', `${record.hash}-${MODEL_TAG}.json`)
  }

  async cached(record: Pick<AssetRecord, 'hash'>): Promise<Transcript | null> {
    try {
      return JSON.parse(await readFile(this.file(record), 'utf8')) as Transcript
    } catch {
      return null
    }
  }

  async matching(library: Library, filter: SearchFilter, phrase: string) {
    const dir = await opendir(path.join(this.#options.cacheDir, 'transcripts')).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error
        return null
      },
    )
    const ids: string[] = []
    if (!dir) return ids
    const needle = phrase.toLowerCase()
    const suffix = `-${MODEL_TAG}.json`
    const hashes: string[] = []
    const check = async () => {
      for (const row of library.cachedCandidates(filter, hashes)) {
        const cached = await this.cached(row)
        if (cached?.sentences?.some((s) => s.text.toLowerCase().includes(needle))) ids.push(row.id)
      }
      hashes.length = 0
    }
    for await (const entry of dir) {
      if (!entry.isFile() || !entry.name.endsWith(suffix)) continue
      hashes.push(entry.name.slice(0, -suffix.length))
      if (hashes.length === 500) await check()
    }
    if (hashes.length) await check()
    return ids
  }

  async submit(record: AssetRecord): Promise<TranscribeJob> {
    const running = this.#jobs.get(record.hash)
    if (running && !(running.stage === 'failed' && running.seen)) return running
    const job: TranscribeJob = {
      hash: record.hash,
      stage: 'waiting',
      duration: record.duration,
      heard: 0,
      queuedAt: this.#now(),
      startedAt: null,
      transcript: null,
      cached: false,
      error: null,
      seen: false,
      finished: Promise.resolve(),
    }
    const saved = await this.cached(record)
    if (saved) return { ...job, stage: 'done', transcript: saved, cached: true }
    const again = this.#jobs.get(record.hash)
    if (again && !(again.stage === 'failed' && again.seen)) return again
    this.#jobs.set(record.hash, job)
    job.finished = this.#transcribe(record, job)
    return job
  }

  async wait(job: TranscribeJob, ms: number) {
    if (job.stage !== 'done' && job.stage !== 'failed' && ms > 0) {
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([job.finished, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))])
      clearTimeout(timer)
    }
    if (job.stage === 'failed') job.seen = true
    return job
  }

  async view(record: AssetRecord, waitMs: number): Promise<TranscribeView> {
    const job = await this.wait(await this.submit(record), waitMs)
    switch (job.stage) {
      case 'done':
        return { state: 'done', transcript: job.transcript as Transcript, cached: job.cached }
      case 'failed':
        return { state: 'failed', error: job.error ?? copyOf(transcribeCopy).failed }
      case 'model': {
        const progress = this.#options.models.progress
        return { state: 'model', received: progress?.received ?? 0, total: progress?.total ?? 0 }
      }
      case 'waiting':
        return { state: 'waiting' }
      default:
        return {
          state: job.stage,
          heard: job.heard,
          duration: job.duration,
          elapsedSeconds: Math.round((this.#now() - (job.startedAt ?? job.queuedAt)) / 1000),
        }
    }
  }

  get busy(): 'model' | 'transcribe' | null {
    const active = [...this.#jobs.values()].filter((job) => job.stage !== 'done' && job.stage !== 'failed')
    if (active.some((job) => job.stage === 'model') || this.#options.models.progress) return 'model'
    return active.length ? 'transcribe' : null
  }

  close() {
    this.#stop.abort()
  }

  async #transcribe(record: AssetRecord, job: TranscribeJob) {
    try {
      const models = this.#options.models
      if (!models.ready()) job.stage = 'model'
      const paths = await models.ensure()
      job.stage = 'waiting'
      await this.#queue.run(async () => {
        job.stage = 'loading'
        job.startedAt = this.#now()
        const run = await this.#run(
          { file: this.#options.source(record), ...paths, threads: TRANSCRIBE_THREADS },
          (message) => {
            if (message.type === 'loaded') job.stage = 'running'
            if (message.type === 'progress') job.heard = message.seconds
          },
          this.#stop.signal,
        )
        const transcript: Transcript = {
          model: MODEL_TAG,
          duration: Math.round(run.seconds * 100) / 100,
          elapsedMs: this.#now() - (job.startedAt ?? job.queuedAt),
          createdAt: this.#now(),
          sentences: sentencesOf(run.pieces),
        }
        const out = this.file(record)
        await mkdir(path.dirname(out), { recursive: true })
        const part = `${out}.${process.pid}.part`
        await writeFile(part, JSON.stringify(transcript))
        await rename(part, out)
        job.transcript = transcript
        job.stage = 'done'
      })
      this.#jobs.delete(record.hash)
    } catch (error) {
      job.error =
        error instanceof ModelError ? error.message : copyOf(transcribeCopy).failedWith((error as Error).message)
      job.stage = 'failed'
    }
  }
}
