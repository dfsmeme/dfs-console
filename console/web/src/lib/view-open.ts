import {
  copyOf,
  localized,
  PLUGIN_OWNER_QUERY,
  PLUGIN_PROJECT_QUERY,
  VIEW_PARAMS_QUERY,
  type ViewParams,
  viewParamsOfQuery,
  viewParamsQuery,
  WINDOW_SEPARATOR,
  windowId,
  windowPlugin,
} from '@dfs/contracts'
import {
  CONSOLE_MCP_NAME,
  type PluginScope,
  type PluginStatus,
  type PluginWindowStatus,
  type SidebarEntry,
} from '../../../shared/api'
import { viewOpenCopy } from '../copy/lib/view-open'
import { THREAD_WINDOW_STATUS } from './child-threads'
import { CLIMB_WINDOW_STATUS } from './climbs'
import { FILE_WINDOW_STATUS, FILES_WINDOW_STATUS } from './project-files/open'
import { pagePath, panelUrl, parseRoute, projectPath, TAB_KEY_QUERY, TAB_QUERY } from './routes'
import type { OpenRequest } from './view-bridge'
import { isViewTab, type TabLabel, tabIdOf } from './work-panel'

export interface OpenTarget {
  scope: PluginScope
  panel: boolean
  sidebar: SidebarEntry | null
  windows: readonly PluginWindowStatus[] | null
}

export type OpenOutcome =
  | { ok: true; kind: 'panel'; tab: string; params: string; label: TabLabel | null }
  | { ok: true; kind: 'navigate'; path: string }
  | { ok: false; error: string }

const CONSOLE_WINDOWS: readonly PluginWindowStatus[] = [
  THREAD_WINDOW_STATUS,
  CLIMB_WINDOW_STATUS,
  FILES_WINDOW_STATUS,
  FILE_WINDOW_STATUS,
]

export const WINDOWS_NOT_READY = (): string => copyOf(viewOpenCopy).pluginsNotLoaded

interface ResolvedWindow {
  window: string
  main: boolean
  keyName: string | null
  key: string | null
}

function resolveWindow(request: OpenRequest, target: OpenTarget): ResolvedWindow | string {
  const id = windowId(request.plugin, request.window ?? null)
  if (!target.windows)
    return request.window ? WINDOWS_NOT_READY() : { window: id, main: true, keyName: null, key: null }
  const window = target.windows.find((candidate) => candidate.id === id)
  if (!window) return copyOf(viewOpenCopy).noWindow(request.plugin, request.window)
  const main = id === request.plugin
  if (!window.key) return { window: id, main, keyName: null, key: null }
  const key = request.key ?? request.params?.[window.key]
  if (!key) return copyOf(viewOpenCopy).needsParam(localized(window.name), window.key)
  return { window: id, main, keyName: window.key, key }
}

function withoutKey(params: ViewParams | undefined, name: string | null) {
  if (!params || !name || !(name in params)) return params
  const { [name]: _key, ...rest } = params
  return rest
}

function labelOf(request: OpenRequest, resolved: ResolvedWindow): TabLabel | null {
  if (resolved.key === null || (!request.title && !request.icon)) return null
  return { ...(request.title ? { title: request.title } : {}), ...(request.icon ? { icon: request.icon } : {}) }
}

export function viewOpenOutcome(
  request: OpenRequest,
  conversationProject: string | null,
  target: OpenTarget | null,
): OpenOutcome {
  if (!target) return { ok: false, error: copyOf(viewOpenCopy).noPlugin(request.plugin) }
  const resolved = resolveWindow(request, target)
  if (typeof resolved === 'string') return { ok: false, error: resolved }
  const params = viewParamsQuery(withoutKey(request.params, resolved.keyName))
  const projectId = request.project === undefined ? conversationProject : request.project
  const panel = {
    ok: true as const,
    kind: 'panel' as const,
    tab: tabIdOf(resolved.window, resolved.key),
    params,
    label: labelOf(request, resolved),
  }
  if (target.scope === 'global') {
    if (conversationProject && target.panel) return panel
    if (projectId && target.panel) return enter(projectId, resolved, params)
    if (target.sidebar === 'page' && resolved.main)
      return { ok: true, kind: 'navigate', path: pagePath(request.plugin, projectId ?? null, params) }
    return { ok: false, error: copyOf(viewOpenCopy).threadPanelOnly(request.plugin) }
  }
  if (!projectId) return { ok: false, error: copyOf(viewOpenCopy).needsProject }
  if (!target.panel) return { ok: false, error: copyOf(viewOpenCopy).notInPanel(request.plugin) }
  return projectId === conversationProject ? panel : enter(projectId, resolved, params)
}

function enter(projectId: string, resolved: ResolvedWindow, params: string): OpenOutcome {
  return {
    ok: true,
    kind: 'navigate',
    path: panelUrl(projectPath(projectId), '', { tab: resolved.window, key: resolved.key, view: params || null }),
  }
}

export const MISSING_THREAD = (): string => copyOf(viewOpenCopy).noThread
export const MISSING_PROJECT = (): string => copyOf(viewOpenCopy).noProject
export const BAD_VIEW_PARAMS = (): string => copyOf(viewOpenCopy).badLocate
export const THREADS_NOT_READY = (): string => copyOf(viewOpenCopy).threadsNotLoaded

export interface ViewLinkFacts {
  projectOfThread: (threadId: string) => string | null | undefined
  projectExists: (projectId: string) => boolean | undefined
}

export interface ViewLink {
  request: OpenRequest | null
  problem: string | null
}

function missingProject(project: string | null, facts: ViewLinkFacts) {
  return project && facts.projectExists(project) === false ? MISSING_PROJECT() : null
}

export function viewLinkOf(href: string | undefined, origin: string, facts: ViewLinkFacts): ViewLink | null {
  if (!href) return null
  let url: URL
  try {
    url = new URL(href, origin)
  } catch {
    return null
  }
  if (url.origin !== origin) return null
  const route = parseRoute(url.pathname, url.search)
  const target = route.kind === 'redirect' ? new URL(route.to, origin) : url
  const resolved = route.kind === 'redirect' ? parseRoute(target.pathname, target.search) : route
  const query = new URLSearchParams(target.search)
  const rawParams = query.get(VIEW_PARAMS_QUERY) ?? ''
  const params = viewParamsOfQuery(rawParams) ?? undefined
  const badParams = rawParams && !params ? BAD_VIEW_PARAMS() : null
  const withParams = params && Object.keys(params).length ? { params } : {}
  if (resolved.kind === 'page') {
    const project = query.get(PLUGIN_PROJECT_QUERY) || null
    return {
      request: { plugin: resolved.pluginId, project, ...withParams },
      problem: missingProject(project, facts) ?? badParams,
    }
  }
  const tab = query.get(TAB_QUERY)
  if (!tab || !isViewTab(tab)) return null
  const key = query.get(TAB_KEY_QUERY)
  let project: string | null | undefined
  if (resolved.kind === 'thread') project = facts.projectOfThread(resolved.threadId)
  else if (resolved.kind === 'draft' || resolved.kind === 'project') project = resolved.projectId
  else return null
  if (project === undefined) return { request: null, problem: null }
  if (project === null) return { request: null, problem: MISSING_THREAD() }
  return {
    request: { ...windowAddress(tab), project, ...withParams, ...(key ? { key } : {}) },
    problem: missingProject(project, facts) ?? badParams,
  }
}

export function windowAddress(tab: string) {
  const plugin = windowPlugin(tab)
  const window = tab.length > plugin.length ? tab.slice(plugin.length + WINDOW_SEPARATOR.length) : null
  return { plugin, ...(window ? { window } : {}) }
}

export function openTargetOf(
  pluginId: string,
  project: string | null | undefined,
  projectPlugins: readonly PluginStatus[] | null,
  globalPlugins: readonly PluginStatus[] | null,
): OpenTarget | null {
  if (pluginId === CONSOLE_MCP_NAME) return { scope: 'project', panel: true, sidebar: null, windows: CONSOLE_WINDOWS }
  const known = [...(globalPlugins ?? []), ...(projectPlugins ?? [])].find((plugin) => plugin.pluginId === pluginId)
  if (known) return { scope: known.scope, panel: known.panel, sidebar: known.sidebar, windows: known.windows }
  return projectPlugins === null && project ? { scope: 'project', panel: true, sidebar: null, windows: null } : null
}

export function viewLinkProblem(
  request: OpenRequest,
  conversationProject: string | null,
  projectPlugins: readonly PluginStatus[] | null,
  globalPlugins: readonly PluginStatus[] | null,
) {
  if (projectPlugins === null || globalPlugins === null) return null
  const outcome = viewOpenOutcome(
    request,
    conversationProject,
    openTargetOf(request.plugin, request.project, projectPlugins, globalPlugins),
  )
  return outcome.ok || outcome.error === WINDOWS_NOT_READY() ? null : outcome.error
}

export function viewLinkIcon(request: OpenRequest | null, plugins: readonly PluginStatus[]) {
  if (!request) return null
  if (request.plugin === CONSOLE_MCP_NAME)
    return (
      CONSOLE_WINDOWS.find((window) => window.id === windowId(CONSOLE_MCP_NAME, request.window ?? null))?.icon ??
      THREAD_WINDOW_STATUS.icon
    )
  const plugin = plugins.find((candidate) => candidate.pluginId === request.plugin)
  const window = plugin?.windows.find((candidate) => candidate.id === windowId(request.plugin, request.window ?? null))
  return window?.icon ?? plugin?.icon ?? null
}

export function viewParamsOf(search: string) {
  return new URLSearchParams(search).get(VIEW_PARAMS_QUERY) ?? ''
}

export function viewQuery(projectId: string | null, viewParams: string, owner: string | null = null) {
  const params = new URLSearchParams(viewParams)
  params.delete(PLUGIN_PROJECT_QUERY)
  params.delete(PLUGIN_OWNER_QUERY)
  if (projectId) params.set(PLUGIN_PROJECT_QUERY, projectId)
  if (owner) params.set(PLUGIN_OWNER_QUERY, owner)
  const text = params.toString()
  return text ? `?${text}` : ''
}
