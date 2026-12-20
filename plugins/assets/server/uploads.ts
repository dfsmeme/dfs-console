import { createWriteStream } from 'node:fs'
import { lstat, mkdir, realpath, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { PassThrough, Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { copyOf, ProjectId, peerMachineOf, peerScopeOf, UPLOAD_SELECTION_COPY, type UploadOrigin } from '@dfs/contracts'
import {
  parseUploadBatchTarget,
  UPLOAD_BATCH_LIMIT,
  UPLOAD_DONE_KEEP_MS,
  UPLOAD_LEASE_MS,
  UPLOAD_SPEED_WINDOW_MS,
} from '@dfs/contracts/uploads'
import type {
  CreateUploadBatchBody,
  CreateUploadBatchResponse,
  UploadBatchItemsResponse,
  UploadBatchSummary,
  UploadClaimResponse,
  UploadEvent,
  UploadFailure,
  UploadItemInput,
  UploadSession,
  UploadState,
} from '../shared/api.ts'
import { UPLOAD_CHUNK_LIMIT, UPLOAD_SAMPLE_BYTES, UPLOAD_SIZE_LIMIT } from '../shared/api.ts'
import { offlineCopy } from '../shared/copy/offline.ts'
import { storageCopy } from './copy/storage.ts'
import { uploadsCopy } from './copy/uploads.ts'
import type { Database } from './db.ts'
import { transaction } from './db.ts'
import { randomId, sha256File, sha256Text } from './hash.ts'
import type { Ingest } from './ingest.ts'
import type { AssetRecord } from './library.ts'
import { cleanName } from './library.ts'
import type { Origin } from './offline-index.ts'
import { FileProblem, openStoredFile } from './open-file.ts'
import { type freeBytes, isMovingError, PlacementError, STORAGE_MOVING, type StorageGate } from './storage.ts'
import { VerifiedFiles } from './verified-files.ts'

export const UPLOAD_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
export const UPLOAD_GONE = (): string => copyOf(uploadsCopy).uploadGone

interface UploadRow {
  id: string
  fingerprint: string
  name: string
  size: number
  mime_type: string | null
  project_id: string | null
  folder_path: string | null
  part_key: string
  state: string
  asset_id: string | null
  duplicate: number
  error: string | null
  created_at: number
  updated_at: number
  batch_id: string | null
  ordinal: number
  last_modified: number | null
  lease_device: string | null
  lease_until: number | null
  sha256: string | null
  expired_at: number | null
  origin: string | null
}

interface BatchRow {
  id: string
  device_id: string
  backend: string
  target: string
  project_id: string | null
  folder: string | null
  state: string
  created_at: number
  updated_at: number
}

export type UploadResult =
  | { ok: true; session: UploadSession; record: AssetRecord | null }
  | { ok: false; reason: UploadFailure; error: string; session: UploadSession | null }

export type CreateResult = { ok: true; session: UploadSession } | { ok: false; error: string }

class TooManyBytes extends Error {}

export function describeWriteError(error: unknown) {
  const code = (error as NodeJS.ErrnoException).code
  if (code === 'EIO') return copyOf(storageCopy).io
  if (code === 'ENOSPC') return copyOf(uploadsCopy).diskFull
  if (code === 'EACCES' || code === 'EPERM') return copyOf(uploadsCopy).noWritePermission
  if (error instanceof TooManyBytes) return copyOf(uploadsCopy).tooManyBytes
  return (error as Error).message
}

function limiter(max: number) {
  let seen = 0
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      seen += chunk.length
      if (seen > max) done(new TooManyBytes())
      else done(null, chunk)
    },
  })
}

export function drain(stream: Readable) {
  if (stream.readableEnded || stream.destroyed) return Promise.resolve()
  return new Promise<void>((resolve) => {
    stream.once('end', resolve)
    stream.once('close', resolve)
    stream.once('error', () => resolve())
    stream.resume()
  })
}

function ignore() {}

export function senderKey(device: string, sender: string | null) {
  const page = sender?.trim()
  return page && page.length <= 100 ? `${device}#${page}` : device
}

function sampleOf(text: unknown, expected: number) {
  if (typeof text !== 'string' || text.length > Math.ceil(UPLOAD_SAMPLE_BYTES / 3) * 4) return Buffer.alloc(0)
  const bytes = Buffer.from(text, 'base64')
  return bytes.length === expected ? bytes : Buffer.alloc(0)
}

export const FOLDER_PATH_LIMIT = 1024

export function cleanFolderPath(value: unknown, name: string) {
  if (typeof value !== 'string' || value.length > FOLDER_PATH_LIMIT) return null
  const segments = value.split('/')
  if (segments.length < 2 || segments.at(-1) !== name) return null
  const plain = segments.every(
    (segment) => segment !== '' && segment !== '.' && segment !== '..' && !/[\\\p{Cc}]/u.test(segment),
  )
  return plain ? value : null
}

const ORIGIN_ID = /^ast_[0-9A-HJKMNP-TV-Z]{26}$/

export function originOf(value: unknown, scope: string | null): UploadOrigin | null {
  if (!scope || !value || typeof value !== 'object') return null
  const origin = value as Record<string, unknown>
  const machine = peerMachineOf(scope)
  if (origin.machine !== machine || typeof origin.assetId !== 'string' || !ORIGIN_ID.test(origin.assetId)) return null
  const name = typeof origin.name === 'string' ? origin.name.slice(0, 100) : ''
  return { machine, name, assetId: origin.assetId }
}

function uploadFingerprint(body: UploadItemInput, name: string, projectId: string | null, folderPath: string | null) {
  const expected = Math.min(body.size, UPLOAD_SAMPLE_BYTES)
  const head = sha256Text(sampleOf(body.head, expected))
  const tail = sha256Text(sampleOf(body.tail, expected))
  return sha256Text(
    [name, body.size, body.lastModified ?? '', projectId ?? '', head, tail, ...(folderPath ? [folderPath] : [])].join(
      '\0',
    ),
  )
}

async function sizeOf(file: string) {
  try {
    return (await stat(file)).size
  } catch {
    return 0
  }
}

export interface UploadsOptions {
  db: Database
  gate: StorageGate
  ingest: Ingest
  now?: () => number
  onEvent?: (event: UploadEvent) => void
}

export const LOCAL_DEVICE = 'local'
const UNFINISHED = "('queued', 'uploading', 'paused', 'finishing')"
const BATCH_EVENT_MS = 1000

export type BatchAction = 'pause' | 'resume' | 'cancel' | 'retry'
export type ItemAction = 'pause' | 'resume' | 'retry' | 'restart'

export class Uploads {
  readonly #db: Database
  readonly #gate: StorageGate
  readonly #ingest: Ingest
  readonly #now: () => number
  readonly #onEvent: (event: UploadEvent) => void
  readonly #parts = new VerifiedFiles()
  readonly #finishing = new Map<string, Promise<UploadResult>>()
  readonly #received = new Map<string, { at: number; bytes: number }[]>()
  readonly #pendingBatches = new Map<string, ReturnType<typeof setTimeout> | null>()
  #lastChunkAt: number | null = null

  constructor(options: UploadsOptions) {
    this.#db = options.db
    this.#gate = options.gate
    this.#ingest = options.ingest
    this.#now = options.now ?? Date.now
    this.#onEvent = options.onEvent ?? (() => {})
    this.#db.prepare("UPDATE uploads SET state = 'uploading' WHERE state = 'finishing'").run()
    this.#adoptLegacy()
    this.#db.prepare("UPDATE uploads SET state='paused' WHERE fingerprint LIKE 'offline:%' AND state='uploading'").run()
  }

  #adoptLegacy() {
    const orphans = this.#db
      .prepare("SELECT id FROM uploads WHERE batch_id IS NULL AND fingerprint NOT LIKE 'offline:%'")
      .all() as { id: string }[]
    if (!orphans.length) return
    const id = randomId('ubt')
    const now = this.#now()
    this.#db
      .prepare(
        `INSERT INTO upload_batches (id, device_id, backend, target, project_id, folder, state, created_at, updated_at)
         VALUES (?, ?, 'browser', ?, NULL, NULL, 'active', ?, ?)`,
      )
      .run(id, LOCAL_DEVICE, JSON.stringify({ kind: 'library', projectId: null }), now, now)
    this.#db
      .prepare("UPDATE uploads SET batch_id = ? WHERE batch_id IS NULL AND fingerprint NOT LIKE 'offline:%'")
      .run(id)
  }

  #row(id: string) {
    return this.#db.prepare('SELECT * FROM uploads WHERE id = ?').get(id) as UploadRow | undefined
  }

  #batchRow(id: string) {
    return this.#db.prepare('SELECT * FROM upload_batches WHERE id = ?').get(id) as BatchRow | undefined
  }

  #availableOnly(row: UploadRow) {
    const batch = row.batch_id ? this.#batchRow(row.batch_id) : null
    return batch ? JSON.parse(batch.target).availableOnly === true : false
  }

  #partFile(row: UploadRow) {
    return this.#gate.path(row.part_key)
  }

  async #session(row: UploadRow): Promise<UploadSession> {
    const offset =
      row.state === 'done'
        ? row.size
        : row.state === 'queued'
          ? 0
          : Math.min(row.size, await sizeOf(this.#partFile(row)))
    return {
      id: row.id,
      batchId: row.batch_id,
      ordinal: row.ordinal,
      name: row.name,
      size: row.size,
      lastModified: row.last_modified,
      offset,
      state: row.state as UploadState,
      projectId: row.project_id,
      folderPath: row.folder_path,
      assetId: row.asset_id,
      duplicate: row.duplicate === 1,
      expired: row.expired_at !== null,
      error: row.error,
      sender: row.lease_until !== null && row.lease_until > this.#now() ? row.lease_device : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  #offlineRow(key: string) {
    const row = this.#db
      .prepare('SELECT * FROM uploads WHERE fingerprint=? AND batch_id IS NULL')
      .get(`offline:${key}`) as UploadRow | undefined
    if (row && row.part_key !== `uploads/${row.id}.part`) throw new Error(copyOf(offlineCopy).stale)
    return row
  }

  async cancelOffline(key: string) {
    const row = this.#offlineRow(key)
    if (row) await this.cancel(row.id, null)
  }

  async #completePart(row: UploadRow) {
    if (!row.sha256 || row.expired_at !== null) return false
    const source = await openStoredFile(this.#gate.root, row.part_key).catch((error) => {
      if (error instanceof FileProblem && error.code === 'missing') return null
      throw error
    })
    if (!source) return false
    try {
      return await this.#parts.matches(source, { hash: row.sha256, size: row.size }, this.#gate.readSignal())
    } finally {
      await source.close()
    }
  }

  async offlinePart(key: string, origin: Origin, size: number) {
    const row = this.#offlineRow(key)
    if (!row || row.expired_at !== null || row.state === 'done') return null
    const saved: Origin | undefined = row.origin ? JSON.parse(row.origin).origin : undefined
    if (
      !saved ||
      row.sha256 !== origin.hash ||
      row.size !== size ||
      saved.hash !== origin.hash ||
      saved.machine !== origin.machine ||
      saved.project !== origin.project ||
      saved.id !== origin.id ||
      saved.key !== origin.key
    )
      throw new Error(copyOf(offlineCopy).stale)
    const part = this.#partFile(row)
    const info = await lstat(part, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (!info) return null
    if (!info.isFile() || info.nlink !== 1n || (await realpath(part)) !== part)
      throw new Error(copyOf(offlineCopy).changed)
    const offset = Number(info.size)
    if (offset > size || (offset < size && row.state === 'failed')) return null
    if (offset === size && !(await this.#completePart(row))) return null
    return { id: row.id, offset }
  }

  async beginOffline(key: string, name: string, size: number, origin: Origin, expected: number) {
    const current = await this.offlinePart(key, origin, size)
    if ((current?.offset ?? 0) !== expected) throw new Error(copyOf(offlineCopy).changed)
    if (current) {
      this.#setState(current.id, 'uploading')
      return current
    }
    await this.cancelOffline(key)
    const checked = this.#validate({ name, size }, null)
    if (checked.error !== null) throw new Error(checked.error)
    const id = randomId('upl')
    const now = this.#now()
    this.#db
      .prepare(`INSERT INTO uploads(id,fingerprint,name,size,part_key,state,created_at,updated_at,sha256,origin)
    VALUES (?,?,?,?,?,'uploading',?,?,?,?)`)
      .run(
        id,
        `offline:${key}`,
        checked.name,
        size,
        `uploads/${id}.part`,
        now,
        now,
        origin.hash,
        JSON.stringify({ origin, machine: origin.machine, name: origin.machineName, assetId: origin.id }),
      )
    return { id, offset: 0 }
  }

  async session(id: string) {
    const row = this.#row(id)
    return row ? this.#session(row) : null
  }

  #itemChanged(id: string) {
    const row = this.#row(id)
    if (!row?.batch_id) return
    void this.#session(row).then((item) => this.#onEvent({ type: 'upload-item', item }))
    if (row.batch_id) this.#batchChanged(row.batch_id)
  }

  #batchChanged(batchId: string, now = false) {
    if (this.#pendingBatches.has(batchId) && !now) return
    const existing = this.#pendingBatches.get(batchId)
    if (existing) clearTimeout(existing)
    const fire = () => {
      this.#pendingBatches.delete(batchId)
      void this.summary(batchId).then((batch) => this.#onEvent({ type: 'uploads-changed', batchId, batch }))
    }
    if (now) {
      this.#pendingBatches.set(batchId, null)
      fire()
      return
    }
    this.#pendingBatches.set(batchId, setTimeout(fire, BATCH_EVENT_MS))
  }

  #touchBatch(batchId: string) {
    this.#db.prepare('UPDATE upload_batches SET updated_at = ? WHERE id = ?').run(this.#now(), batchId)
  }

  #validate(body: UploadItemInput, projectId: string | null) {
    const name = cleanName(body.name ?? '')
    if (!name) return { error: copyOf(uploadsCopy).emptyName, name: String(body.name ?? '').slice(0, 200) || '?' }
    if (!Number.isInteger(body.size) || body.size <= 0) return { error: copyOf(uploadsCopy).emptyFile, name }
    if (body.size > UPLOAD_SIZE_LIMIT) return { error: copyOf(uploadsCopy).tooLarge, name }
    const folderPath = cleanFolderPath(body.folderPath, name)
    if (body.folderPath && !folderPath) return { error: copyOf(uploadsCopy).badFolder, name }
    return { error: null, name, folderPath, fingerprint: uploadFingerprint(body, name, projectId, folderPath) }
  }

  #insertItem(
    batchId: string,
    ordinal: number,
    body: UploadItemInput,
    projectId: string | null,
    scope: string | null,
    assigned?: Set<string>,
  ) {
    const checked = this.#validate(body, projectId)
    const origin = originOf(body.origin, scope)
    const now = this.#now()
    const lastModified = Number.isFinite(body.lastModified) ? Math.trunc(body.lastModified as number) : null
    if (checked.error === null) {
      const candidates = this.#db
        .prepare(
          `SELECT u.id, u.state, b.device_id FROM uploads u JOIN upload_batches b ON b.id = u.batch_id
           WHERE u.fingerprint = ? AND u.state IN ${UNFINISHED} ORDER BY u.updated_at DESC`,
        )
        .all(checked.fingerprint) as { id: string; state: string; device_id: string }[]
      const existing = candidates.find((row) => !assigned?.has(row.id) && peerScopeOf(row.device_id) === scope)
      if (existing) {
        const state = existing.state === 'paused' ? 'uploading' : existing.state
        this.#db
          .prepare('UPDATE uploads SET batch_id = ?, ordinal = ?, state = ?, updated_at = ? WHERE id = ?')
          .run(batchId, ordinal, state, now, existing.id)
        return existing.id
      }
    }
    const id = randomId('upl')
    this.#db
      .prepare(
        `INSERT INTO uploads (id, fingerprint, name, size, mime_type, project_id, folder_path, part_key, state, error,
           batch_id, ordinal, last_modified, created_at, updated_at, origin)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        checked.error === null ? checked.fingerprint : `bad:${id}`,
        checked.name,
        Number.isInteger(body.size) && body.size > 0 ? body.size : 0,
        body.type?.slice(0, 200) ?? null,
        projectId,
        checked.error === null ? checked.folderPath : null,
        `uploads/${id}.part`,
        checked.error === null ? 'queued' : 'failed',
        checked.error,
        batchId,
        ordinal,
        lastModified,
        now,
        now,
        origin ? JSON.stringify(origin) : null,
      )
    return id
  }

  #addItems(
    batchId: string,
    projectId: string | null,
    items: readonly UploadItemInput[],
    scope: string | null,
    distinct = false,
  ) {
    const { last } = this.#db
      .prepare('SELECT COALESCE(MAX(ordinal), -1) AS last FROM uploads WHERE batch_id = ?')
      .get(batchId) as { last: number }
    const assigned = distinct ? new Set<string>() : undefined
    return transaction(this.#db, () =>
      items.map((item, index) => {
        const id = this.#insertItem(batchId, last + 1 + index, item, projectId, scope, assigned)
        assigned?.add(id)
        return id
      }),
    )
  }

  #checkItems(items: unknown): string | null {
    if (!Array.isArray(items) || !items.length) return copyOf(uploadsCopy).noItems
    if (items.length > UPLOAD_BATCH_LIMIT) return copyOf(uploadsCopy).tooManyItems(UPLOAD_BATCH_LIMIT)
    return null
  }

  async createBatch(body: CreateUploadBatchBody, device = LOCAL_DEVICE): Promise<CreateUploadBatchResponse> {
    const problem = this.#checkItems(body.items)
    if (problem) return { ok: false, error: problem }
    const target = parseUploadBatchTarget(body.target, body.items.length)
    if (target === 'old-page') return { ok: false, error: copyOf(UPLOAD_SELECTION_COPY).oldPage }
    if (!target) return { ok: false, error: copyOf(uploadsCopy).badTarget }
    const projectId = body.projectId && ProjectId.safeParse(body.projectId).success ? body.projectId : null
    const id = randomId('ubt')
    const now = this.#now()
    const folder = typeof body.folder === 'string' ? body.folder.trim().slice(0, 200) || null : null
    const backend = body.backend === 'desktop' ? 'desktop' : 'browser'
    this.#db
      .prepare(
        `INSERT INTO upload_batches (id, device_id, backend, target, project_id, folder, state, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
      )
      .run(id, device, backend, JSON.stringify(target), projectId, folder, now, now)
    const ids = this.#addItems(id, projectId, body.items, peerScopeOf(device), target.kind === 'thread-selection')
    const [batch, page] = await Promise.all([
      this.summary(id),
      target.kind === 'thread-selection' ? this.items(id, 0, ids.length) : null,
    ])
    this.#batchChanged(id, true)
    return { ok: true, batch: batch as UploadBatchSummary, items: page?.items ?? (await this.#sessions(ids)) }
  }

  async addToBatch(batchId: string, items: UploadItemInput[]): Promise<CreateUploadBatchResponse> {
    const batch = this.#batchRow(batchId)
    if (!batch) return { ok: false, error: copyOf(uploadsCopy).noBatch }
    if (JSON.parse(batch.target).kind === 'thread-selection') return { ok: false, error: copyOf(uploadsCopy).badTarget }
    const problem = this.#checkItems(items)
    if (problem) return { ok: false, error: problem }
    const ids = this.#addItems(batchId, batch.project_id, items, peerScopeOf(batch.device_id))
    this.#touchBatch(batchId)
    this.#batchChanged(batchId, true)
    return { ok: true, batch: (await this.summary(batchId)) as UploadBatchSummary, items: await this.#sessions(ids) }
  }

  async create(body: UploadItemInput & { projectId?: string | null }) {
    const created = await this.createBatch({
      target: { kind: 'library', projectId: body.projectId ?? null },
      projectId: body.projectId ?? null,
      folder: null,
      backend: 'browser',
      items: [body],
    })
    if (!created.ok) return created
    const session = created.items[0] as UploadSession
    if (session.state === 'failed') return { ok: false as const, error: session.error ?? '' }
    return { ok: true as const, session }
  }

  async #sessions(ids: readonly string[]) {
    const out: UploadSession[] = []
    for (const id of ids) {
      const row = this.#row(id)
      if (row) out.push(await this.#session(row))
    }
    return out
  }

  #speedOf(batchId: string) {
    const now = this.#now()
    const samples = (this.#received.get(batchId) ?? []).filter((sample) => now - sample.at <= UPLOAD_SPEED_WINDOW_MS)
    this.#received.set(batchId, samples)
    if (!samples.length) return 0
    const bytes = samples.reduce((sum, sample) => sum + sample.bytes, 0)
    const span = Math.max(1000, now - (samples[0] as { at: number }).at)
    return Math.round((bytes / span) * 1000)
  }

  hasUploadWork(ms: number) {
    if (this.#lastChunkAt !== null && this.#now() - this.#lastChunkAt < ms) return true
    return Boolean(
      this.#db
        .prepare(
          "SELECT 1 FROM uploads WHERE state IN ('queued', 'uploading', 'finishing') AND expired_at IS NULL LIMIT 1",
        )
        .get(),
    )
  }

  #noteReceived(batchId: string | null, bytes: number) {
    if (bytes > 0) this.#lastChunkAt = this.#now()
    if (!batchId || bytes <= 0) return
    const samples = this.#received.get(batchId) ?? []
    samples.push({ at: this.#now(), bytes })
    this.#received.set(batchId, samples)
  }

  async summary(batchId: string): Promise<UploadBatchSummary | null> {
    const batch = this.#batchRow(batchId)
    if (!batch) return null
    const rows = this.#db.prepare('SELECT * FROM uploads WHERE batch_id = ?').all(batchId) as unknown as UploadRow[]
    const counts = { total: rows.length, done: 0, duplicate: 0, failed: 0, queued: 0, paused: 0, expired: 0 }
    let total = 0
    let received = 0
    let leased = false
    const now = this.#now()
    for (const row of rows) {
      total += row.size
      if (row.lease_until !== null && row.lease_until > now) leased = true
      if (row.state === 'done') {
        counts.done += 1
        if (row.duplicate === 1) counts.duplicate += 1
        received += row.size
        continue
      }
      if (row.expired_at !== null) {
        counts.expired += 1
        continue
      }
      if (row.state === 'failed') counts.failed += 1
      else if (row.state === 'paused') counts.paused += 1
      else counts.queued += 1
      if (row.state !== 'queued') received += Math.min(row.size, await sizeOf(this.#partFile(row)))
    }
    const unfinished = counts.queued + counts.paused > 0
    const state = !unfinished ? 'done' : batch.state === 'paused' && counts.queued === 0 ? 'paused' : 'active'
    return {
      id: batch.id,
      deviceId: batch.device_id,
      backend: batch.backend === 'desktop' ? 'desktop' : 'browser',
      target: JSON.parse(batch.target) as unknown,
      projectId: batch.project_id,
      folder: batch.folder,
      state,
      counts,
      bytes: { total, received },
      speed: this.#speedOf(batchId),
      leased,
      createdAt: batch.created_at,
      updatedAt: batch.updated_at,
    }
  }

  async batches(scope: string | null = null): Promise<UploadBatchSummary[]> {
    const rows = (scope
      ? this.#db
          .prepare('SELECT id FROM upload_batches WHERE substr(device_id, 1, ?) = ? ORDER BY created_at')
          .all(scope.length, scope)
      : this.#db.prepare('SELECT id FROM upload_batches ORDER BY created_at').all()) as unknown as { id: string }[]
    const cutoff = this.#now() - UPLOAD_DONE_KEEP_MS
    const out: UploadBatchSummary[] = []
    for (const { id } of rows) {
      const summary = await this.summary(id)
      if (!summary) continue
      const settled = summary.counts.failed === 0 && summary.counts.expired === 0
      if (summary.state === 'done' && settled && summary.updatedAt < cutoff) continue
      out.push(summary)
    }
    return out
  }

  async items(batchId: string, cursor: number, limit: number): Promise<UploadBatchItemsResponse> {
    const rows = this.#db
      .prepare('SELECT * FROM uploads WHERE batch_id = ? AND ordinal >= ? ORDER BY ordinal LIMIT ?')
      .all(batchId, cursor, limit + 1) as unknown as UploadRow[]
    const page = rows.slice(0, limit)
    const next = rows.length > limit ? (rows[limit] as UploadRow).ordinal : null
    return { items: await Promise.all(page.map((row) => this.#session(row))), next }
  }

  async claim(batchId: string, items: UploadItemInput[], device = LOCAL_DEVICE): Promise<UploadClaimResponse> {
    const batch = this.#batchRow(batchId)
    if (!batch || !Array.isArray(items)) return { matches: [] }
    const scope = peerScopeOf(device)
    if (scope && peerScopeOf(batch.device_id) !== scope) return { matches: [] }
    const matches: (UploadSession | null)[] = []
    const next = JSON.parse(batch.target).kind === 'thread-selection' ? new Map<string, number>() : null
    for (const item of items.slice(0, UPLOAD_BATCH_LIMIT)) {
      const checked = this.#validate(item, batch.project_id)
      const row =
        checked.error === null
          ? (this.#db
              .prepare(
                `SELECT * FROM uploads WHERE batch_id = ? AND fingerprint = ? AND state != 'done' AND expired_at IS NULL
                 AND ordinal >= ? ORDER BY ordinal LIMIT 1`,
              )
              .get(batchId, checked.fingerprint, next?.get(checked.fingerprint) ?? 0) as UploadRow | undefined)
          : undefined
      if (row) next?.set(row.fingerprint, row.ordinal + 1)
      matches.push(row ? await this.#session(row) : null)
    }
    if (matches.some(Boolean)) {
      this.#db
        .prepare("UPDATE upload_batches SET device_id = ?, backend = 'browser', updated_at = ? WHERE id = ?")
        .run(device, this.#now(), batchId)
      this.#batchChanged(batchId, true)
    }
    return { matches }
  }

  async batchAction(batchId: string, action: BatchAction) {
    const batch = this.#batchRow(batchId)
    if (!batch) return false
    const now = this.#now()
    if (action === 'pause') {
      this.#db.prepare("UPDATE upload_batches SET state = 'paused', updated_at = ? WHERE id = ?").run(now, batchId)
      const ids = this.#db
        .prepare("SELECT id FROM uploads WHERE batch_id = ? AND state IN ('queued', 'uploading')")
        .all(batchId) as { id: string }[]
      for (const { id } of ids) this.#setPaused(id, true)
    } else if (action === 'resume') {
      this.#db.prepare("UPDATE upload_batches SET state = 'active', updated_at = ? WHERE id = ?").run(now, batchId)
      const ids = this.#db.prepare("SELECT id FROM uploads WHERE batch_id = ? AND state = 'paused'").all(batchId) as {
        id: string
      }[]
      for (const { id } of ids) await this.#resume(id)
    } else if (action === 'retry') {
      const ids = this.#db
        .prepare("SELECT id FROM uploads WHERE batch_id = ? AND state = 'failed' AND expired_at IS NULL")
        .all(batchId) as {
        id: string
      }[]
      for (const { id } of ids) await this.itemAction(id, 'retry')
    } else {
      const ids = this.#db.prepare("SELECT id FROM uploads WHERE batch_id = ? AND state != 'done'").all(batchId) as {
        id: string
      }[]
      const scope = peerScopeOf(batch.device_id)
      for (const { id } of ids) {
        if (scope && !this.ownsBatch(scope, batchId)) return false
        if (this.#row(id)?.state !== 'done') await this.cancel(id, batchId)
      }
      this.#dropIfEmpty(batchId)
    }
    this.#batchChanged(batchId, true)
    return true
  }

  #setPaused(id: string, notify: boolean) {
    this.#db
      .prepare(
        "UPDATE uploads SET state = 'paused', lease_device = NULL, lease_until = NULL, updated_at = ? WHERE id = ?",
      )
      .run(this.#now(), id)
    if (notify) this.#itemChanged(id)
  }

  async #resume(id: string) {
    const row = this.#row(id)
    if (row?.state !== 'paused') return
    const bytes = await sizeOf(this.#partFile(row))
    this.#db
      .prepare('UPDATE uploads SET state = ?, error = NULL, updated_at = ? WHERE id = ?')
      .run(bytes > 0 ? 'uploading' : 'queued', this.#now(), id)
    if (row.batch_id) {
      this.#db.prepare("UPDATE upload_batches SET state = 'active' WHERE id = ?").run(row.batch_id)
    }
    this.#itemChanged(id)
  }

  async itemAction(id: string, action: ItemAction, changed?: Partial<UploadItemInput> | null) {
    const row = this.#row(id)
    if (!row) return null
    if (action === 'pause' && (row.state === 'queued' || row.state === 'uploading')) this.#setPaused(id, true)
    if (action === 'resume') await this.#resume(id)
    const again = action === 'retry' ? row.state === 'failed' : action === 'restart' && row.state !== 'done'
    if (again && row.state !== 'finishing' && row.expired_at === null && !row.fingerprint.startsWith('bad:')) {
      if (action === 'retry' && (await this.#completePart(row))) return (await this.#finish(id)).session
      await this.#gate.write(async () => rm(this.#partFile(row), { force: true })).catch(() => {})
      this.#db
        .prepare("UPDATE uploads SET state = 'queued', error = NULL, sha256 = NULL, updated_at = ? WHERE id = ?")
        .run(this.#now(), id)
      if (action === 'restart' && changed) this.#resize(row, changed)
      this.#itemChanged(id)
    }
    return this.session(id)
  }

  #resize(row: UploadRow, changed: Partial<UploadItemInput>) {
    const input = {
      ...changed,
      name: row.name,
      folderPath: row.folder_path,
      type: row.mime_type ?? '',
    } as UploadItemInput
    const checked = this.#validate(input, row.project_id)
    if (checked.error !== null) return
    const lastModified = Number.isFinite(input.lastModified) ? Math.trunc(input.lastModified as number) : null
    this.#db
      .prepare('UPDATE uploads SET size = ?, fingerprint = ?, last_modified = ? WHERE id = ?')
      .run(input.size, checked.fingerprint, lastModified, row.id)
  }

  async clearFinished() {
    const batches = this.#db.prepare('SELECT id FROM upload_batches').all() as { id: string }[]
    for (const { id } of batches) {
      const open = this.#db
        .prepare("SELECT COUNT(*) AS n FROM uploads WHERE batch_id = ? AND state != 'done' AND expired_at IS NULL")
        .get(id) as { n: number }
      if (open.n > 0) continue
      this.#db.prepare('DELETE FROM uploads WHERE batch_id = ?').run(id)
      this.#db.prepare('DELETE FROM upload_batches WHERE id = ?').run(id)
      this.#onEvent({ type: 'uploads-changed', batchId: id, batch: null })
    }
  }

  #dropIfEmpty(batchId: string) {
    const left = this.#db.prepare('SELECT COUNT(*) AS n FROM uploads WHERE batch_id = ?').get(batchId) as { n: number }
    if (left.n > 0) return false
    this.#db.prepare('DELETE FROM upload_batches WHERE id = ?').run(batchId)
    return true
  }

  #noteOrigin(id: string, assetId: string) {
    const row = this.#row(id)
    if (!row?.origin) return
    try {
      const origin = JSON.parse(row.origin) as UploadOrigin
      this.#db
        .prepare(
          `INSERT OR IGNORE INTO asset_origins (asset_id, machine, machine_name, origin_id, added_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(assetId, origin.machine, origin.name, origin.assetId, this.#now())
    } catch {}
  }

  originsOf(assetId: string): UploadOrigin[] {
    const rows = this.#db
      .prepare('SELECT machine, machine_name, origin_id FROM asset_origins WHERE asset_id = ? ORDER BY added_at')
      .all(assetId) as { machine: string; machine_name: string; origin_id: string }[]
    return rows.map((row) => ({ machine: row.machine, name: row.machine_name, assetId: row.origin_id }))
  }

  ownsBatch(scope: string, batchId: string) {
    const batch = this.#batchRow(batchId)
    return batch?.device_id.startsWith(scope) === true
  }

  ownsItem(scope: string, id: string) {
    const row = this.#row(id)
    return row?.batch_id ? this.ownsBatch(scope, row.batch_id) : false
  }

  ownsAsset(scope: string, assetId: string) {
    const row = this.#db
      .prepare(
        `SELECT 1 FROM uploads u JOIN upload_batches b ON b.id = u.batch_id
         WHERE u.asset_id = ? AND substr(b.device_id, 1, ?) = ? LIMIT 1`,
      )
      .get(assetId, scope.length, scope)
    return row !== undefined
  }

  #setState(
    id: string,
    state: UploadState,
    extra: { assetId?: string; duplicate?: boolean; error?: string | null } = {},
  ) {
    this.#db
      .prepare(
        'UPDATE uploads SET state = ?, asset_id = COALESCE(?, asset_id), duplicate = COALESCE(?, duplicate), error = ?, updated_at = ? WHERE id = ?',
      )
      .run(
        state,
        extra.assetId ?? null,
        extra.duplicate === undefined ? null : extra.duplicate ? 1 : 0,
        extra.error ?? null,
        this.#now(),
        id,
      )
    if (state === 'done' || state === 'failed') {
      this.#db.prepare('UPDATE uploads SET lease_device = NULL, lease_until = NULL WHERE id = ?').run(id)
    }
    if (state === 'done' && extra.assetId) this.#noteOrigin(id, extra.assetId)
    this.#itemChanged(id)
  }

  appendOffline(id: string, offset: number, data: Buffer, free?: typeof freeBytes) {
    return this.#append(id, offset, Readable.from([data]), LOCAL_DEVICE, free)
  }

  append(
    id: string,
    offset: number,
    body: Readable,
    device = LOCAL_DEVICE,
    sender: string | null = null,
  ): Promise<UploadResult> {
    return this.#append(id, offset, body, senderKey(device, sender))
  }

  async #append(
    id: string,
    offset: number,
    body: Readable,
    holder: string,
    free?: typeof freeBytes,
  ): Promise<UploadResult> {
    body.on('error', ignore)
    const row = this.#row(id)
    if (!row) {
      await drain(body)
      return { ok: false, reason: 'gone', error: UPLOAD_GONE(), session: null }
    }
    if (row.state === 'done') {
      await drain(body)
      return { ok: true, session: await this.#session(row), record: null }
    }
    if (row.state === 'failed') {
      await drain(body)
      return {
        ok: false,
        reason: 'failed',
        error: row.error ?? copyOf(uploadsCopy).uploadFailed,
        session: await this.#session(row),
      }
    }
    if (row.state === 'paused') {
      await drain(body)
      return { ok: false, reason: 'paused', error: copyOf(uploadsCopy).paused, session: await this.#session(row) }
    }
    const now = this.#now()
    if (row.lease_device && row.lease_device !== holder && row.lease_until !== null && row.lease_until > now) {
      await drain(body)
      return { ok: false, reason: 'leased', error: copyOf(uploadsCopy).leased, session: await this.#session(row) }
    }
    this.#db
      .prepare("UPDATE uploads SET lease_device = ?, lease_until = ?, state = 'uploading' WHERE id = ?")
      .run(holder, now + UPLOAD_LEASE_MS, id)
    if (row.state === 'queued' || row.lease_device !== holder) this.#itemChanged(id)
    let mismatch: number | null = null
    let before = 0
    try {
      mismatch = await this.#gate.write(
        async (root, signal) => {
          const part = path.join(root, ...row.part_key.split('/'))
          await mkdir(path.dirname(part), { recursive: true })
          const current = await sizeOf(part)
          before = current
          if (offset !== current) return current
          if (current >= row.size) return null
          const pass = new PassThrough()
          const cutShort = () => {
            body.unpipe(pass)
            pass.end()
          }
          const onClose = () => {
            if (!body.readableEnded) cutShort()
          }
          body.once('error', cutShort)
          body.once('close', onClose)
          body.pipe(pass)
          if (body.destroyed) onClose()
          try {
            await pipeline(
              pass,
              limiter(Math.min(row.size - current, UPLOAD_CHUNK_LIMIT)),
              createWriteStream(part, { flags: 'a' }),
              { signal },
            )
          } finally {
            body.unpipe(pass)
            body.off('error', cutShort)
            body.off('close', onClose)
          }
          return null
        },
        { abortable: true, label: copyOf(storageCopy).upload },
      )
    } catch (error) {
      await drain(body)
      if (isMovingError(error)) {
        return { ok: false, reason: 'moving', error: STORAGE_MOVING(), session: await this.#session(row) }
      }
      return { ok: false, reason: 'failed', error: describeWriteError(error), session: await this.#session(row) }
    }
    await drain(body)
    this.#db
      .prepare('UPDATE uploads SET updated_at = ?, lease_until = ? WHERE id = ?')
      .run(this.#now(), this.#now() + UPLOAD_LEASE_MS, id)
    const fresh = this.#row(id) ?? row
    if (row.batch_id) this.#touchBatch(row.batch_id)
    if (mismatch !== null) {
      return {
        ok: false,
        reason: 'offset',
        error: copyOf(uploadsCopy).offsetMismatch(mismatch),
        session: await this.#session(fresh),
      }
    }
    const session = await this.#session(fresh)
    this.#noteReceived(row.batch_id, session.offset - before)
    this.#itemChanged(id)
    if (fresh.state === 'paused') {
      return { ok: false, reason: 'paused', error: copyOf(uploadsCopy).paused, session }
    }
    if (session.offset < row.size) return { ok: true, session, record: null }
    return this.#finish(id, free)
  }

  #finish(id: string, free?: typeof freeBytes) {
    let running = this.#finishing.get(id)
    if (!running) {
      running = this.#runFinish(id, free).finally(() => this.#finishing.delete(id))
      this.#finishing.set(id, running)
    }
    return running
  }

  async #runFinish(id: string, free?: typeof freeBytes): Promise<UploadResult> {
    const row = this.#row(id)
    if (!row) return { ok: false, reason: 'gone', error: UPLOAD_GONE(), session: null }
    this.#setState(id, 'finishing')
    try {
      const result = await this.#gate.write(
        async (root, signal) => {
          const part = path.join(root, ...row.part_key.split('/'))
          const hash = await sha256File(part, signal)
          if (row.sha256 && row.sha256 !== hash) throw new HashMismatch()
          if (!row.sha256) this.#db.prepare('UPDATE uploads SET sha256=? WHERE id=?').run(hash, id)
          return this.#ingest.commit(root, {
            free,
            offline:
              row.batch_id === null && row.fingerprint.startsWith('offline:') && row.origin
                ? JSON.parse(row.origin).origin
                : undefined,
            tempKey: row.part_key,
            hash,
            name: row.name,
            projectId: row.project_id,
            availableOnly: this.#availableOnly(row),
            sourcePath: null,
            relativePath: null,
            folderPath: row.folder_path,
          })
        },
        { abortable: true, label: copyOf(storageCopy).upload },
      )
      this.#setState(id, 'done', { assetId: result.record.id, duplicate: result.duplicate })
      return { ok: true, session: (await this.session(id)) as UploadSession, record: result.record }
    } catch (error) {
      if (isMovingError(error)) {
        this.#setState(id, 'uploading')
        return { ok: false, reason: 'moving', error: STORAGE_MOVING(), session: await this.session(id) }
      }
      const message = error instanceof HashMismatch ? copyOf(uploadsCopy).hashMismatch : describeWriteError(error)
      if (error instanceof PlacementError && row.batch_id === null && row.fingerprint.startsWith('offline:'))
        this.#setPaused(id, false)
      else this.#setState(id, 'failed', { error: message })
      return { ok: false, reason: 'failed', error: message, session: await this.session(id) }
    }
  }

  async precheck(id: string, sha256: unknown) {
    const row = this.#row(id)
    if (!row || typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) return null
    if (row.state === 'done' || row.state === 'finishing') return this.#session(row)
    this.#db.prepare('UPDATE uploads SET sha256 = ?, updated_at = ? WHERE id = ?').run(sha256, this.#now(), id)
    const existing = await this.#ingest.adopt(
      this.#gate.root,
      {
        name: row.name,
        hash: sha256,
        projectId: row.project_id,
        availableOnly: this.#availableOnly(row),
        folderPath: row.folder_path,
      },
      row.size,
      this.#gate.readSignal(),
      {
        current: () => {
          const current = this.#row(id)
          return current?.sha256 === sha256 && current.state === row.state && current.project_id === row.project_id
        },
      },
    )
    if (existing) {
      await this.#gate.write(async () => rm(this.#partFile(row), { force: true })).catch(() => {})
      this.#setState(id, 'done', { assetId: existing.id, duplicate: true })
    }
    return this.session(id)
  }

  async cancel(id: string, batchId: string | null) {
    const row = this.#db.prepare('DELETE FROM uploads WHERE id = ? AND batch_id IS ? RETURNING *').get(id, batchId) as
      | UploadRow
      | undefined
    if (!row) return false
    if (row.state !== 'done' && row.state !== 'finishing') {
      await this.#gate.write(async () => rm(this.#partFile(row), { force: true })).catch(() => {})
    }
    if (batchId) {
      if (!this.#dropIfEmpty(batchId)) this.#touchBatch(batchId)
      this.#batchChanged(batchId, true)
    }
    return true
  }

  async ofProject(projectId: string) {
    const rows = this.#db
      .prepare("SELECT * FROM uploads WHERE project_id = ? AND state != 'done'")
      .all(projectId) as unknown as UploadRow[]
    return Promise.all(rows.map((row) => this.#session(row)))
  }

  forgetProject(projectId: string) {
    this.#db.prepare("DELETE FROM uploads WHERE project_id = ? AND state = 'done'").run(projectId)
    this.#dropEmptyBatches()
  }

  #dropEmptyBatches() {
    this.#db
      .prepare(
        'DELETE FROM upload_batches WHERE id NOT IN (SELECT DISTINCT batch_id FROM uploads WHERE batch_id IS NOT NULL)',
      )
      .run()
  }

  async sweep(maxAgeMs = UPLOAD_MAX_AGE_MS) {
    const now = this.#now()
    const rows = this.#db
      .prepare("SELECT * FROM uploads WHERE updated_at < ? AND state != 'finishing'")
      .all(now - maxAgeMs) as unknown as UploadRow[]
    for (const row of rows) {
      if (row.state === 'done' || row.expired_at !== null || !row.batch_id) await this.cancel(row.id, row.batch_id)
      else await this.#expire(row, now)
    }
    this.#dropEmptyBatches()
    return rows.length
  }

  async #expire(row: UploadRow, now: number) {
    const expired = this.#db
      .prepare(
        `UPDATE uploads SET state = 'failed', error = NULL, sha256 = NULL, expired_at = ?, lease_device = NULL,
         lease_until = NULL, updated_at = ? WHERE id = ? AND batch_id = ? AND updated_at = ? AND state = ?`,
      )
      .run(now, now, row.id, row.batch_id, row.updated_at, row.state)
    if (!expired.changes) return
    await this.#gate.write(async () => rm(this.#partFile(row), { force: true })).catch(() => {})
    if (row.batch_id) this.#touchBatch(row.batch_id)
    this.#itemChanged(row.id)
    if (row.batch_id) this.#batchChanged(row.batch_id, true)
  }
}

class HashMismatch extends Error {}
