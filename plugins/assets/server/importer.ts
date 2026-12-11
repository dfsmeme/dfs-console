import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, type Dirent, type Stats } from 'node:fs'
import { lstat, mkdir, readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { copyOf, hostPlatform, isInsideHostPath, ProjectId } from '@dfs/contracts'
import type { ImportEstimate, ImportJob, ImportSkip, StartImportResponse } from '../shared/api.ts'
import { importerCopy } from './copy/importer.ts'
import { storageCopy } from './copy/storage.ts'
import { randomId } from './hash.ts'
import type { Ingest } from './ingest.ts'
import { extensionOf, ffprobe, IMAGE_EXTENSIONS, isMediaExtension, type Prober } from './probe.ts'
import { isMovingError, type StorageGate } from './storage.ts'
import { describeWriteError } from './uploads.ts'

export const IMPORT_SCAN_LIMIT = 20_000
export const ESTIMATE_ENTRY_LIMIT = 20_000
export const LARGE_IMPORT = { files: 200, bytes: 50 * 1024 ** 3 }
export const IMPORT_RUNNING = (): string => copyOf(importerCopy).importRunning
const PUBLISH_INTERVAL_MS = 250

export interface ImportCandidate {
  file: string
  rel: string
  size: number
}

export interface ScanResult {
  files: ImportCandidate[]
  skipped: ImportSkip[]
}

function errorText(error: unknown) {
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'EACCES' || code === 'EPERM') return copyOf(importerCopy).noPermission
  if (code === 'ENOENT') return copyOf(importerCopy).fileMissing
  if (code === 'EISDIR') return copyOf(importerCopy).isDir
  return code ?? (error as Error).message
}

export function pathFromImportedDir(dir: string, rel: string) {
  const name = path.basename(dir)
  return name ? `${name}/${rel}` : rel
}

export async function scanDirectory(root: string, limit = IMPORT_SCAN_LIMIT): Promise<ScanResult> {
  const files: ImportCandidate[] = []
  const skipped: ImportSkip[] = []
  const walk = async (rel: string) => {
    let names: string[]
    try {
      names = (await readdir(path.join(root, rel))).sort((a, b) => a.localeCompare(b))
    } catch (error) {
      skipped.push({ path: rel || '.', kind: 'problem', reason: copyOf(importerCopy).dirReadFailed(errorText(error)) })
      return
    }
    for (const name of names) {
      if (files.length >= limit) return
      if (name.startsWith('.')) continue
      const childRel = rel ? `${rel}/${name}` : name
      const full = path.join(root, childRel)
      let info: Stats
      try {
        info = await lstat(full)
      } catch (error) {
        skipped.push({ path: childRel, kind: 'problem', reason: copyOf(importerCopy).readFailed(errorText(error)) })
        continue
      }
      if (info.isSymbolicLink()) {
        skipped.push({ path: childRel, kind: 'problem', reason: copyOf(importerCopy).symlinkSkipped })
        continue
      }
      if (info.isDirectory()) {
        if (name === 'node_modules') continue
        await walk(childRel)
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
  return { files, skipped }
}

export async function estimateImport(root: string, entryLimit = ESTIMATE_ENTRY_LIMIT): Promise<ImportEstimate> {
  const estimate: ImportEstimate = { dir: root, files: 0, bytes: 0, more: false }
  let visited = 0
  const stack = [root]
  while (stack.length) {
    const dir = stack.pop() as string
    let entries: Dirent[]
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (++visited > entryLimit || estimate.files >= IMPORT_SCAN_LIMIT) {
        estimate.more = true
        return estimate
      }
      if (entry.name.startsWith('.')) continue
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') stack.push(full)
        continue
      }
      if (!entry.isFile() || !isMediaExtension(extensionOf(entry.name))) continue
      estimate.files += 1
      estimate.bytes += await stat(full).then(
        (info) => Number(info.size),
        () => 0,
      )
    }
  }
  return estimate
}

export function isLargeImport(estimate: ImportEstimate, limits = LARGE_IMPORT) {
  return estimate.more || estimate.files > limits.files || estimate.bytes > limits.bytes
}

export async function copyHashing(src: string, dest: string, signal: AbortSignal, onBytes: (count: number) => void) {
  const hash = createHash('sha256')
  await pipeline(
    createReadStream(src),
    new Transform({
      transform(chunk: Buffer, _encoding, done) {
        hash.update(chunk)
        onBytes(chunk.length)
        done(null, chunk)
      },
    }),
    createWriteStream(dest, { flags: 'w' }),
    { signal },
  )
  return hash.digest('hex')
}

export interface ImporterOptions {
  gate: StorageGate
  ingest: Ingest
  probe?: Prober
  now?: () => number
  publish?: (job: ImportJob) => void
  publishIntervalMs?: number
  large?: typeof LARGE_IMPORT
}

export interface StartImportOptions {
  confirmed?: boolean
}

export class Importer {
  readonly #options: ImporterOptions
  readonly #probe: Prober
  readonly #now: () => number
  #job: ImportJob | null = null
  #running: Promise<void> | null = null
  #cancel: AbortController | null = null
  #lastPublish = 0
  #timer: NodeJS.Timeout | null = null

  constructor(options: ImporterOptions) {
    this.#options = options
    this.#probe = options.probe ?? ffprobe
    this.#now = options.now ?? Date.now
  }

  get job() {
    return this.#job ? structuredClone(this.#job) : null
  }

  whenIdle() {
    return this.#running ?? Promise.resolve()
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
    if (this.#running) return { ok: false, error: IMPORT_RUNNING() }
    if (!path.isAbsolute(dir)) return { ok: false, error: copyOf(importerCopy).needAbsolute }
    const root = path.resolve(dir)
    const storageRoot = path.resolve(this.#options.gate.root)
    if (isInsideHostPath(root, storageRoot, hostPlatform())) {
      return { ok: false, error: copyOf(importerCopy).cantImportStorage }
    }
    if (isInsideHostPath(storageRoot, root, hostPlatform())) {
      return { ok: false, error: copyOf(importerCopy).containsStorage(storageRoot) }
    }
    try {
      if (!(await stat(root)).isDirectory()) return { ok: false, error: copyOf(importerCopy).notDir(root) }
    } catch (error) {
      return { ok: false, error: copyOf(importerCopy).dirOpenFailed(errorText(error), root) }
    }
    if (!options.confirmed) {
      const estimate = await estimateImport(root)
      if (this.#running) return { ok: false, error: IMPORT_RUNNING() }
      if (isLargeImport(estimate, this.#options.large)) {
        return { ok: false, error: copyOf(importerCopy).largeDir, large: estimate }
      }
    }
    const project = projectId && ProjectId.safeParse(projectId).success ? projectId : null
    this.#job = {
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
    this.#cancel = new AbortController()
    this.#publishNow()
    this.#running = this.#run(this.#job, this.#cancel.signal)
      .catch((error: unknown) => {
        if (!this.#job) return
        this.#job.state = 'failed'
        this.#job.error = describeWriteError(error)
      })
      .finally(() => {
        if (this.#job) {
          this.#job.endedAt = this.#now()
          this.#job.current = null
        }
        this.#running = null
        this.#cancel = null
        this.#publishNow()
      })
    return { ok: true, job: this.job as ImportJob }
  }

  cancel() {
    this.#cancel?.abort()
  }

  markSeen(id: string) {
    if (this.#running || this.#job?.id !== id) return false
    if (!this.#job.seen) {
      this.#job.seen = true
      this.#publishNow()
    }
    return true
  }

  async #importOne(job: ImportJob, candidate: ImportCandidate, signal: AbortSignal) {
    const { gate, ingest } = this.#options
    const ext = extensionOf(candidate.file)
    if (!IMAGE_EXTENSIONS.includes(ext)) {
      const info = await this.#probe(candidate.file)
      if (!info) {
        job.skipped.push({ path: candidate.rel, kind: 'problem', reason: copyOf(importerCopy).probeFailed })
        return
      }
    }
    const start = job.bytesDone
    for (;;) {
      if (signal.aborted) return
      if (gate.moving) {
        job.state = 'waiting'
        this.#publishNow()
        await gate.whenWritable(signal).catch(() => {})
        if (signal.aborted) return
        job.state = 'importing'
        this.#publishNow()
      }
      job.bytesDone = start
      try {
        const result = await gate.write(
          async (root, writeSignal) => {
            const tempKey = `imports/${randomId('tmp')}.part`
            const temp = path.join(root, ...tempKey.split('/'))
            await mkdir(path.dirname(temp), { recursive: true })
            const both = AbortSignal.any([writeSignal, signal])
            let hash: string
            try {
              hash = await copyHashing(candidate.file, temp, both, (count) => {
                job.bytesDone += count
                this.#publishSoon()
              })
            } catch (error) {
              await rm(temp, { force: true })
              throw error
            }
            if (signal.aborted) {
              await rm(temp, { force: true })
              return null
            }
            return ingest.commit(root, {
              tempKey,
              hash,
              name: path.basename(candidate.file),
              size: candidate.size,
              projectId: job.projectId,
              sourcePath: candidate.file,
              relativePath: pathFromImportedDir(job.dir, candidate.rel),
            })
          },
          { abortable: true, label: copyOf(storageCopy).import },
        )
        if (!result) return
        if (result.duplicate) {
          if (job.projectId) job.linked.push({ id: result.record.id, name: result.record.name, path: candidate.rel })
          job.skipped.push({
            path: candidate.rel,
            kind: 'duplicate',
            reason: copyOf(importerCopy).duplicate(result.record.name),
          })
        } else job.imported.push({ id: result.record.id, name: result.record.name })
        return
      } catch (error) {
        if (signal.aborted) return
        if (isMovingError(error)) continue
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'ENOSPC') throw error
        job.skipped.push({
          path: candidate.rel,
          kind: 'problem',
          reason: copyOf(importerCopy).readFailed(errorText(error)),
        })
        return
      }
    }
  }

  async #run(job: ImportJob, signal: AbortSignal) {
    const scanned = await scanDirectory(job.dir)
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
      await this.#importOne(job, candidate, signal)
      if (!signal.aborted) job.bytesDone = before + candidate.size
      job.processed += 1
      this.#publishSoon()
    }
    job.state = signal.aborted ? 'cancelled' : 'done'
  }
}
