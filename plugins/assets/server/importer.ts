import type { Stats } from 'node:fs'
import { lstat, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import {
  copyOf,
  hostPlatform,
  IMPORT_SCAN_LIMIT,
  ignoredEntry,
  isInsideHostPath,
  ProjectId,
  assetScanCopy as scanCopy,
} from '@dfs/contracts'
import type { ImportEstimate, ImportJob, ImportSkip, StartImportResponse } from '../shared/api.ts'
import { sourceCopy } from '../shared/copy/sources.ts'
import { importerCopy } from './copy/importer.ts'
import { storageCopy } from './copy/storage.ts'
import { randomId } from './hash.ts'
import type { Ingest } from './ingest.ts'
import type { KnownFiles } from './known-files.ts'
import { FileProblem, openProjectFile } from './open-file.ts'
import { extensionOf, ffprobe, IMAGE_EXTENSIONS, isMediaExtension, type Prober } from './probe.ts'
import type { StorageGate } from './storage.ts'
import { takeFileWhenWritable } from './take-file.ts'
import { describeWriteError } from './uploads.ts'

export const ESTIMATE_ENTRY_LIMIT = 20_000
export const LARGE_IMPORT = { files: 200, bytes: 50 * 1024 ** 3 }
const PUBLISH_INTERVAL_MS = 250
const BACKGROUND_WAIT_MS = 5000

export interface ImportCandidate {
  file: string
  rel: string
  size: number
}

export interface ScanResult {
  more: boolean
  files: ImportCandidate[]
  skipped: ImportSkip[]
}

export function errorText(error: unknown) {
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'unreadable' || code === 'EACCES' || code === 'EPERM') return copyOf(importerCopy).noPermission
  if (code === 'missing' || code === 'ENOENT') return copyOf(importerCopy).fileMissing
  if (code === 'EISDIR') return copyOf(importerCopy).isDir
  if (code === 'link' || code === 'outside') return copyOf(importerCopy).symlinkSkipped
  return code ?? (error as Error).message
}

export function pathFromImportedDir(dir: string, rel: string) {
  const name = path.basename(dir)
  return name ? `${name}/${rel}` : rel
}

export async function scanDirectory(
  root: string,
  limit = IMPORT_SCAN_LIMIT,
  entryLimit = Number.POSITIVE_INFINITY,
  signal?: AbortSignal,
  filter?: { include: (rel: string) => boolean; directory: (rel: string) => void; descend: (rel: string) => boolean },
): Promise<ScanResult> {
  let more = false
  let visited = 0
  const files: ImportCandidate[] = []
  const skipped: ImportSkip[] = []
  const walk = async (rel: string) => {
    let names: string[]
    try {
      if (filter && (await realpath(path.join(root, rel))) !== path.join(root, rel)) throw new FileProblem('link')
      filter?.directory(rel)
      names = (await readdir(path.join(root, rel))).sort((a, b) => a.localeCompare(b))
    } catch (error) {
      skipped.push({ path: rel || '.', kind: 'problem', reason: copyOf(importerCopy).dirReadFailed(errorText(error)) })
      return
    }
    for (const name of names) {
      if (signal?.aborted || more) return
      if (files.length >= limit || ++visited > entryLimit) {
        more = true
        return
      }
      const childRel = rel ? `${rel}/${name}` : name
      if (filter && !filter.include(childRel)) continue
      const full = path.join(root, childRel)
      let info: Stats
      try {
        info = await lstat(full)
      } catch (error) {
        skipped.push({ path: childRel, kind: 'problem', reason: copyOf(importerCopy).readFailed(errorText(error)) })
        continue
      }
      if (info.isSymbolicLink()) {
        skipped.push({ path: childRel, kind: 'ignored', reason: copyOf(importerCopy).symlinkSkipped })
        continue
      }
      const ignored = ignoredEntry(name, info.isDirectory())
      if (ignored) {
        skipped.push({ path: childRel, kind: 'ignored', reason: copyOf(scanCopy)[ignored] })
        continue
      }
      if (info.isDirectory()) {
        if (!filter || filter.descend(childRel)) await walk(childRel)
        continue
      }
      if (!info.isFile()) continue
      const ext = extensionOf(name)
      if (!isMediaExtension(ext)) {
        skipped.push({
          path: childRel,
          kind: 'not-media',
          reason: copyOf(importerCopy).notMedia(ext || copyOf(importerCopy).noExtension),
        })
        continue
      }
      files.push({ file: full, rel: childRel, size: Number(info.size) })
    }
  }
  await walk('')
  return { files, skipped, more }
}

export async function estimateImport(root: string, entryLimit = ESTIMATE_ENTRY_LIMIT): Promise<ImportEstimate> {
  const { files, more } = await scanDirectory(root, IMPORT_SCAN_LIMIT, entryLimit)
  return { dir: root, files: files.length, bytes: files.reduce((sum, file) => sum + file.size, 0), more }
}

export function isLargeImport(estimate: ImportEstimate, limits = LARGE_IMPORT) {
  return estimate.more || estimate.files > limits.files || estimate.bytes > limits.bytes
}

export interface ImporterOptions {
  gate: StorageGate
  ingest: Ingest
  known?: KnownFiles
  probe?: Prober
  now?: () => number
  publish?: (job: ImportJob) => void
  publishIntervalMs?: number
  large?: typeof LARGE_IMPORT
}

export interface StartImportOptions {
  confirmed?: boolean
  selected?: string[]
}

export class Importer {
  readonly #options: ImporterOptions
  readonly #probe: Prober
  readonly #now: () => number
  #job: ImportJob | null = null
  #running: { controller: AbortController; done: Promise<void>; background: boolean } | null = null
  #lastPublish = 0
  #timer: NodeJS.Timeout | null = null

  constructor(options: ImporterOptions) {
    this.#options = options
    this.#probe = options.probe ?? ffprobe
    this.#now = options.now ?? Date.now
  }

  get running() {
    return this.#running !== null
  }

  get job() {
    return this.#job ? structuredClone(this.#job) : null
  }

  get busy() {
    if (!this.#running) return null
    return this.#running.background ? copyOf(sourceCopy).checking : copyOf(importerCopy).importRunning
  }

  whenIdle() {
    return this.#running?.done ?? Promise.resolve()
  }

  async whenBackgroundDone() {
    if (!this.#running?.background) return
    let timer: NodeJS.Timeout | undefined
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, BACKGROUND_WAIT_MS)
    })
    await Promise.race([this.#running.done, waited])
    clearTimeout(timer)
  }

  #publishNow() {
    if (this.#timer) clearTimeout(this.#timer)
    this.#timer = null
    this.#lastPublish = this.#now()
    const job = this.job
    if (job) this.#options.publish?.(job)
  }

  #publishSoon() {
    const wait = (this.#options.publishIntervalMs ?? PUBLISH_INTERVAL_MS) - (this.#now() - this.#lastPublish)
    if (wait <= 0) return this.#publishNow()
    this.#timer ??= setTimeout(() => this.#publishNow(), wait)
  }

  async start(dir: string, projectId: string | null, options: StartImportOptions = {}): Promise<StartImportResponse> {
    await this.whenBackgroundDone()
    if (this.busy) return { ok: false, error: this.busy }
    if (!path.isAbsolute(dir)) return { ok: false, error: copyOf(importerCopy).needAbsolute }
    let root = path.resolve(dir)
    const storageRoot = await realpath(this.#options.gate.root).catch(() => path.resolve(this.#options.gate.root))
    if ((await lstat(root).catch(() => null))?.isSymbolicLink())
      return { ok: false, error: copyOf(importerCopy).symlinkSkipped }
    root = await realpath(root).catch(() => root)
    if (isInsideHostPath(root, storageRoot, hostPlatform())) {
      return { ok: false, error: copyOf(importerCopy).cantImportStorage }
    }
    if (isInsideHostPath(storageRoot, root, hostPlatform())) {
      return { ok: false, error: copyOf(importerCopy).containsStorage(storageRoot) }
    }
    try {
      if (!(await lstat(root)).isDirectory()) return { ok: false, error: copyOf(importerCopy).notDir(root) }
    } catch (error) {
      return { ok: false, error: copyOf(importerCopy).dirOpenFailed(errorText(error), root) }
    }
    const estimate = options.confirmed ? null : await estimateImport(root)
    await this.whenBackgroundDone()
    if (this.busy) return { ok: false, error: this.busy }
    if (estimate && isLargeImport(estimate, this.#options.large)) {
      return { ok: false, error: copyOf(importerCopy).largeDir, large: estimate }
    }
    const project = projectId && ProjectId.safeParse(projectId).success ? projectId : null
    return this.startWork(root, project, undefined, (job, signal) => this.#run(job, signal, options.selected))
  }

  startWork(
    root: string,
    project: string | null,
    operation: ImportJob['operation'],
    run: (job: ImportJob, signal: AbortSignal) => Promise<void>,
    background = false,
  ): StartImportResponse {
    if (this.busy) return { ok: false, error: this.busy }
    const job: ImportJob = {
      operation,
      id: randomId('imp'),
      dir: root,
      projectId: project,
      state: 'scanning',
      found: 0,
      processed: 0,
      bytesDone: 0,
      bytesTotal: 0,
      current: null,
      imported: [],
      linked: [],
      skipped: [],
      error: null,
      startedAt: this.#now(),
      endedAt: null,
      seen: false,
    }
    const controller = new AbortController()
    const done = run(job, controller.signal)
      .catch((error: unknown) => {
        job.state = controller.signal.aborted ? 'cancelled' : 'failed'
        if (!controller.signal.aborted) job.error = describeWriteError(error)
      })
      .finally(() => {
        job.endedAt = this.#now()
        job.current = null
        this.#running = null
        if (!background) this.#publishNow()
      })
    if (!background) this.#job = job
    this.#running = { controller, done, background }
    if (!background) this.#publishNow()
    return { ok: true, job: structuredClone(job) }
  }

  progress() {
    if (!this.#running?.background) this.#publishSoon()
  }

  cancel() {
    this.#running?.controller.abort()
  }

  markSeen(id: string) {
    if ((this.#running && !this.#running.background) || this.#job?.id !== id) return false
    if (!this.#job.seen) {
      this.#job.seen = true
      this.#publishNow()
    }
    return true
  }

  async #importOne(job: ImportJob, candidate: ImportCandidate, signal: AbortSignal, availableOnly: boolean) {
    const start = job.bytesDone
    const resize = (size: number) => {
      job.bytesTotal += size - candidate.size
      candidate.size = size
    }
    try {
      const result = await takeFileWhenWritable(
        this.#options,
        {
          open: () => openProjectFile(job.dir, candidate.rel),
          validate: async (temp) => {
            if (!IMAGE_EXTENSIONS.includes(extensionOf(candidate.file)) && !(await this.#probe(temp)))
              throw new FileProblem('notMedia')
          },
          sourceRoot: job.dir,
          availableOnly,
          folderPath: pathFromImportedDir(job.dir, candidate.rel),
          name: path.basename(candidate.file),
          projectId: job.projectId,
          relativePath: pathFromImportedDir(job.dir, candidate.rel),
          label: copyOf(storageCopy).import,
          onBytes: (count) => {
            job.bytesDone += count
            const copied = job.bytesDone - start
            if (copied > candidate.size) resize(copied)
            this.#publishSoon()
          },
        },
        {
          signal,
          onWaiting: (waiting) => {
            job.state = waiting ? 'waiting' : 'importing'
            this.#publishNow()
          },
          onAttempt: () => {
            job.bytesDone = start
          },
        },
      )
      resize(result.record.size)
      if (result.duplicate) {
        if (job.projectId) job.linked.push({ id: result.record.id, name: result.record.name, path: candidate.rel })
        job.skipped.push({
          path: candidate.rel,
          kind: 'duplicate',
          reason: copyOf(importerCopy).duplicate(result.record.name),
        })
      } else job.imported.push({ id: result.record.id, name: result.record.name })
    } catch (error) {
      if (signal.aborted) return false
      if ((error as NodeJS.ErrnoException).code === 'ENOSPC') throw error
      job.skipped.push({
        path: candidate.rel,
        kind: 'problem',
        reason:
          error instanceof FileProblem && error.code === 'notMedia'
            ? copyOf(importerCopy).probeFailed
            : copyOf(importerCopy).readFailed(errorText(error)),
      })
    }
    return true
  }

  async #run(job: ImportJob, signal: AbortSignal, selected?: string[]) {
    const scanned = await scanDirectory(job.dir, IMPORT_SCAN_LIMIT, Number.POSITIVE_INFINITY, signal)
    if (scanned.more) throw new Error(copyOf(scanCopy).limit)
    if (selected) {
      const wanted = new Set(selected)
      scanned.files = scanned.files.filter((file) => wanted.delete(file.rel))
      for (const missing of wanted)
        scanned.skipped.push({ path: missing, kind: 'problem', reason: copyOf(importerCopy).fileMissing })
    }
    job.skipped.push(...scanned.skipped)
    job.found = scanned.files.length
    job.bytesTotal = scanned.files.reduce((sum, file) => sum + file.size, 0)
    job.state = 'importing'
    this.#publishNow()
    for (const candidate of scanned.files) {
      if (signal.aborted) break
      job.current = candidate.rel
      this.#publishSoon()
      const before = job.bytesDone
      if (!(await this.#importOne(job, candidate, signal, selected !== undefined))) {
        job.bytesDone = before
        break
      }
      job.bytesDone = before + candidate.size
      job.processed += 1
      this.#publishSoon()
    }
    job.state = signal.aborted ? 'cancelled' : 'done'
  }
}
