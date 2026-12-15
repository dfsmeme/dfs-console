import type { AgentFailure, FailureAction, FailureKind } from '../../shared/api.ts'

export class ProcessExitedError extends Error {}

export const RETRY_DELAYS_MS = [5_000, 15_000, 30_000, 60_000, 120_000] as const

export interface FailureHints {
  kind?: FailureKind | null
  service?: string | null
  status?: number | null
  reason?: string | null
  action?: FailureAction | null
  detail?: string | null
}

const HAN = /\p{Script=Han}/u

const STATUS_PATTERNS = [
  /"(?:status|statusCode|status_code|httpStatusCode)"\s*:\s*([45]\d\d)\b/,
  /\bstatus(?: code)?:? ?([45]\d\d)\b/i,
  /\bHTTP(?:\/[\d.]+)? ([45]\d\d)\b/i,
  /\bAPI Error:? ([45]\d\d)\b/i,
  /\(([45]\d\d)\)/,
  /^([45]\d\d)\b/,
]

const USAGE_CODES = new Set([
  'insufficient_quota',
  'usage_limit_exceeded',
  'usagelimitexceeded',
  'subscription_sharing_usage_limit_exceeded',
  'billing_error',
  'billing_hard_limit_reached',
  'resource_exhausted_quota',
])
const CONTEXT_CODES = new Set(['context_length_exceeded', 'contextwindowexceeded', 'string_above_max_length'])
const AUTH_CODES = new Set([
  'invalid_api_key',
  'authentication_error',
  'authentication_failed',
  'permission_error',
  'unauthorized',
  'unauthenticated',
  'permission_denied',
])
const RATE_CODES = new Set(['rate_limit_exceeded', 'rate_limit_error', 'rate_limit', 'too_many_requests'])
const SERVER_CODES = new Set([
  'overloaded_error',
  'server_error',
  'api_error',
  'internal_error',
  'internal_server_error',
  'service_unavailable',
  'unavailable',
])
const BAD_REQUEST_CODES = new Set(['invalid_request_error', 'invalid_request', 'invalid_argument'])

const USAGE_TEXT = /\b(?:quota|usage limit|credit balance|billing)\b/i
const CONTEXT_TEXT =
  /context[_ ]length|context window|maximum context|prompt is too long|input is too long|too many (?:input )?tokens|exceeds? the (?:model's )?(?:maximum )?context/i
const AUTH_TEXT = /\b(?:unauthori[sz]ed|invalid api key|invalid x-api-key|authentication failed|not logged in)\b/i
const RATE_TEXT = /rate[_ ]limit|too many requests/i
const SERVER_TEXT = /overloaded|internal server error|service unavailable|bad gateway|gateway time-?out|server error/i
const NETWORK_TEXT =
  /\b(?:econnreset|etimedout|enotfound|econnrefused|eai_again|epipe|socket hang up|fetch failed|network|stream (?:disconnected|closed|ended)|connection (?:reset|closed|refused|error|lost)|timed out|timeout)\b/i
const BAD_REQUEST_TEXT = /\bbad request\b/i

export function statusIn(raw: string): number | null {
  for (const pattern of STATUS_PATTERNS) {
    const match = pattern.exec(raw)
    if (match) return Number(match[1])
  }
  return null
}

export function codesIn(raw: string): string[] {
  const codes: string[] = []
  for (const match of raw.matchAll(/"(?:code|type|reason|status)"\s*:\s*"([A-Za-z_]{3,60})"/g)) {
    codes.push(match[1].toLowerCase())
  }
  return codes
}

export function jsonIn(raw: string): unknown {
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return undefined
  try {
    return JSON.parse(raw.slice(start, end + 1))
  } catch {
    return undefined
  }
}

function fieldsOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

export function bareBadRequest(raw: string) {
  const json = jsonIn(raw)
  if (json === undefined) {
    const rest = raw
      .replace(/unexpected status|status(?: code)?:?|http(?:\/[\d.]+)?|api error:?|400|bad request|[.:()\s-]/gi, '')
      .trim()
    return rest === ''
  }
  const outer = fieldsOf(json)
  const error = typeof outer.error === 'string' ? { message: outer.error } : fieldsOf(outer.error ?? outer)
  const message = typeof error.message === 'string' ? error.message.trim() : ''
  if (message && !/^bad request\.?$/i.test(message)) return false
  return [error.type, error.code, error.param].every((value) => value === null || value === undefined || value === '')
}

export function kindOf(raw: string, status: number | null, codes: readonly string[] = codesIn(raw)): FailureKind {
  const has = (set: ReadonlySet<string>) => codes.some((code) => set.has(code))
  if (has(USAGE_CODES) || USAGE_TEXT.test(raw)) return 'usage'
  if (has(CONTEXT_CODES) || status === 413 || CONTEXT_TEXT.test(raw)) return 'contextWindow'
  if (status === 401 || status === 403 || has(AUTH_CODES) || AUTH_TEXT.test(raw)) return 'auth'
  if (status === 429 || has(RATE_CODES) || RATE_TEXT.test(raw)) return 'rateLimit'
  if ((status !== null && status >= 500) || has(SERVER_CODES) || SERVER_TEXT.test(raw)) return 'server'
  if (status === 408 || NETWORK_TEXT.test(raw)) return 'network'
  if (status !== null && status >= 400) return 'badRequest'
  if (has(BAD_REQUEST_CODES) || BAD_REQUEST_TEXT.test(raw)) return 'badRequest'
  return 'unknown'
}

export function retryableKind(kind: FailureKind, raw: string, status: number | null) {
  if (kind === 'server' || kind === 'rateLimit' || kind === 'network' || kind === 'exited') return true
  if (kind === 'badRequest') return (status === 400 || status === null) && bareBadRequest(raw)
  return false
}

function firstLine(text: string) {
  return text.split('\n', 1)[0]?.trim() ?? ''
}

export function failureOf(raw: string, hints: FailureHints = {}): AgentFailure {
  const status = hints.status ?? statusIn(raw)
  const kind = hints.kind ?? kindOf(raw, status)
  const line = firstLine(raw)
  const reason = hints.reason ?? (kind === 'unknown' && HAN.test(line) ? line : null)
  return {
    kind,
    retryable: retryableKind(kind, raw, status),
    service: hints.service ?? null,
    status,
    reason: reason || null,
    action: hints.action ?? null,
    detail: hints.detail?.trim() || null,
  }
}
