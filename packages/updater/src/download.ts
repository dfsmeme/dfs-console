import { createHash } from 'node:crypto'
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { type ReleasePackage, rateLimitOf } from './check-record.ts'
import { updaterCopy } from './copy/updater.ts'
import { MAX_MANIFEST_BYTES } from './envelope.ts'
import { CheckFailure, DownloadError, reasonOf, VerifyError } from './errors.ts'

const REQUEST_TIMEOUT_MS = 30_000

const DOWNLOAD_IDLE_MS = 60_000

const SPACE_MARGIN = 64 * 1024 * 1024

export const REQUEST_HEADERS: Record<string, string> = {
  Accept: 'application/json, application/octet-stream',
  'User-Agent': 'dfs-console-updater',
}

export type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>

export function megabytes(bytes: number) {
  return `${Math.ceil(bytes / 1024 / 1024)} MB`
}

async function readCapped(res: Response, limit: number) {
  const declared = Number(res.headers.get('content-length'))
  if (declared > limit) return null
  if (!res.body) return Buffer.alloc(0)
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength
    if (size > limit) return null
    chunks.push(Buffer.from(chunk))
  }
  return Buffer.concat(chunks)
}

export async function fetchSigned(options: { fetch: Fetch; feed: string; now?: () => number }) {
  const now = options.now ?? Date.now
  const feed = options.feed
  const host = hostOf(feed)
  let res: Response
  try {
    res = await options.fetch(feed, { headers: REQUEST_HEADERS, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  } catch (error) {
    throw new CheckFailure('unreachable', { host, reason: reasonOf(error) })
  }
  if (!res.ok) {
    let body = ''
    if (res.status === 403 || res.status === 429) body = await res.text().catch(() => '')
    const limit = rateLimitOf(res.status, res.headers, body, now())
    if (limit.limited) throw new CheckFailure('rate-limited', { host, status: res.status, waitUntil: limit.until })
    if (res.status === 403) throw new CheckFailure('denied', { host, status: 403 })
    if (res.status === 404) throw new CheckFailure('not-found', { host, status: 404 })
    throw new CheckFailure('bad-status', { host, status: res.status })
  }
  let bytes: Buffer | null
  try {
    bytes = await readCapped(res, MAX_MANIFEST_BYTES)
  } catch (error) {
    throw new CheckFailure('unreachable', { host, reason: reasonOf(error) })
  }
  if (!bytes) throw new CheckFailure('bad-content', { host, reason: copyOf(updaterCopy).tooLarge })
  return bytes.toString('utf8')
}

export function hostOf(url: string) {
  const parsed = new URL(url)
  return parsed.protocol === 'file:' ? parsed.pathname : parsed.host
}

export function freeBytesOf(dir: string) {
  const stats = statfsSync(dir)
  return stats.bavail * stats.bsize
}

export interface PartRecord {
  version: string
  name: string
  size: number
  sha256: string
  etag: string | null
  lastModified: string | null
}

export const PART_SUFFIX = '.part'
export const PART_RECORD_SUFFIX = '.part.json'

export function readPartRecord(file: string): PartRecord | null {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as Partial<PartRecord>
    if (typeof value.version !== 'string' || typeof value.name !== 'string' || typeof value.sha256 !== 'string')
      return null
    if (typeof value.size !== 'number') return null
    return {
      version: value.version,
      name: value.name,
      size: value.size,
      sha256: value.sha256,
      etag: typeof value.etag === 'string' ? value.etag : null,
      lastModified: typeof value.lastModified === 'string' ? value.lastModified : null,
    }
  } catch {
    return null
  }
}

export function partMatches(
  record: PartRecord | null,
  version: string,
  asset: Pick<ReleasePackage, 'name' | 'size' | 'sha256'>,
) {
  return (
    record !== null &&
    record.version === version &&
    record.name === asset.name &&
    record.size === asset.size &&
    record.sha256 === asset.sha256
  )
}

export function contentRangeOf(header: string | null) {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec((header ?? '').trim())
  if (!match) return null
  return { start: Number(match[1]), end: Number(match[2]), total: Number(match[3]) }
}

export function resumeHeaders(offset: number, record: PartRecord | null): Record<string, string> {
  if (offset <= 0) return { ...REQUEST_HEADERS }
  const validator = record?.etag ?? record?.lastModified ?? null
  return { ...REQUEST_HEADERS, Range: `bytes=${offset}-`, ...(validator ? { 'If-Range': validator } : {}) }
}

export function resumeAccepted(
  res: { status: number; headers: { get(name: string): string | null } },
  offset: number,
  size: number,
) {
  if (res.status !== 206) return false
  const range = contentRangeOf(res.headers.get('content-range'))
  return range !== null && range.start === offset && range.total === size && range.end === size - 1
}

export async function sha256Of(file: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

function sizeOf(file: string) {
  try {
    return statSync(file).size
  } catch {
    return null
  }
}

function writePartRecord(file: string, record: PartRecord) {
  writeFileSync(file, `${JSON.stringify(record)}\n`, { mode: 0o600 })
}

export async function verifyFile(file: string, asset: Pick<ReleasePackage, 'name' | 'size' | 'sha256'>) {
  const size = sizeOf(file)
  if (size !== asset.size) throw new VerifyError(copyOf(updaterCopy).sizeMismatch(asset.name, size ?? 0, asset.size))
  const actual = await sha256Of(file)
  if (actual !== asset.sha256)
    throw new VerifyError(
      copyOf(updaterCopy).checksumMismatch(asset.name, actual.slice(0, 12), asset.sha256.slice(0, 12)),
    )
}

export async function downloadVerified(options: {
  fetch: Fetch
  asset: Pick<ReleasePackage, 'name' | 'url' | 'size' | 'sha256'>
  version: string
  dir: string
  freeBytes?: (dir: string) => number
  onProgress?: (received: number, total: number) => void
  onResume?: (offset: number, total: number) => void
}) {
  const { asset, dir } = options
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const target = join(dir, asset.name)
  const partial = `${target}${PART_SUFFIX}`
  const partRecord = `${target}${PART_RECORD_SUFFIX}`
  if (existsSync(target)) {
    if ((await sha256Of(target)) === asset.sha256) return target
    rmSync(target, { force: true })
  }
  const keep = new Set([asset.name, `${asset.name}${PART_SUFFIX}`, `${asset.name}${PART_RECORD_SUFFIX}`])
  for (const name of readdirSync(dir)) if (!keep.has(name)) rmSync(join(dir, name), { force: true, recursive: true })
  let record = readPartRecord(partRecord)
  let offset = sizeOf(partial) ?? 0
  if (!partMatches(record, options.version, asset) || offset > asset.size) {
    rmSync(partial, { force: true })
    rmSync(partRecord, { force: true })
    record = null
    offset = 0
  }
  const discard = () => {
    rmSync(partial, { force: true })
    rmSync(partRecord, { force: true })
  }
  if (offset < asset.size) {
    const free = (options.freeBytes ?? freeBytesOf)(dir)
    if (free < asset.size - offset + SPACE_MARGIN)
      throw new DownloadError(copyOf(updaterCopy).noSpace(megabytes(asset.size - offset), dir, megabytes(free)), false)
    if (offset > 0) options.onResume?.(offset, asset.size)
    offset = await fetchInto({ ...options, partial, partRecord, record, offset, discard })
    if (offset === RESTART)
      offset = await fetchInto({ ...options, partial, partRecord, record: null, offset: 0, discard })
  }
  if (offset !== asset.size) {
    discard()
    throw new VerifyError(copyOf(updaterCopy).sizeMismatch(asset.name, offset, asset.size))
  }
  try {
    await verifyFile(partial, asset)
  } catch (error) {
    discard()
    throw error
  }
  renameSync(partial, target)
  rmSync(partRecord, { force: true })
  return target
}

const RESTART = -1

async function fetchInto(options: {
  fetch: Fetch
  asset: Pick<ReleasePackage, 'name' | 'url' | 'size' | 'sha256'>
  version: string
  dir: string
  partial: string
  partRecord: string
  record: PartRecord | null
  offset: number
  discard: () => void
  onProgress?: (received: number, total: number) => void
}) {
  const { asset, partial } = options
  const host = hostOf(asset.url)
  const controller = new AbortController()
  let idle = setTimeout(() => controller.abort(), DOWNLOAD_IDLE_MS)
  let offset = options.offset
  let received = offset
  try {
    let res: Response
    try {
      res = await options.fetch(asset.url, {
        headers: resumeHeaders(offset, options.record),
        signal: controller.signal,
      })
    } catch (error) {
      throw new DownloadError(copyOf(updaterCopy).downloadUnreachable(host, reasonOf(error)), true)
    }
    if (offset > 0 && !resumeAccepted(res, offset, asset.size)) {
      if (res.status !== 200) {
        await res.body?.cancel().catch(() => {})
        options.discard()
        return RESTART
      }
      options.discard()
      offset = 0
      received = 0
    }
    if (!res.ok || !res.body)
      throw new DownloadError(copyOf(updaterCopy).downloadStatus(host, res.status), res.status >= 500)
    if (offset === 0) {
      writePartRecord(options.partRecord, {
        version: options.version,
        name: asset.name,
        size: asset.size,
        sha256: asset.sha256,
        etag: res.headers.get('etag'),
        lastModified: res.headers.get('last-modified'),
      })
    }
    const out = createWriteStream(partial, { mode: 0o600, flags: offset > 0 ? 'a' : 'w' })
    const written = new Promise<void>((resolveWrite, rejectWrite) => {
      out.on('finish', resolveWrite)
      out.on('error', rejectWrite)
    })
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        clearTimeout(idle)
        idle = setTimeout(() => controller.abort(), DOWNLOAD_IDLE_MS)
        received += chunk.byteLength
        if (received > asset.size) throw new VerifyError(copyOf(updaterCopy).tooBig(asset.name, asset.size))
        if (!out.write(chunk)) await new Promise<void>((resolveDrain) => out.once('drain', () => resolveDrain()))
        options.onProgress?.(received, asset.size)
      }
      out.end()
      await written
    } catch (error) {
      written.catch(() => {})
      await new Promise<void>((resolveClose) => {
        if (out.closed) resolveClose()
        else out.once('close', () => resolveClose())
        if (!out.destroyed) out.end()
      })
      if (error instanceof VerifyError) {
        options.discard()
        throw error
      }
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOSPC')
        throw new DownloadError(copyOf(updaterCopy).diskFull(options.dir, megabytes(received)), false)
      throw new DownloadError(copyOf(updaterCopy).downloadBroke(megabytes(received), reasonOf(error)), true)
    }
  } finally {
    clearTimeout(idle)
  }
  return received
}

export function clearDownloads(dir: string, keep: string | null = null) {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return
  }
  for (const name of names) if (name !== keep) rmSync(join(dir, name), { force: true, recursive: true })
}
