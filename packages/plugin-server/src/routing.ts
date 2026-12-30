import { realpathSync } from 'node:fs'
import path from 'node:path'

export function stripBase(url: string, base: string): string | null {
  if (base === '/' || base === '') return url
  const prefix = base.endsWith('/') ? base : `${base}/`
  if (url.startsWith(prefix)) return `/${url.slice(prefix.length)}`
  const bare = prefix.slice(0, -1)
  if (url === bare || url.startsWith(`${bare}?`)) return `/${url.slice(bare.length)}`
  return null
}

export function isUnder(url: string, segment: string) {
  const prefix = `/${segment}`
  return url === prefix || url.startsWith(`${prefix}/`) || url.startsWith(`${prefix}?`)
}

export function splitUrl(url: string) {
  const index = url.indexOf('?')
  return index < 0 ? { pathname: url, query: '' } : { pathname: url.slice(0, index), query: url.slice(index + 1) }
}

export function storeRootOf(pluginDir: string) {
  try {
    const real = realpathSync(path.join(pluginDir, 'node_modules', 'react'))
    const marker = `${path.sep}node_modules${path.sep}`
    const index = real.indexOf(marker)
    return index < 0 ? null : real.slice(0, index + marker.length - 1)
  } catch {
    return null
  }
}

export function linkedPackageDir(pluginDir: string, name: string) {
  try {
    return realpathSync(path.join(pluginDir, 'node_modules', ...name.split('/')))
  } catch {
    return null
  }
}

export function viteAllowList(dirs: (string | null)[]) {
  return dirs.filter((dir): dir is string => Boolean(dir))
}

export function normalizeBase(raw: string | undefined): string | null {
  if (raw === undefined || raw === '' || raw === '/') return '/'
  if (!raw.startsWith('/') || raw.startsWith('//') || /[?#\\\s]/.test(raw)) return null
  const segments = raw.split('/').filter(Boolean)
  if (segments.some((segment) => segment === '.' || segment === '..' || segment.includes('%'))) return null
  return `/${segments.join('/')}/`
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1'])

export function hostnameOf(host: string) {
  const value = host.trim().toLowerCase()
  if (value.startsWith('[')) {
    const end = value.indexOf(']')
    return end < 0 ? value.slice(1) : value.slice(1, end)
  }
  const parts = value.split(':')
  return parts.length === 2 ? (parts[0] as string) : value
}

export function isRemoteRequest(headers: Record<string, string | string[] | undefined>) {
  const raw = headers['x-forwarded-host']
  const first = (Array.isArray(raw) ? raw[0] : raw)?.split(',')[0]
  if (!first?.trim()) return false
  return !LOOPBACK_HOSTS.has(hostnameOf(first))
}

export async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await request.json()
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}
