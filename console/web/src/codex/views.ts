import {
  EDITOR_PLUGIN_ID,
  PLUGIN_OWNER_QUERY,
  PLUGIN_PROJECT_QUERY,
  pluginBase,
  type ViewOpenRequest,
} from '@dfs/contracts'
import { PAGE_PLUGINS, type PagePlugin, type PanelView, PROJECT_VIEWS } from '../../../shared/codex-panel'

export const NAV = [...PAGE_PLUGINS, 'editor'] as const
export type NavItem = (typeof NAV)[number]
export const PANEL_OWNER = 'codex-panel'

export const pageOf = (view: PanelView): PagePlugin | null => PAGE_PLUGINS.find((plugin) => plugin === view) ?? null
export const navOf = (view: PanelView): NavItem => pageOf(view) ?? 'editor'
export const needsProject = (view: PanelView) => PROJECT_VIEWS.includes(view)

export function pageUrl(plugin: PagePlugin, project: string | null, params: Readonly<Record<string, string>> = {}) {
  const query = new URLSearchParams(params)
  if (project) {
    query.set(PLUGIN_PROJECT_QUERY, project)
    query.set(PLUGIN_OWNER_QUERY, PANEL_OWNER)
  }
  const text = query.toString()
  return pluginBase(needsProject(plugin) ? project : null, plugin) + (text ? `?${text}` : '')
}

export interface Wanted {
  view: PanelView
  project: string | null
  params: Readonly<Record<string, string>>
}

export function wantedOf({ plugin, window, project = null, params = {} }: ViewOpenRequest['params']): Wanted | null {
  const page = PAGE_PLUGINS.find((id) => id === plugin)
  if (page) return { view: page, project, params }
  if (plugin !== EDITOR_PLUGIN_ID || 'file' in params || (window && window !== 'renders')) return null
  return { view: window ? 'renders' : 'timeline', project, params: {} }
}

export function workbenchPath(project: string | null, view: PanelView) {
  if (project) return `/p/${encodeURIComponent(project)}`
  return needsProject(view) ? '/' : `/g/${view}`
}
