export type OfflineState = 'ready' | 'preview' | 'thumbnail' | 'info' | 'missing'

export interface OfflineFile {
  key: string
  name: string
  machine: string | null
  folders: { source: string; path: string }[]
  hash: string
  size: number
  state: OfflineState
  used: boolean
  available: boolean
  linked: boolean
  offset: number
  copy: boolean
  unavailable: boolean
  localId?: string
}

export type OfflineStatus = 'running' | 'waiting' | 'paused' | 'cancelled' | 'failed' | 'done'
export interface OfflineProgress {
  status: OfflineStatus
  count: number
  done: number
  bytes: number
  total: number
  current: string
  error: string | null
  adding: boolean
}
export interface OfflineView {
  projects: { id: string; name: string; remote: boolean }[]
  project: string | null
  files: OfflineFile[]
  incomplete: boolean
  usedIncomplete: boolean
  unsupported: string[]
  free: number | null
  pins: number
  job: OfflineProgress | null
}
export interface CacheReport {
  machines: { id: string; name: string; size: number; freeable: number; missing: number }[]
  version: string
}
export type OfflineAction =
  | 'list'
  | 'start'
  | 'add'
  | 'pause'
  | 'resume'
  | 'cancel'
  | 'link'
  | 'unlink'
  | 'release'
  | 'inspect'
  | 'clean'
  | 'status'
export interface OfflineRequest {
  action: OfflineAction
  range?: 'used' | 'all' | 'custom'
  project: string
  keys?: string[]
  version?: string
}
export type OfflineReply =
  | { ok: false; error: string; retryable?: boolean }
  | { ok: true; view?: OfflineView; job?: OfflineProgress | null; cache?: CacheReport }

export function offlineTotals(files: readonly OfflineFile[]) {
  const distinct = new Map<string, OfflineFile>()
  for (const file of files) {
    const before = distinct.get(file.hash)
    if (!before || (before.unavailable && !file.unavailable) || (file.offset > before.offset && !file.unavailable))
      distinct.set(file.hash, file)
  }
  const unique = [...distinct.values()]
  const total = unique.reduce((n, f) => n + f.size, 0)
  const bytes = unique.reduce((n, f) => n + (f.state === 'ready' || f.unavailable ? 0 : f.size - f.offset), 0)
  const space = bytes + unique.reduce((n, f) => n + (f.copy ? f.size : 0), 0)
  return { unique, total, bytes, space, missing: unique.filter((f) => f.unavailable) }
}
