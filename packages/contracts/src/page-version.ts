export const PAGE_API_HEADER = 'x-dfs-page-api'
export const WRITE_ID_HEADER = 'x-dfs-write-id'
export const STALE_PAGE_STATUS = 409
export const STALE_PAGE_CODE = 'stale-page'
export const WRITE_DONE_CODE = 'write-done'
export const MAINTENANCE_STATUS = 503
export const MAINTENANCE_CODE = 'maintenance'
export const WRITE_KEEP_MS = 10 * 60 * 1000
export const WRITE_KEEP_MAX = 1000
export const WRITE_REPLAY_MAX_BYTES = 1024 * 1024
export const WRITE_ID_PATTERN = /^[\w-]{8,80}$/

export function formatPageApi(versions: Readonly<Record<string, number>>) {
  return Object.entries(versions)
    .filter(([name, version]) => /^[\w-]{1,40}$/.test(name) && Number.isSafeInteger(version))
    .map(([name, version]) => `${name}=${version}`)
    .join(';')
}

export function pageApiOf(header: string | null | undefined) {
  const versions = new Map<string, string>()
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=')
    if (at > 0) versions.set(part.slice(0, at).trim(), part.slice(at + 1).trim())
  }
  return versions
}

export interface StalePageBody {
  error: string
  code: typeof STALE_PAGE_CODE | typeof WRITE_DONE_CODE
}

export function isStalePageBody(value: unknown): value is StalePageBody {
  return Boolean(value && typeof value === 'object' && (value as StalePageBody).code === STALE_PAGE_CODE)
}

export interface MaintenanceBody {
  error: string
  code: typeof MAINTENANCE_CODE
}

export function isMaintenanceBody(value: unknown): value is MaintenanceBody {
  return Boolean(value && typeof value === 'object' && (value as MaintenanceBody).code === MAINTENANCE_CODE)
}
