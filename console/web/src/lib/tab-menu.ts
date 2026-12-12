import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import { FILES_WINDOW } from '../../../shared/project-files'
import { tabMenuCopy } from '../copy/lib/tab-menu'
import { type MenuEntry, menuEntry } from './context-menu'
import { conversationPath, filesPath, pagePath, panelUrl } from './routes'
import { canCloseTab, isViewTab, type PanelState, tabRefOf } from './work-panel'

export const TAB_MENU_ATTR = 'data-tab-menu'

export type TabMenuAction = 'close' | 'close-others' | 'close-right' | 'copy-link' | 'open-page'

const LABELS: Record<TabMenuAction, LocalizedText> = {
  close: bothOf(tabMenuCopy, 'close'),
  'close-others': bothOf(tabMenuCopy, 'closeOthers'),
  'close-right': bothOf(tabMenuCopy, 'closeRight'),
  'copy-link': bothOf(tabMenuCopy, 'copyLink'),
  'open-page': bothOf(tabMenuCopy, 'openPage'),
}

export const LAST_NEW_TAB = (): string => copyOf(tabMenuCopy).lastNewTab
export const NO_OTHER_TABS = (): string => copyOf(tabMenuCopy).noOthers
export const NO_TABS_RIGHT = (): string => copyOf(tabMenuCopy).noneRight
export const NEW_TAB_NO_WINDOW = (): string => copyOf(tabMenuCopy).noWindow
export const WINDOW_NOT_READY = (): string => copyOf(tabMenuCopy).notReady

export interface PageWindow {
  name: string
  plugin: string
  key: string
  global: boolean
  sidebar: string | null
}

export function pageBlocker(view: PageWindow | null, tab: string) {
  if (!isViewTab(tab)) return NEW_TAB_NO_WINDOW()
  if (!view) return WINDOW_NOT_READY()
  if (view.key === FILES_WINDOW) return null
  if (!view.global || view.sidebar !== 'page' || view.key !== view.plugin || tabRefOf(tab)?.key)
    return copyOf(tabMenuCopy).panelOnly(view.name)
  return null
}

export function tabMenuModel(state: PanelState, tab: string, view: PageWindow | null): MenuEntry<TabMenuAction>[][] {
  const entry = (action: TabMenuAction, disabled: string | null = null) =>
    menuEntry(action, localized(LABELS[action]), disabled)
  const index = state.tabs.indexOf(tab)
  return [
    [
      entry('close', canCloseTab(state, tab) ? null : LAST_NEW_TAB()),
      entry('close-others', state.tabs.length > 1 ? null : NO_OTHER_TABS()),
      entry('close-right', index >= 0 && index < state.tabs.length - 1 ? null : NO_TABS_RIGHT()),
    ],
    [entry('copy-link', isViewTab(tab) ? null : NEW_TAB_NO_WINDOW()), entry('open-page', pageBlocker(view, tab))],
  ]
}

export function windowPath(projectId: string, threadId: string | null, tab: string) {
  const ref = tabRefOf(tab)
  if (!ref) return null
  return panelUrl(conversationPath(projectId, threadId), '', { tab: ref.window, key: ref.key })
}

export function windowPagePath(view: PageWindow, projectId: string) {
  if (view.key === FILES_WINDOW) return filesPath(projectId)
  return pagePath(view.plugin, projectId)
}
