import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DesktopUploadFix, DesktopUploadProblem } from '@dfs/contracts/uploads'
import type { FileIdentity } from './files.ts'

export const QUEUE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
export const SPOOL_FILE_LIMIT = 1024 * 1024 * 1024
export const SPOOL_TOTAL_LIMIT = 4 * 1024 * 1024 * 1024

export type QueueState = 'queued' | 'paused' | 'failed'

export interface QueueEntry {
  itemId: string
  batchId: string
  name: string
  size: number
  folderPath: string | null
  path: string | null
  spool: string | null
  identity: FileIdentity | null
  sample: { head: string; tail: string } | null
  sha256: string | null
  state: QueueState
  problem?: DesktopUploadProblem | null
  error: string | null
  fixes: DesktopUploadFix[]
  priority: number
  addedAt: number
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/

export class QueueStore {
  readonly #dir: string
  readonly #now: () => number

  constructor(dir: string, now: () => number = Date.now) {
    this.#dir = dir
    this.#now = now
  }

  get spoolDir() {
    return join(this.#dir, 'spool')
  }

  #file(connectionId: string) {
    if (!ID_PATTERN.test(connectionId)) throw new Error(`bad connection id ${connectionId}`)
    return join(this.#dir, `${connectionId}.json`)
  }

  load(connectionId: string): QueueEntry[] {
    let entries: QueueEntry[]
    try {
      const parsed = JSON.parse(readFileSync(this.#file(connectionId), 'utf8')) as { entries?: unknown }
      entries = Array.isArray(parsed.entries) ? (parsed.entries as QueueEntry[]) : []
    } catch {
      return []
    }
    const cutoff = this.#now() - QUEUE_MAX_AGE_MS
    const kept = entries.filter((entry) => entry && typeof entry.itemId === 'string' && entry.addedAt >= cutoff)
    for (const entry of entries) if (!kept.includes(entry) && entry?.spool) this.dropSpool(entry.spool)
    return kept
  }

  save(connectionId: string, entries: readonly QueueEntry[]) {
    const file = this.#file(connectionId)
    if (!entries.length) {
      rmSync(file, { force: true })
      return
    }
    mkdirSync(this.#dir, { recursive: true, mode: 0o700 })
    const temp = `${file}.${process.pid}.tmp`
    writeFileSync(temp, `${JSON.stringify({ version: 1, entries })}\n`, { mode: 0o600 })
    renameSync(temp, file)
  }

  connections() {
    try {
      return readdirSync(this.#dir)
        .filter((name) => name.endsWith('.json'))
        .map((name) => name.slice(0, -'.json'.length))
        .filter((id) => ID_PATTERN.test(id))
    } catch {
      return []
    }
  }

  forget(connectionId: string) {
    for (const entry of this.load(connectionId)) if (entry.spool) this.dropSpool(entry.spool)
    rmSync(this.#file(connectionId), { force: true })
  }

  spoolPath(id: string) {
    if (!ID_PATTERN.test(id)) throw new Error(`bad spool id ${id}`)
    return join(this.spoolDir, id)
  }

  spoolUsed() {
    try {
      return readdirSync(this.spoolDir).reduce((sum, name) => {
        try {
          return sum + statSync(join(this.spoolDir, name)).size
        } catch {
          return sum
        }
      }, 0)
    } catch {
      return 0
    }
  }

  dropSpool(id: string) {
    try {
      rmSync(this.spoolPath(id), { force: true })
    } catch {}
  }

  dropOrphanSpools(keep: ReadonlySet<string>) {
    try {
      for (const name of readdirSync(this.spoolDir)) if (!keep.has(name)) this.dropSpool(name)
    } catch {}
  }
}
