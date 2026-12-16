import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { UpdateAttention, UpdateFailure, UpdateFailureKind } from '@dfs/contracts/desktop'
import type { SeenManifest } from './envelope.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

export const UPDATE_CHECK_FILE = 'update-check.json'

export interface ReleasePackage {
  platform: string
  arch: string
  kind: string
  name: string
  url: string
  size: number
  sha256: string
}

export const FIRST_CHECK_DELAY_MS = 10_000
export const CHECK_INTERVAL_MS = 24 * HOUR
export const SUCCESS_JITTER_MS = 60 * MINUTE
export const OVERDUE_JITTER_MS = 5 * MINUTE
export const REUSE_MS = 5 * MINUTE
export const RATE_LIMIT_DEFAULT_MS = HOUR
export const MAX_WAIT_MS = 24 * HOUR
export const BACKOFF_MS = [15 * MINUTE, HOUR, 4 * HOUR, 12 * HOUR, 24 * HOUR]
export const BACKOFF_JITTER = 0.1
export const LONGEST_SCHEDULE_MS = CHECK_INTERVAL_MS * (1 + BACKOFF_JITTER)
export const FAILING_AFTER_MS = 72 * HOUR
export const FAILING_MIN_FAILURES = 3

export interface StoredRelease {
  version: string
  notes: string
  url: string
  publishedAt: string | null
  migration: string | null
  irreversible?: boolean
  manual?: boolean
  permission?: string | null
  package: ReleasePackage | null
}

export interface CheckRecord {
  firstCheckAt: number | null
  lastSuccessAt: number | null
  lastAttemptAt: number | null
  nextCheckAt: number | null
  blockedUntil: number | null
  failures: number
  failure: UpdateFailure | null
  seen: SeenManifest | null
  release: StoredRelease | null
}

export const EMPTY_RECORD: CheckRecord = {
  firstCheckAt: null,
  lastSuccessAt: null,
  lastAttemptAt: null,
  nextCheckAt: null,
  blockedUntil: null,
  failures: 0,
  failure: null,
  seen: null,
  release: null,
}

const FAILURE_KINDS = new Set<UpdateFailureKind>([
  'denied',
  'rate-limited',
  'not-found',
  'unreachable',
  'bad-status',
  'bad-content',
  'bad-signature',
  'expired',
  'rollback',
])

function time(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

function str(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function failureOf(value: unknown): UpdateFailure | null {
  const item = value as Record<string, unknown> | null
  if (!item || typeof item !== 'object' || !FAILURE_KINDS.has(item.kind as UpdateFailureKind)) return null
  const at = time(item.at)
  if (!at) return null
  return {
    kind: item.kind as UpdateFailureKind,
    at,
    status: typeof item.status === 'number' ? item.status : null,
    host: str(item.host),
    reason: typeof item.reason === 'string' ? item.reason : null,
  }
}

function packageOf(value: unknown): ReleasePackage | null {
  const item = value as Record<string, unknown> | null
  if (!item || typeof item !== 'object') return null
  const { platform, arch, kind, name, url, size, sha256 } = item
  if (![platform, arch, kind, name, url, sha256].every((field) => typeof field === 'string' && field)) return null
  if (typeof size !== 'number' || !(size > 0) || !/^[0-9a-f]{64}$/.test(sha256 as string)) return null
  return { platform, arch, kind, name, url, size, sha256 } as ReleasePackage
}

function releaseOf(value: unknown): StoredRelease | null {
  const item = value as Record<string, unknown> | null
  if (!item || typeof item !== 'object' || !str(item.version) || !('package' in item)) return null
  return {
    version: str(item.version),
    notes: str(item.notes),
    url: str(item.url),
    publishedAt: typeof item.publishedAt === 'string' ? item.publishedAt : null,
    migration: typeof item.migration === 'string' && item.migration ? item.migration : null,
    irreversible: item.irreversible === true,
    manual: item.manual === true,
    permission: typeof item.permission === 'string' && item.permission ? item.permission : null,
    package: packageOf(item.package),
  }
}

function seenOf(value: unknown): SeenManifest | null {
  const item = value as Record<string, unknown> | null
  if (!item || typeof item !== 'object') return null
  const { sequence, digest } = item
  if (!Number.isSafeInteger(sequence) || (sequence as number) < 1 || typeof digest !== 'string') return null
  return { sequence: sequence as number, digest }
}

export function clampRecord(record: CheckRecord, now: number): CheckRecord {
  const cap = (value: number | null, limit: number, to: number) =>
    value !== null && value > now + limit ? now + to : value
  return {
    ...record,
    nextCheckAt: cap(record.nextCheckAt, LONGEST_SCHEDULE_MS, CHECK_INTERVAL_MS),
    blockedUntil: cap(record.blockedUntil, MAX_WAIT_MS, MAX_WAIT_MS),
  }
}

export function parseRecord(text: string, now: number): CheckRecord {
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(text) as Record<string, unknown>
  } catch {
    return { ...EMPTY_RECORD }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...EMPTY_RECORD }
  const failures = typeof raw.failures === 'number' && raw.failures >= 0 ? Math.floor(raw.failures) : 0
  return clampRecord(
    {
      firstCheckAt: time(raw.firstCheckAt),
      lastSuccessAt: time(raw.lastSuccessAt),
      lastAttemptAt: time(raw.lastAttemptAt),
      nextCheckAt: time(raw.nextCheckAt),
      blockedUntil: time(raw.blockedUntil),
      failures,
      failure: failureOf(raw.failure),
      seen: seenOf(raw.seen),
      release: releaseOf(raw.release),
    },
    now,
  )
}

export function readRecord(file: string, now: number): CheckRecord {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return { ...EMPTY_RECORD }
  }
  return parseRecord(text, now)
}

export function writeRecord(file: string, record: CheckRecord) {
  try {
    mkdirSync(dirname(file), { recursive: true })
    const staging = `${file}.tmp`
    writeFileSync(staging, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 })
    renameSync(staging, file)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

export function startupCheckAt(record: CheckRecord, now: number, random: () => number) {
  if (record.nextCheckAt === null) return now + FIRST_CHECK_DELAY_MS
  if (record.nextCheckAt <= now) return now + FIRST_CHECK_DELAY_MS + Math.floor(random() * OVERDUE_JITTER_MS)
  return record.nextCheckAt
}

export function afterSuccessAt(now: number, random: () => number) {
  return now + CHECK_INTERVAL_MS + Math.floor(random() * SUCCESS_JITTER_MS)
}

export function backoffMs(failures: number, random: () => number) {
  const base = BACKOFF_MS[Math.min(Math.max(failures, 1), BACKOFF_MS.length) - 1] ?? CHECK_INTERVAL_MS
  return base + Math.floor(random() * base * BACKOFF_JITTER)
}

export function rateLimitUntil(waitUntil: number | null, now: number) {
  const until = waitUntil !== null && waitUntil > now ? waitUntil : now + RATE_LIMIT_DEFAULT_MS
  return Math.min(until, now + MAX_WAIT_MS)
}

export function attentionOf(record: CheckRecord, now: number): UpdateAttention | null {
  const since = record.lastSuccessAt ?? record.firstCheckAt
  if (since !== null && record.failures >= FAILING_MIN_FAILURES && now - since >= FAILING_AFTER_MS) return 'failing'
  return record.release?.migration ? 'migration' : null
}

export function reusable(record: CheckRecord, now: number) {
  if (record.lastAttemptAt === null) return false
  const age = now - record.lastAttemptAt
  return age >= 0 && age < REUSE_MS
}

export function blocked(record: CheckRecord, now: number) {
  return record.blockedUntil !== null && now < record.blockedUntil
}

function headerTime(value: string | null) {
  if (!value) return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function rateLimitOf(
  status: number,
  headers: { get(name: string): string | null },
  body: string,
  now: number,
): { limited: boolean; until: number | null } {
  const retryAfter = headers.get('retry-after')
  const remaining = headers.get('x-ratelimit-remaining')
  const limited =
    status === 429 || (status === 403 && (remaining === '0' || retryAfter !== null || /rate limit/i.test(body)))
  if (!limited) return { limited: false, until: null }
  const serverNow = headerTime(headers.get('date')) ?? now
  let until: number | null = null
  if (retryAfter !== null) {
    const seconds = Number(retryAfter.trim())
    if (retryAfter.trim() !== '' && Number.isFinite(seconds)) until = now + Math.max(0, seconds) * 1000
    else {
      const at = headerTime(retryAfter)
      if (at !== null) until = now + (at - serverNow)
    }
  } else if (remaining === '0') {
    const reset = Number(headers.get('x-ratelimit-reset'))
    if (Number.isFinite(reset) && reset > 0) until = now + (reset * 1000 - serverNow)
  }
  return { limited: true, until: until !== null && until > now ? until : null }
}
