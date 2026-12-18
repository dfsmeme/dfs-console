import { CLIENT_USER_AGENT_MARK, directAddressKind, SESSION_COOKIE } from '@dfs/contracts/desktop'
import { withSessionCookie } from './pairing.ts'

const SOCKET_PROTOCOLS: Record<string, string> = { 'ws:': 'http:', 'wss:': 'https:' }

export function matchesOrigin(url: string, origin: string) {
  try {
    const parsed = new URL(url)
    const protocol = SOCKET_PROTOCOLS[parsed.protocol] ?? parsed.protocol
    return `${protocol}//${parsed.host}` === origin
  } catch {
    return false
  }
}

export function isSecureOriginCandidate(origin: string) {
  try {
    const url = new URL(origin)
    if (url.protocol !== 'http:') return false
    const kind = directAddressKind(url.hostname)
    return kind === 'lan' || kind === 'tailnet'
  } catch {
    return false
  }
}

function isSessionSetCookie(value: string) {
  return (value.split(';', 1)[0] ?? '').split('=', 1)[0]?.trim() === SESSION_COOKIE
}

export function withoutSessionCookies(headers: Record<string, string[]>) {
  const result: Record<string, string[]> = {}
  for (const [name, values] of Object.entries(headers)) {
    if (name.toLowerCase() !== 'set-cookie') {
      result[name] = values
      continue
    }
    const kept = values.filter((value) => !isSessionSetCookie(value))
    if (kept.length) result[name] = kept
  }
  return result
}

function headerKey(headers: Record<string, string>, name: string) {
  return Object.keys(headers).find((key) => key.toLowerCase() === name.toLowerCase()) ?? name
}

export function isServiceManagement(url: string) {
  try {
    return /^\/api\/local-service(?:\/|$)/.test(decodeURIComponent(new URL(url).pathname))
  } catch {
    return false
  }
}

export function clientRequestHeaders(
  headers: Record<string, string>,
  options: { token: string | undefined; version: string },
): Record<string, string> {
  const result = { ...headers }
  result[headerKey(result, 'Forwarded')] = 'for=unknown'
  const agent = headerKey(result, 'User-Agent')
  const mark = `${CLIENT_USER_AGENT_MARK}/${options.version}`
  if (!(result[agent] ?? '').includes(`${CLIENT_USER_AGENT_MARK}/`)) {
    result[agent] = result[agent] ? `${result[agent]} ${mark}` : mark
  }
  if (options.token) {
    const cookie = headerKey(result, 'Cookie')
    result[cookie] = withSessionCookie(result[cookie], options.token)
  }
  return result
}

export const PARTITION_PREFIX = 'connection-'

export function stalePartitionDirs(dirs: string[], ids: string[]) {
  const live = new Set(ids.map((id) => `${PARTITION_PREFIX}${id}`))
  return dirs.filter((dir) => dir.startsWith(PARTITION_PREFIX) && !live.has(dir))
}
