import { useSyncExternalStore } from 'react'
import type { PluginStatus } from '../../../shared/api'
import { api } from './api'
import { subscribeConsoleEvents } from './events'

let plugins: PluginStatus[] | null = null
let error: string | null = null
let stopEvents: (() => void) | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export function mergePluginStatus(list: PluginStatus[] | null, status: PluginStatus) {
  if (!list || status.projectId !== null) return list
  return list.map((plugin) => (plugin.pluginId === status.pluginId ? status : plugin))
}

function refresh() {
  api<PluginStatus[]>('/api/plugins')
    .then((next) => {
      plugins = next
      error = null
      emit()
    })
    .catch((problem: Error) => {
      if (plugins) return
      error = problem.message || 'failed'
      emit()
    })
}

export function retryGlobalPlugins() {
  if (!listeners.size) return
  error = null
  emit()
  refresh()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!stopEvents) {
    stopEvents = subscribeConsoleEvents({
      onEvent: (event) => {
        if (event.type !== 'plugin') return
        const next = mergePluginStatus(plugins, event.status)
        if (next === plugins) return
        plugins = next
        emit()
      },
      onReconnect: refresh,
    })
    refresh()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size || !stopEvents) return
    stopEvents()
    stopEvents = null
  }
}

export function useGlobalPlugins() {
  return useSyncExternalStore(subscribe, () => plugins)
}

export function useGlobalPluginsError() {
  return useSyncExternalStore(subscribe, () => error)
}

function put(status: PluginStatus) {
  plugins = mergePluginStatus(plugins, status)
  emit()
  return status
}

export function openGlobalPlugin(pluginId: string, signal?: AbortSignal) {
  return api<PluginStatus>(`/api/plugins/${encodeURIComponent(pluginId)}/open`, { method: 'POST', signal }).then(put)
}

export function restartGlobalPlugin(pluginId: string) {
  return api<PluginStatus>(`/api/plugins/${encodeURIComponent(pluginId)}/restart`, { method: 'POST' }).then(put)
}
