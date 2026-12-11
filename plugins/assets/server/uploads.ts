import { createWriteStream } from 'node:fs'
import { mkdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { PassThrough, type Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { copyOf, ProjectId } from '@dfs/contracts'
import type { CreateUploadBody, UploadSession, UploadState } from '../shared/api.ts'
import { UPLOAD_CHUNK_LIMIT, UPLOAD_SAMPLE_BYTES, UPLOAD_SIZE_LIMIT } from '../shared/api.ts'
import { storageCopy } from './copy/storage.ts'
import { uploadsCopy } from './copy/uploads.ts'
import type { Database } from './db.ts'
import { randomId, sha256File, sha256Text } from './hash.ts'
import type { Ingest } from './ingest.ts'
import type { AssetRecord } from './library.ts'
import { cleanName } from './library.ts'
import { isMovingError, STORAGE_MOVING, type StorageGate } from './storage.ts'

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
}

export type UploadResult =
  | { ok: true; session: UploadSession; record: AssetRecord | null }
  | { ok: false; reason: 'offset' | 'moving' | 'gone' | 'failed'; error: string; session: UploadSession | null }

export type CreateResult = { ok: true; session: UploadSession } | { ok: false; error: string }

class TooManyBytes extends Error {}

export function describeWriteError(error: unknown) {
  const code = (error as NodeJS.ErrnoException).code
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

function uploadFingerprint(body: CreateUploadBody, name: string, projectId: string | null, folderPath: string | null) {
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
}

export class Uploads {
  readonly #db: Database
  readonly #gate: StorageGate
  readonly #ingest: Ingest
  readonly #now: () => number
  readonly #finishing = new Map<string, Promise<UploadResult>>()

  constructor(options: UploadsOptions) {
    this.#db = options.db
    this.#gate = options.gate
    this.#ingest = options.ingest
    this.#now = options.now ?? Date.now
    this.#db.prepare("UPDATE uploads SET state = 'uploading' WHERE state = 'finishing'").run()
  }

  #row(id: string) {
    return this.#db.prepare('SELECT * FROM uploads WHERE id = ?').get(id) as UploadRow | undefined
  }

  #partFile(row: UploadRow) {
    return this.#gate.path(row.part_key)
  }

  async #session(row: UploadRow): Promise<UploadSession> {
    const offset = row.state === 'done' ? row.size : Math.min(row.size, await sizeOf(this.#partFile(row)))
    return {
      id: row.id,
      name: row.name,
      size: row.size,
      offset,
      state: row.state as UploadState,
      projectId: row.project_id,
      folderPath: row.folder_path,
      assetId: row.asset_id,
      duplicate: row.duplicate === 1,
      error: row.error,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  async session(id: string) {
    const row = this.#row(id)
    return row ? this.#session(row) : null
  }

  async pending() {
    const rows = this.#db
      .prepare("SELECT * FROM uploads WHERE state IN ('uploading', 'finishing') ORDER BY updated_at DESC")
      .all() as unknown as UploadRow[]
    return Promise.all(rows.map((row) => this.#session(row)))
  }

  async create(body: CreateUploadBody): Promise<CreateResult> {
    const name = cleanName(body.name ?? '')
    if (!name) return { ok: false, error: copyOf(uploadsCopy).emptyName }
    if (!Number.isInteger(body.size) || body.size <= 0) return { ok: false, error: copyOf(uploadsCopy).emptyFile }
    if (body.size > UPLOAD_SIZE_LIMIT) return { ok: false, error: copyOf(uploadsCopy).tooLarge }
    const projectId = body.projectId && ProjectId.safeParse(body.projectId).success ? body.projectId : null
    const folderPath = cleanFolderPath(body.folderPath, name)
    if (body.folderPath && !folderPath) return { ok: false, error: copyOf(uploadsCopy).badFolder }
    const fingerprint = uploadFingerprint(body, name, projectId, folderPath)
    const existing = this.#db
      .prepare(
        "SELECT * FROM uploads WHERE fingerprint = ? AND state IN ('uploading', 'finishing') ORDER BY updated_at DESC LIMIT 1",
      )
      .get(fingerprint) as UploadRow | undefined
    if (existing) return { ok: true, session: await this.#session(existing) }
    const id = randomId('upl')
    const now = this.#now()
    this.#db
      .prepare(
        `INSERT INTO uploads (id, fingerprint, name, size, mime_type, project_id, folder_path, part_key, state, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'uploading', ?, ?)`,
      )
      .run(
        id,
        fingerprint,
        name,
        body.size,
        body.type?.slice(0, 200) ?? null,
        projectId,
        folderPath,
        `uploads/${id}.part`,
        now,
        now,
      )
    return { ok: true, session: (await this.session(id)) as UploadSession }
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
  }

  async append(id: string, offset: number, body: Readable): Promise<UploadResult> {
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
    let mismatch: number | null = null
    try {
      mismatch = await this.#gate.write(
        async (root, signal) => {
          const part = path.join(root, ...row.part_key.split('/'))
          await mkdir(path.dirname(part), { recursive: true })
          const current = await sizeOf(part)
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
    this.#db.prepare('UPDATE uploads SET updated_at = ? WHERE id = ?').run(this.#now(), id)
    if (mismatch !== null) {
      return {
        ok: false,
        reason: 'offset',
        error: copyOf(uploadsCopy).offsetMismatch(mismatch),
        session: await this.#session(row),
      }
    }
    const session = await this.#session(row)
    if (session.offset < row.size) return { ok: true, session, record: null }
    return this.#finish(id)
  }

  #finish(id: string) {
    let running = this.#finishing.get(id)
    if (!running) {
      running = this.#runFinish(id).finally(() => this.#finishing.delete(id))
      this.#finishing.set(id, running)
    }
    return running
  }

  async #runFinish(id: string): Promise<UploadResult> {
    const row = this.#row(id)
    if (!row) return { ok: false, reason: 'gone', error: UPLOAD_GONE(), session: null }
    this.#setState(id, 'finishing')
    try {
      const result = await this.#gate.write(
        async (root, signal) => {
          const part = path.join(root, ...row.part_key.split('/'))
          const hash = await sha256File(part, signal)
          return this.#ingest.commit(root, {
            tempKey: row.part_key,
            hash,
            name: row.name,
            size: row.size,
            projectId: row.project_id,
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
      const message = describeWriteError(error)
      this.#setState(id, 'failed', { error: message })
      return { ok: false, reason: 'failed', error: message, session: await this.session(id) }
    }
  }

  async cancel(id: string) {
    const row = this.#row(id)
    if (!row) return
    if (row.state === 'uploading' || row.state === 'failed') {
      await this.#gate.write(async () => rm(this.#partFile(row), { force: true })).catch(() => {})
    }
    this.#db.prepare('DELETE FROM uploads WHERE id = ?').run(id)
  }

  async ofProject(projectId: string) {
    const rows = this.#db
      .prepare("SELECT * FROM uploads WHERE project_id = ? AND state != 'done'")
      .all(projectId) as unknown as UploadRow[]
    return Promise.all(rows.map((row) => this.#session(row)))
  }

  forgetProject(projectId: string) {
    this.#db.prepare("DELETE FROM uploads WHERE project_id = ? AND state = 'done'").run(projectId)
  }

  async sweep(maxAgeMs = UPLOAD_MAX_AGE_MS) {
    const cutoff = this.#now() - maxAgeMs
    const rows = this.#db
      .prepare("SELECT * FROM uploads WHERE updated_at < ? AND state != 'finishing'")
      .all(cutoff) as unknown as UploadRow[]
    for (const row of rows) await this.cancel(row.id)
    return rows.length
  }
}
