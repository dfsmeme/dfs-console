import type { ViewParams } from '@dfs/contracts'
import { useSyncExternalStore } from 'react'
import type { PluginStatus } from '../../../shared/api'

const reported = new Map<string, ViewParams>()
const listeners = new Set<() => void>()

const keyOf = (projectId: string, tab: string) => `${projectId}\n${tab}`

export function reportPanelParams(projectId: string, tab: string, params: ViewParams | null) {
  const key = keyOf(projectId, tab)
  if (params) reported.set(key, params)
  else if (!reported.delete(key)) return
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function usePanelParams(projectId: string | null, tab: string | null) {
  return useSyncExternalStore(subscribe, () =>
    projectId && tab ? (reported.get(keyOf(projectId, tab)) ?? null) : null,
  )
}

export function showsContent(
  plugin: Pick<PluginStatus, 'pluginId' | 'workspace'>,
  tab: string | null,
  params: ViewParams | null,
) {
  const { content, order } = plugin.workspace ?? {}
  if (!content || tab !== plugin.pluginId) return false
  if (!params) return order === undefined
  return Object.entries(content.params ?? {}).every(([key, value]) => params[key] === value)
}
