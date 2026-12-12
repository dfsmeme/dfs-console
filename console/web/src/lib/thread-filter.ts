import { useCallback, useSyncExternalStore } from 'react'
import type { ProjectSummary } from '../../../shared/api'
import { readPref, subscribePrefs, writePref } from './layout-prefs'

export const THREAD_FILTER_KEY = 'dfs-thread-filter'

export function readThreadFilter() {
  return readPref(THREAD_FILTER_KEY) || null
}

export function setThreadFilter(projectId: string | null) {
  writePref(THREAD_FILTER_KEY, projectId)
}

export function shownFilter(filter: string | null, projects: readonly ProjectSummary[] | null) {
  if (!filter || !projects) return projects ? null : filter
  return projects.some((project) => project.id === filter) ? filter : null
}

export function useThreadFilter(projects: readonly ProjectSummary[] | null) {
  const raw = useSyncExternalStore(subscribePrefs, readThreadFilter)
  const set = useCallback((projectId: string | null) => setThreadFilter(projectId), [])
  return [shownFilter(raw, projects), set] as const
}
