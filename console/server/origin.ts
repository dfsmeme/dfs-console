import type { IncomingHttpHeaders } from 'node:http'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

function firstHeaderValue(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value
  const first = raw?.split(',')[0]?.trim().toLowerCase()
  return first || undefined
}

export function isOriginAllowed(headers: IncomingHttpHeaders) {
  const origin = headers.origin
  if (origin === undefined) return true
  if (headers['sec-fetch-site'] === 'same-origin') return true
  let originHost: string
  try {
    originHost = new URL(origin).host.toLowerCase()
  } catch {
    return false
  }
  if (!originHost) return false
  return originHost === firstHeaderValue(headers.host) || originHost === firstHeaderValue(headers['x-forwarded-host'])
}

export function needsOriginCheck(method: string | undefined, upgrade: boolean) {
  return upgrade || !SAFE_METHODS.has((method ?? 'GET').toUpperCase())
}
