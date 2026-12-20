import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { copyOf } from '@dfs/contracts'
import { collectorCopy } from './copy/collector.ts'
import { storageCopy } from './copy/storage.ts'
import { randomId, sha256Text } from './hash.ts'
import type { Ingest } from './ingest.ts'
import type { KnownFiles } from './known-files.ts'
import type { Library } from './library.ts'
import {
  FileProblem,
  type FileProblemCode,
  fingerprint,
  inspectProjectFile,
  type OpenFile,
  openProjectFile,
  pathMatches,
  projectRelPath,
} from './open-file.ts'
import { ffprobe, type Prober } from './probe.ts'
import type { StorageGate } from './storage.ts'
import { hashing, readableMedia, SETTLE_MS, settled, takeFileWhenWritable } from './take-file.ts'

export const COLLECT_AT_ONCE = 2
export const MENU_READ_BYTES = 64 * 1024 * 1024
export const ENDED_JOB_MS = 10 * 60 * 1000

export type RefusalCode = FileProblemCode | 'damaged' | 'full' | 'readOnly' | 'failed'

export interface Refusal {
  code: RefusalCode
  detail: string
}

export type CollectItem = { path: string } & (
  | { state: 'waiting' | 'running' | 'stopped' }
  | { state: 'added' | 'stored'; asset: { id: string; name: string } }
  | { state: 'refused'; refusal: Refusal }
)

export interface CollectView {
  id: string
  projectId: string
  ended: boolean
  stopped: boolean
  bytesDone: number
  bytesTotal: number
  items: CollectItem[]
}

export type CollectState =
  | { path: string; state: 'ready' }
  | { path: string; state: 'stored' }
  | { path: string; state: 'running'; job: string }
  | { path: string; state: 'refused'; refusal: Refusal }

interface Job extends CollectView {
  key: string
  threadId: string | null
  abort: AbortController
  noMore: boolean
  busy: boolean
  reported: boolean
  endedAt: number
  done: Promise<void>
}

export interface CollectorOptions {
  gate: StorageGate
  ingest: Ingest
  known: KnownFiles
  library: Pick<Library, 'byHash'>
  dirOf: (projectId: string) => Promise<string | null>
  probe?: Prober
  now?: () => number
  menuReadBytes?: number
}

export class CollectError extends Error {}

class Damaged extends Error {}

export function refusalText({ code, detail }: Refusal): string {
  const copy = copyOf(collectorCopy)
  if (code === 'notMedia') return copy.notMedia(detail || copy.noExtension)
  if (code === 'failed') return copy.failed(detail)
  return copy[code]
}

export function refusalOf(error: unknown): Refusal {
  if (error instanceof FileProblem) return { code: error.code, detail: error.ext }
  if (error instanceof Damaged) return { code: 'damaged', detail: '' }
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'ENOSPC' || code === 'EDQUOT') return { code: 'full', detail: '' }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return { code: 'readOnly', detail: '' }
  return { code: 'failed', detail: code ?? (error as Error).message }
}

function orAborted(work: Promise<unknown>, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = () => {
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done, { once: true })
    void work.then(done)
    if (signal.aborted) done()
  })
}

class Slots {
  #free: number
  readonly #queue: (() => void)[] = []

  constructor(count: number) {
    this.#free = count
  }

  async take(signal: AbortSignal) {
    signal.throwIfAborted()
    if (this.#free > 0) {
      this.#free -= 1
      return
    }
    await new Promise<void>((resolve, reject) => {
      const go = () => {
        signal.removeEventListener('abort', quit)
        resolve()
      }
      const quit = () => {
        this.#queue.splice(this.#queue.indexOf(go), 1)
        reject(signal.reason)
      }
      this.#queue.push(go)
      signal.addEventListener('abort', quit, { once: true })
    })
  }

  give() {
    const next = this.#queue.shift()
    if (next) next()
    else this.#free += 1
  }
}

export class Collector {
  readonly #options: CollectorOptions
  readonly #probe: Prober
  readonly #now: () => number
  readonly #slots = new Slots(COLLECT_AT_ONCE)
  readonly #jobs = new Map<string, Job>()
  readonly #taking = new Map<string, Promise<unknown>>()
  #closed = false

  constructor(options: CollectorOptions) {
    this.#options = options
    this.#probe = options.probe ?? ffprobe
    this.#now = options.now ?? Date.now
  }

  async #rootOf(projectId: string) {
    const dir = await this.#options.dirOf(projectId)
    const root = dir && (await realpath(dir).catch(() => null))
    if (!dir || !root) throw new CollectError(copyOf(collectorCopy).noProject)
    const relOf = (input: string) => {
      try {
        return projectRelPath(root, input)
      } catch (error) {
        if (dir === root) throw error
        return projectRelPath(dir, input)
      }
    }
    return { root, relOf }
  }

  #runningJob(projectId: string, rel: string) {
    for (const job of this.#jobs.values()) {
      if (job.projectId !== projectId || job.ended || job.abort.signal.aborted) continue
      if (job.items.some((item) => item.path === rel && (item.state === 'waiting' || item.state === 'running')))
        return job.id
    }
    return null
  }

  async states(projectId: string, paths: readonly string[]): Promise<CollectState[]> {
    const { root, relOf } = await this.#rootOf(projectId)
    let left = this.#options.menuReadBytes ?? MENU_READ_BYTES
    const states: CollectState[] = []
    for (const input of paths) {
      try {
        const rel = relOf(input)
        const job = this.#runningJob(projectId, rel)
        if (job) {
          states.push({ path: input, state: 'running', job })
          continue
        }
        const { full, info } = await inspectProjectFile(root, rel)
        const found = await this.#options.known.recognise(full, info)
        if (found.state !== 'unread' || info.size > BigInt(left)) {
          if (found.state === 'stored' && !(await pathMatches(full, info))) throw new FileProblem('changing')
          states.push({ path: input, state: found.state === 'stored' ? 'stored' : 'ready' })
          continue
        }
        left -= Number(info.size)
        const source = await openProjectFile(root, rel, info)
        try {
          const hash = await this.#hashOf(source, new AbortController().signal, () => {})
          const match = this.#options.library.byHash(hash)
          states.push({ path: input, state: match && match.preservation !== 'external' ? 'stored' : 'ready' })
        } finally {
          await source.close()
        }
      } catch (error) {
        states.push({ path: input, state: 'refused', refusal: refusalOf(error) })
      }
    }
    return states
  }

  async #hashOf(source: OpenFile, signal: AbortSignal, onBytes: (count: number) => void) {
    const readAt = Date.now()
    const size = Number(source.opened.size)
    const hash = size ? await hashing(source.stream(0, size - 1), signal, onBytes) : sha256Text('')
    const after = await source.now()
    if (fingerprint(source.opened) !== fingerprint(after) || !(await pathMatches(source.file, after)))
      throw new FileProblem('changing')
    this.#options.known.remember(source.file, after, hash, readAt)
    return hash
  }

  async run(projectId: string, paths: readonly string[], threadId: string | null = null): Promise<CollectView> {
    if (this.#closed) throw new CollectError(copyOf(collectorCopy).stopped)
    const { root, relOf } = await this.#rootOf(projectId)
    this.#forgetOld()
    const items = new Map<string, CollectItem>()
    for (const input of paths) {
      try {
        const rel = relOf(input)
        items.set(rel, { path: rel, state: 'waiting' })
      } catch (error) {
        items.set(input, { path: input, state: 'refused', refusal: refusalOf(error) })
      }
    }
    const sizes = new Map<string, number>()
    for (const item of items.values()) {
      if (item.state !== 'waiting') continue
      const found = await inspectProjectFile(root, item.path).catch(() => null)
      if (found) sizes.set(item.path, Number(found.info.size))
    }
    const key = JSON.stringify([projectId, threadId, [...items.keys()].sort()])
    for (const job of this.#jobs.values())
      if (job.key === key && !job.reported && !job.noMore && (!job.ended || threadId)) return this.#view(job)
    const job: Job = {
      id: randomId('col'),
      key,
      projectId,
      threadId,
      ended: false,
      stopped: false,
      bytesDone: 0,
      bytesTotal: [...sizes.values()].reduce((sum, size) => sum + size, 0),
      items: [...items.values()],
      abort: new AbortController(),
      noMore: false,
      busy: false,
      reported: false,
      endedAt: 0,
      done: Promise.resolve(),
    }
    this.#jobs.set(job.id, job)
    job.done = this.#work(job, root, sizes)
      .catch((error: unknown) => {
        for (const [at, item] of job.items.entries())
          if (item.state === 'waiting' || item.state === 'running')
            job.items[at] = { path: item.path, state: 'refused', refusal: refusalOf(error) }
      })
      .finally(() => {
        job.ended = true
        job.endedAt = this.#now()
      })
    return this.#view(job)
  }

  #view(job: Job): CollectView {
    const { id, projectId, ended, stopped, bytesDone, bytesTotal, items } = job
    return { id, projectId, ended, stopped, bytesDone, bytesTotal, items: structuredClone(items) }
  }

  #forgetOld() {
    for (const job of this.#jobs.values())
      if (job.ended && this.#now() - job.endedAt > ENDED_JOB_MS) this.#jobs.delete(job.id)
  }

  view(projectId: string, id: string) {
    const job = this.#jobs.get(id)
    return job?.projectId === projectId ? this.#view(job) : null
  }

  async wait(id: string, ms: number) {
    const job = this.#jobs.get(id)
    if (!job) return null
    const timer = new AbortController()
    await Promise.race([job.done, sleep(ms, undefined, { signal: timer.signal, ref: false }).catch(() => {})])
    timer.abort()
    if (job.ended) job.reported = true
    return this.#view(job)
  }

  async stop(projectId: string, id: string) {
    const job = this.#jobs.get(id)
    if (job?.projectId !== projectId) return null
    if (!job.ended) job.abort.abort()
    await job.done
    return this.#view(job)
  }

  turnStopped(threadId: string) {
    for (const job of this.#jobs.values()) {
      if (job.threadId !== threadId) continue
      job.noMore = true
      if (!job.ended && !job.busy) job.abort.abort()
    }
  }

  busy(projectId: string) {
    return [...this.#jobs.values()].some((job) => job.projectId === projectId && !job.ended)
  }

  async close() {
    this.#closed = true
    const running = [...this.#jobs.values()].filter((job) => !job.ended)
    for (const job of running) job.abort.abort()
    await Promise.all(running.map((job) => job.done))
  }

  async #work(job: Job, root: string, sizes: ReadonlyMap<string, number>) {
    const { signal } = job.abort
    for (const [at, item] of job.items.entries()) {
      if (item.state !== 'waiting') continue
      const start = job.bytesDone
      const set = (next: CollectItem) => {
        job.items[at] = next
      }
      if (job.noMore) job.abort.abort()
      try {
        await this.#slots.take(signal)
        try {
          set({ path: item.path, state: 'running' })
          set(await this.#inTurn(job, item.path, () => this.#collect(job, root, item.path, start)))
        } finally {
          job.busy = false
          this.#slots.give()
        }
      } catch (error) {
        if (signal.aborted) job.stopped = true
        set(
          signal.aborted
            ? { path: item.path, state: 'stopped' }
            : { path: item.path, state: 'refused', refusal: refusalOf(error) },
        )
      }
      if (!signal.aborted) job.bytesDone = start + (sizes.get(item.path) ?? 0)
    }
  }

  async #inTurn<T>(job: Job, rel: string, run: () => Promise<T>): Promise<T> {
    const key = `${job.projectId}\n${rel}`
    for (let other = this.#taking.get(key); other; other = this.#taking.get(key)) {
      await orAborted(other, job.abort.signal)
      job.abort.signal.throwIfAborted()
    }
    const taken = run()
    const settled = taken.catch(() => {}).finally(() => this.#taking.delete(key))
    this.#taking.set(key, settled)
    return taken
  }

  async #collect(job: Job, root: string, rel: string, start: number): Promise<CollectItem> {
    const { known, library, ingest } = this.#options
    const { signal } = job.abort
    const { projectId } = job
    const onBytes = (count: number) => {
      job.bytesDone += count
    }
    job.busy = true
    const source = await openProjectFile(root, rel)
    try {
      const found = await known.recognise(source.file, source.opened)
      let record = found.state === 'stored' ? found.record : undefined
      if (found.state === 'unread') record = library.byHash(await this.#hashOf(source, signal, onBytes))
      if (record) {
        if (!(await settled(source, signal))) throw new FileProblem('changing')
        const adopted = await ingest.adopt(
          this.#options.gate.root,
          { hash: record.hash, projectId, folderPath: null },
          record.size,
          signal,
          { current: () => pathMatches(source.file, source.opened) },
        )
        if (adopted) return { path: rel, state: 'stored', asset: { id: adopted.id, name: adopted.name } }
      }
    } finally {
      await source.close()
    }
    if (!(await readableMedia(source.file, this.#probe))) {
      const { info } = await inspectProjectFile(root, rel)
      const still = fingerprint(source.opened) === fingerprint(info) && Date.now() - Number(info.mtimeMs) > SETTLE_MS
      throw still ? new Damaged() : new FileProblem('changing')
    }
    const { record, duplicate } = await takeFileWhenWritable(
      this.#options,
      {
        open: () => openProjectFile(root, rel, source.opened),
        name: path.basename(rel),
        projectId,
        relativePath: rel,
        label: copyOf(storageCopy).collect,
        mustSettle: true,
        onBytes,
      },
      {
        signal,
        onWaiting: (waiting) => {
          job.busy = !waiting
          if (waiting && job.noMore) job.abort.abort()
        },
        onAttempt: () => {
          job.bytesDone = start
        },
      },
    )
    return { path: rel, state: duplicate ? 'stored' : 'added', asset: { id: record.id, name: record.name } }
  }
}
