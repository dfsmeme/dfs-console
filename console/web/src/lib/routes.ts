import { PLUGIN_PROJECT_QUERY, VIEW_PARAMS_QUERY } from '@dfs/contracts'

export type Route =
  | { kind: 'projects' }
  | { kind: 'thread'; threadId: string }
  | { kind: 'draft'; projectId: string }
  | { kind: 'project'; projectId: string; threadId: string | null }
  | { kind: 'page'; pluginId: string }
  | { kind: 'settings' }
  | { kind: 'files'; projectId: string | null }
  | { kind: 'redirect'; to: string }
  | { kind: 'notFound' }

export type ConversationRoute = Extract<Route, { kind: 'thread' | 'draft' }>

export const THREAD_QUERY = 't'
export const TAB_QUERY = 'tab'
export const TAB_KEY_QUERY = 'key'
export const FILES_PROJECT_QUERY = 'project'
const FILES_PATH = '/files'

const THREAD_PATH = /^\/t\/([^/]+)\/?$/
const DRAFT_PATH = /^\/new\/([^/]+)\/?$/
const PROJECT_PATH = /^\/p\/([^/]+)(?:\/([^/]+))?\/?$/
const PAGE_PATH = /^\/g\/([^/]+)\/?$/
const PANEL_QUERIES = [TAB_QUERY, TAB_KEY_QUERY, VIEW_PARAMS_QUERY] as const

function decode(segment: string) {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

function single(pattern: RegExp, pathname: string) {
  const match = pattern.exec(pathname)
  return match?.[1] ? decode(match[1]) : undefined
}

export function parseRoute(pathname: string, search = ''): Route {
  if (pathname === '/') return { kind: 'projects' }
  if (pathname === '/devices' || pathname === '/devices/') return { kind: 'redirect', to: '/settings/devices' }
  if (pathname === '/settings' || pathname.startsWith('/settings/')) return { kind: 'settings' }
  if (pathname === FILES_PATH || pathname === `${FILES_PATH}/`)
    return { kind: 'files', projectId: new URLSearchParams(search).get(FILES_PROJECT_QUERY) || null }
  for (const [pattern, make] of [
    [THREAD_PATH, (threadId: string): Route => ({ kind: 'thread', threadId })],
    [DRAFT_PATH, (projectId: string): Route => ({ kind: 'draft', projectId })],
    [PAGE_PATH, (pluginId: string): Route => ({ kind: 'page', pluginId })],
  ] as const) {
    const value = single(pattern, pathname)
    if (value === null) return { kind: 'notFound' }
    if (value !== undefined) return make(value)
  }
  const project = PROJECT_PATH.exec(pathname)
  if (!project?.[1]) return { kind: 'notFound' }
  const projectId = decode(project[1])
  const pluginId = project[2] ? decode(project[2]) : null
  if (!projectId || pluginId === '') return { kind: 'notFound' }
  if (project[2] && pluginId === null) return { kind: 'notFound' }
  if (pluginId) return { kind: 'redirect', to: projectPath(projectId) + panelSearch(search, { tab: pluginId }) }
  return { kind: 'project', projectId, threadId: new URLSearchParams(search).get(THREAD_QUERY) }
}

export function isConversationRoute(route: Route): route is ConversationRoute {
  return route.kind === 'thread' || route.kind === 'draft'
}

export function threadPath(threadId: string) {
  return `/t/${encodeURIComponent(threadId)}`
}

export function draftPath(projectId: string) {
  return `/new/${encodeURIComponent(projectId)}`
}

export function projectPath(projectId: string) {
  return `/p/${encodeURIComponent(projectId)}`
}

export function conversationPath(projectId: string, threadId: string | null) {
  return threadId ? threadPath(threadId) : draftPath(projectId)
}

export interface PanelQuery {
  tab?: string | null
  key?: string | null
  view?: string | null
}

export function panelSearch(search: string, updates: PanelQuery) {
  const current = new URLSearchParams(search)
  const params = new URLSearchParams(search)
  params.delete(THREAD_QUERY)
  for (const key of PANEL_QUERIES) params.delete(key)
  const scoped: PanelQuery = TAB_QUERY in updates && !(TAB_KEY_QUERY in updates) ? { ...updates, key: null } : updates
  for (const key of PANEL_QUERIES) {
    const value = key in scoped ? scoped[key] : current.get(key)
    if (value) params.set(key, value)
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

export function panelUrl(path: string, search: string, updates: PanelQuery) {
  return path + panelSearch(search, updates)
}

export function projectEntry(projectId: string, threadId: string | null, latest: string | null, search: string) {
  const target = threadId ?? latest
  if (target) return threadPath(target) + panelSearch(search, {})
  if (!new URLSearchParams(search).get(TAB_QUERY)) return null
  return draftPath(projectId) + panelSearch(search, {})
}

export function pagePath(pluginId: string, projectId: string | null = null, view = '') {
  return withSearch(`/g/${encodeURIComponent(pluginId)}`, '', {
    [PLUGIN_PROJECT_QUERY]: projectId,
    [VIEW_PARAMS_QUERY]: view || null,
  })
}

export function filesPath(projectId: string | null, view = '') {
  return withSearch(FILES_PATH, '', { [FILES_PROJECT_QUERY]: projectId, [VIEW_PARAMS_QUERY]: view || null })
}

export function withSearch(path: string, search: string, updates: Record<string, string | null>) {
  const params = new URLSearchParams(search)
  for (const [key, value] of Object.entries(updates)) {
    if (value === null) params.delete(key)
    else params.set(key, value)
  }
  const query = params.toString()
  return query ? `${path}?${query}` : path
}

export function searchOf(path: string) {
  const index = path.indexOf('?')
  return index < 0 ? '' : path.slice(index)
}

export function pathOf(path: string) {
  const index = path.indexOf('?')
  return index < 0 ? path : path.slice(0, index)
}
