import { isIP } from 'node:net'
import { bothOf, copyOf, type LocalizedText } from '@dfs/contracts'
import { directAddressKind, SESSION_COOKIE } from '@dfs/contracts/desktop'
import { pairingCopy } from '../copy/client/pairing.ts'

export const DEFAULT_CONSOLE_PORT = 9010
const REQUEST_TIMEOUT_MS = 8000

export type Parsed<T> = ({ ok: true } & T) | { ok: false; error: string }

export type OriginKind = 'tailnet' | 'lan' | 'local' | 'https'

export function normalizeCode(code: string) {
  return code.replace(/[\s-]+/g, '').toUpperCase()
}

function hostOf(url: URL) {
  return url.hostname.replace(/^\[|\]$/g, '')
}

export function originKind(origin: string): OriginKind {
  const url = new URL(origin)
  const host = hostOf(url)
  if (url.protocol === 'https:') return host.endsWith('.ts.net') ? 'tailnet' : 'https'
  const kind = directAddressKind(host)
  if (kind === 'loopback' || host === 'localhost') return 'local'
  return kind === 'tailnet' ? 'tailnet' : 'lan'
}

export const ORIGIN_KIND_NAMES: Record<OriginKind, LocalizedText> = {
  tailnet: 'Tailscale',
  lan: bothOf(pairingCopy, 'lan'),
  local: bothOf(pairingCopy, 'local'),
  https: 'HTTPS',
}

export function parseAddress(input: string): Parsed<{ origin: string }> {
  const text = input.trim()
  if (!text) return { ok: false, error: copyOf(pairingCopy).needAddress }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : null
  let url: URL
  try {
    if (withScheme) url = new URL(withScheme)
    else {
      url = new URL(`http://${text}`)
      const host = hostOf(url)
      if (!isIP(host) && host !== 'localhost') url = new URL(`https://${text}`)
      else if (!url.port) url.port = String(DEFAULT_CONSOLE_PORT)
    }
  } catch {
    return { ok: false, error: copyOf(pairingCopy).badAddress }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: copyOf(pairingCopy).needScheme }
  }
  if (url.username || url.password) return { ok: false, error: copyOf(pairingCopy).noCredentials }
  return { ok: true, origin: url.origin }
}

export function parsePairingLink(input: string): Parsed<{ origin: string; code: string }> {
  const text = input.trim()
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return { ok: false, error: copyOf(pairingCopy).needLink }
  }
  const code = new URLSearchParams(url.hash.slice(1)).get('token')
  if (url.pathname !== '/pair' || !code) return { ok: false, error: copyOf(pairingCopy).noToken }
  const address = parseAddress(url.origin)
  if (!address.ok) return address
  return { ok: true, origin: address.origin, code: normalizeCode(code) }
}

export type Lookup = (host: string) => Promise<string[]>

export async function checkOrigin(origin: string, lookup: Lookup): Promise<string | null> {
  const url = new URL(origin)
  if (url.protocol === 'https:') return null
  const host = hostOf(url)
  let addresses: string[]
  try {
    addresses = isIP(host) ? [host] : await lookup(host)
  } catch {
    return copyOf(pairingCopy).notFound(host)
  }
  if (addresses.length && addresses.every((address) => directAddressKind(address) !== null)) return null
  return copyOf(pairingCopy).plainHttp
}

const NETWORK_REASONS: [RegExp, () => string][] = [
  [/ECONNREFUSED|ERR_CONNECTION_REFUSED/, () => copyOf(pairingCopy).refused],
  [/ENOTFOUND|EAI_AGAIN|ERR_NAME_NOT_RESOLVED/, () => copyOf(pairingCopy).noHost],
  [
    /ETIMEDOUT|CONNECT_TIMEOUT|TimeoutError|AbortError|ERR_TIMED_OUT|ERR_CONNECTION_TIMED_OUT/,
    () => copyOf(pairingCopy).timeout,
  ],
  [/EHOSTUNREACH|ENETUNREACH|ERR_ADDRESS_UNREACHABLE|ERR_INTERNET_DISCONNECTED/, () => copyOf(pairingCopy).unreachable],
  [
    /ECONNRESET|UND_ERR_SOCKET|ERR_CONNECTION_RESET|ERR_EMPTY_RESPONSE|ERR_CONNECTION_CLOSED/,
    () => copyOf(pairingCopy).reset,
  ],
  [/CERT|SSL|TLS/, () => copyOf(pairingCopy).badCert],
]

export function describeNetworkError(error: unknown) {
  const cause = (error as { cause?: { code?: string; name?: string; message?: string } } | null)?.cause
  const text = [
    (error as Error | null)?.name,
    (error as Error | null)?.message,
    cause?.code,
    cause?.name,
    cause?.message,
  ]
    .filter(Boolean)
    .join(' ')
  for (const [pattern, reason] of NETWORK_REASONS) if (pattern.test(text)) return reason()
  return copyOf(pairingCopy).cantConnect(cause?.code ?? (error as Error | null)?.message ?? null)
}

export function sessionFromSetCookie(values: string[]) {
  for (const value of values) {
    const pair = value.split(';', 1)[0] ?? ''
    const eq = pair.indexOf('=')
    if (eq > 0 && pair.slice(0, eq).trim() === SESSION_COOKIE) return pair.slice(eq + 1).trim() || null
  }
  return null
}

export function sessionHeader(session: string) {
  return `${SESSION_COOKIE}=${session}`
}

export function withSessionCookie(existing: string | undefined, session: string) {
  const kept = (existing ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part && part.split('=', 1)[0]?.trim() !== SESSION_COOKIE)
  return [...kept, sessionHeader(session)].join('; ')
}

export interface Http {
  fetch: typeof fetch
  userAgent: string
}

function request(http: Http, url: string, init: RequestInit & { session?: string } = {}) {
  const { session, headers, ...rest } = init
  return http.fetch(url, {
    ...rest,
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      'user-agent': http.userAgent,
      ...(session ? { cookie: sessionHeader(session) } : {}),
      ...(headers as Record<string, string> | undefined),
    },
  })
}

async function readError(res: Response) {
  const body = (await res.json().catch(() => null)) as { error?: unknown } | null
  return typeof body?.error === 'string' ? body.error : copyOf(pairingCopy).hostReplied(res.status)
}

export type PairResult = Parsed<{ session: string; deviceId: string; hostName: string | null }>

export async function pairWith(http: Http, origin: string, code: string): Promise<PairResult> {
  let res: Response
  try {
    res = await request(http, `${origin}/api/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: normalizeCode(code) }),
    })
  } catch (error) {
    return { ok: false, error: describeNetworkError(error) }
  }
  if (res.status === 404) return { ok: false, error: copyOf(pairingCopy).notConsole }
  const body = (await res.json().catch(() => null)) as {
    ok?: boolean
    error?: string
    device?: { id?: string }
  } | null
  if (!res.ok || !body?.ok) return { ok: false, error: body?.error ?? copyOf(pairingCopy).pairFailed(res.status) }
  const session = sessionFromSetCookie(res.headers.getSetCookie())
  const deviceId = body.device?.id
  if (!session || !deviceId) return { ok: false, error: copyOf(pairingCopy).noSession }
  const probe = await probeSession(http, origin, session)
  return { ok: true, session, deviceId, hostName: probe.kind === 'ok' ? probe.hostName : null }
}

export interface HostInfo {
  hostName: string | null
  version: string | null
}

export type Probe = ({ kind: 'ok' } & HostInfo) | { kind: 'revoked' } | { kind: 'offline'; error: string }

export async function probeSession(http: Http, origin: string, session: string): Promise<Probe> {
  let res: Response
  try {
    res = await request(http, `${origin}/api/session`, { session })
  } catch (error) {
    return { kind: 'offline', error: describeNetworkError(error) }
  }
  if (res.status === 401) return { kind: 'revoked' }
  if (!res.ok) return { kind: 'offline', error: await readError(res) }
  const body = (await res.json().catch(() => null)) as { host?: { name?: unknown; version?: unknown } } | null
  const { name, version } = body?.host ?? {}
  return {
    kind: 'ok',
    hostName:
      typeof name === 'string'
        ? name
            .replace(/[\p{C}]/gu, '')
            .trim()
            .slice(0, 80) || null
        : null,
    version: typeof version === 'string' && /^[\w.+@-]{1,160}$/.test(version) ? version : null,
  }
}

export type RevokeResult = { kind: 'revoked' } | { kind: 'unreachable'; error: string }

export async function revokeSelf(http: Http, origin: string, session: string, deviceId: string): Promise<RevokeResult> {
  let res: Response
  try {
    res = await request(http, `${origin}/api/devices/${encodeURIComponent(deviceId)}/revoke`, {
      method: 'POST',
      session,
    })
  } catch (error) {
    return { kind: 'unreachable', error: describeNetworkError(error) }
  }
  if (res.ok || res.status === 401 || res.status === 404) return { kind: 'revoked' }
  return { kind: 'unreachable', error: await readError(res) }
}

export function defaultName(origin: string, hostName: string | null) {
  if (hostName) return hostName
  const host = hostOf(new URL(origin))
  return host.endsWith('.ts.net') ? (host.split('.')[0] ?? host) : host
}
