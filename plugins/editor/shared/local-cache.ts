export const SERVICE_WORKER_PATH = 'sw.js'
export const LOCAL_CACHE_CHECK_PATH = 'api/local-cache/check'
export const LOCAL_CACHE_CHECK_LIMIT = 5000
export const LOCAL_CACHE_DOWNLOAD_HEADER = 'x-dfs-local-cache'
export const LOCAL_CACHE_WANT = 'dfs-local-cache:want'
export const SERVICE_WORKER_PLUGIN_PARAM = 'plugin'
export const SERVICE_WORKER_PROJECT_PARAM = 'project'

export const SERVED_FROM_LOCAL_HEADER = 'X-Local-Cache'
export const COMPRESSED_HEADER = 'X-Editor-Compressed'
export const COMPRESSION_PENDING = 'pending'

const STATIC_PREFIX = 'static/'
const KEPT_HEADER = /^x-(?!dfs-|local-cache)/i
const DERIVED_PATHS = new Set(['api/thumbnails', 'api/waveform'])

export interface LocalCacheCheckRequest {
  paths: string[]
}

export interface LocalCacheCheckResponse {
  etags: Record<string, string | null>
}

export type CachedRoute = 'static' | 'derived'

export function cachedRouteOf(rel: string): CachedRoute | null {
  if (rel.startsWith(STATIC_PREFIX) && rel.length > STATIC_PREFIX.length) return 'static'
  return DERIVED_PATHS.has(rel) ? 'derived' : null
}

export function cachedPathOf(route: CachedRoute, rel: string, url: URL) {
  return route === 'static' ? rel.slice(STATIC_PREFIX.length) : url.searchParams.get('path')
}

export function staticRel(path: string) {
  return `${STATIC_PREFIX}${path}`
}

export interface WantMessage {
  type: typeof LOCAL_CACHE_WANT
  url: string
}

export function isWantMessage(value: unknown): value is WantMessage {
  const message = value as Partial<WantMessage> | null
  return message?.type === LOCAL_CACHE_WANT && typeof message.url === 'string'
}

export function isBorrowedVersion(version: string | null) {
  return version?.startsWith('asset-') ?? false
}

export function servesVersion(file: { complete: boolean; version: string | null }, version: string | null) {
  return !isBorrowedVersion(version) && file.complete && file.version === version
}

export function isTransientMedia(headers: Headers) {
  const state = headers.get(COMPRESSED_HEADER)
  return state === COMPRESSION_PENDING || state === 'borrowed'
}

export function keptHeaders(headers: Headers) {
  const kept: Record<string, string> = {}
  headers.forEach((value, name) => {
    if (KEPT_HEADER.test(name)) kept[name] = value
  })
  return kept
}

export interface ContentRange {
  start: number
  end: number
  size: number
}

export function parseContentRange(header: string | null): ContentRange | null {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(header?.trim() ?? '')
  if (!match) return null
  const [start, end, size] = [Number(match[1]), Number(match[2]), Number(match[3])]
  return start <= end && end < size ? { start, end, size } : null
}
