import type { IncomingHttpHeaders } from 'node:http'
import { SESSION_COOKIE } from '@dfs/contracts/desktop'

export { SESSION_COOKIE }
export const EMBED_COOKIE = '__Host-dfs-embed'
const SESSION_COOKIES = [SESSION_COOKIE, EMBED_COOKIE]
export const SESSION_MAX_AGE_SECONDS = 400 * 24 * 60 * 60

function cookieParts(header: string | undefined) {
  if (!header) return []
  return header
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
}

function cookieName(part: string) {
  const eq = part.indexOf('=')
  return (eq === -1 ? part : part.slice(0, eq)).trim()
}

export function readCookie(header: string | undefined, name: string) {
  for (const part of cookieParts(header)) {
    if (cookieName(part) !== name) continue
    const value = part.slice(part.indexOf('=') + 1).trim()
    try {
      return decodeURIComponent(value)
    } catch {
      return value
    }
  }
  return undefined
}

export function withoutSessionCookies(header: string | undefined) {
  const kept = cookieParts(header).filter((part) => !SESSION_COOKIES.includes(cookieName(part)))
  return kept.length ? kept.join('; ') : undefined
}

function firstValue(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value
  const first = raw?.split(',')[0]?.trim().toLowerCase()
  return first || undefined
}

export function forwardedProto(headers: IncomingHttpHeaders): 'http' | 'https' {
  return firstValue(headers['x-forwarded-proto']) === 'https' ? 'https' : 'http'
}

export function sessionCookie(token: string, secure: boolean) {
  const attributes = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
    'HttpOnly',
    'SameSite=Lax',
  ]
  if (secure) attributes.push('Secure')
  return attributes.join('; ')
}

export function embedCookie(token: string) {
  return [
    `${EMBED_COOKIE}=${token}`,
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
    'HttpOnly',
    'SameSite=None',
    'Secure',
    'Partitioned',
  ].join('; ')
}

export function isSessionCookie(setCookie: string) {
  return SESSION_COOKIES.includes(cookieName(setCookie.split(';')[0] ?? ''))
}
