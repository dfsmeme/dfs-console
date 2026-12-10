import { useSyncExternalStore } from 'react'
import type { OpenProjectResponse, PluginStatus, ProjectDetail } from '../../../shared/api'
import { api } from './api'
import { subscribeConsoleEvents } from './events'

export interface ProjectEntry {
  project: ProjectDetail | null
  plugins: PluginStatus[] | null
  error: string | null
}

const EMPTY: ProjectEntry = { project: null, plugins: null, error: null }
const entries = new Map<string, ProjectEntry>()
const pending = new Map<string, Map<string, PluginStatus>>()
const listeners = new Set<() => void>()
let stopEvents: (() => void) | null = null

function put(projectId: string, change: Partial<ProjectEntry>) {
  entries.set(projectId, { ...(entries.get(projectId) ?? EMPTY), ...change })
  for (const listener of listeners) listener()
}

export function mergeProjectPlugin(plugins: PluginStatus[] | null, status: PluginStatus) {
  return plugins?.map((plugin) => (plugin.pluginId === status.pluginId ? status : plugin)) ?? plugins
}

async function readEntry(
  projectId: string,
  read: () => Promise<Partial<ProjectEntry> & { plugins: PluginStatus[] }>,
  onError?: (error: Error) => void,
) {
  const changes = new Map<string, PluginStatus>()
  pending.set(projectId, changes)
  try {
    const entry = await read()
    if (pending.get(projectId) === changes)
      put(projectId, { ...entry, plugins: entry.plugins.map((plugin) => changes.get(plugin.pluginId) ?? plugin) })
  } catch (error) {
    if (pending.get(projectId) === changes) onError?.(error as Error)
  } finally {
    if (pending.get(projectId) === changes) pending.delete(projectId)
  }
}

function reload(projectId: string) {
  if (pending.has(projectId)) return
  return readEntry(projectId, async () => ({
    plugins: await api<PluginStatus[]>(`/api/projects/${encodeURIComponent(projectId)}/plugins`),
  }))
}

export function subscribeProjectEntries(listener: () => void) {
  listeners.add(listener)
  stopEvents ??= subscribeConsoleEvents({
    onEvent: (event) => {
      if (event.type !== 'plugin' || event.status.projectId === null) return
      pending.get(event.status.projectId)?.set(event.status.pluginId, event.status)
      const entry = entries.get(event.status.projectId)
      if (entry?.plugins) put(event.status.projectId, { plugins: mergeProjectPlugin(entry.plugins, event.status) })
    },
    onReconnect: () => {
      for (const projectId of entries.keys()) reload(projectId)
    },
  })
  return () => {
    listeners.delete(listener)
    if (listeners.size || !stopEvents) return
    stopEvents()
    stopEvents = null
  }
}

export function openProject(projectId: string) {
  return readEntry(
    projectId,
    async () => ({
      ...(await api<OpenProjectResponse>(`/api/projects/${encodeURIComponent(projectId)}/open`, { method: 'POST' })),
      error: null,
    }),
    (error) => put(projectId, { error: error.message }),
  )
}

export function watchStartingPlugins(projectId: string) {
  let stopped = false
  const schedule = () => setTimeout(check, 2_000)
  const check = async () => {
    await reload(projectId)
    if (!stopped && entries.get(projectId)?.plugins?.some((plugin) => plugin.state === 'starting')) timer = schedule()
  }
  let timer = schedule()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}

export function knowProjectPlugins(projectId: string) {
  if (!entries.get(projectId)?.plugins) reload(projectId)
}

export function markProjectPluginStarting(projectId: string, pluginId: string) {
  const plugins = entries.get(projectId)?.plugins
  if (!plugins) return
  put(projectId, {
    plugins: plugins.map((plugin) =>
      plugin.pluginId === pluginId ? { ...plugin, state: 'starting', reason: null, logTail: [] } : plugin,
    ),
  })
}

export function getProjectEntry(projectId: string | null): ProjectEntry {
  return projectId ? (entries.get(projectId) ?? EMPTY) : EMPTY
}

export function useProjectEntry(projectId: string | null) {
  return useSyncExternalStore(subscribeProjectEntries, () => getProjectEntry(projectId))
}
