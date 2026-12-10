import { copyOf, localized } from '@dfs/contracts'
import { LOCAL_CACHE_SETTINGS_GROUP, type LocalCachePersistence, type ProjectUsage } from '@dfs/contracts/local-cache'
import { localCacheCopy } from '../copy/lib/local-cache'

const KB = 1024
const MB = KB * 1024
const GB = MB * 1024

export interface LocalCacheRow {
  project: string
  name: string
  removed: boolean
  bytes: number
  files: number
}

export function formatBytes(bytes: number) {
  if (bytes >= GB) return `${(bytes / GB).toFixed(2)} GB`
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`
  return `${Math.ceil(bytes / KB)} KB`
}

export function localCacheRows(usage: readonly ProjectUsage[], projects: readonly { id: string; name: string }[]) {
  return usage.map((entry): LocalCacheRow => {
    const project = projects.find((candidate) => candidate.id === entry.project)
    return {
      project: entry.project,
      name: project?.name ?? entry.project,
      removed: !project,
      bytes: entry.bytes,
      files: entry.files,
    }
  })
}

export const PERSISTENCE_HINT = (): string => copyOf(localCacheCopy).hint
export const PERSISTENCE_REFUSED = (): string => copyOf(localCacheCopy).refused

export function persistenceState(persistence: LocalCachePersistence, refused = false) {
  if (persistence === 'persisted') return { tone: 'ok', label: copyOf(localCacheCopy).persisted, detail: null } as const
  if (persistence === 'transient') {
    return {
      tone: 'warn',
      label: copyOf(localCacheCopy).notGranted,
      detail: refused ? PERSISTENCE_REFUSED() : PERSISTENCE_HINT(),
    } as const
  }
  return { tone: 'unknown', label: copyOf(localCacheCopy).unknown, detail: null } as const
}

export function localCachePanelAfter(groups: readonly { title: string }[]) {
  return groups.findIndex((group) => group.title === localized(LOCAL_CACHE_SETTINGS_GROUP))
}
