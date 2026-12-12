import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import { pluginMenuCopy } from '../copy/lib/plugin-menu'
import { type MenuEntry, menuEntry } from './context-menu'

export const PLUGIN_MENU_ATTR = 'data-plugin-menu'

export type PluginMenuAction = 'open' | 'open-tab' | 'copy-link' | 'settings'

const LABELS: Record<PluginMenuAction, LocalizedText> = {
  open: bothOf(pluginMenuCopy, 'open'),
  'open-tab': bothOf(pluginMenuCopy, 'openTab'),
  'copy-link': bothOf(pluginMenuCopy, 'copyLink'),
  settings: bothOf(pluginMenuCopy, 'settings'),
}

export const NO_PLUGIN_SETTINGS = (): string => copyOf(pluginMenuCopy).noSettings

export function pluginMenuModel(hasSettings: boolean | null): MenuEntry<PluginMenuAction>[][] {
  const entry = (action: PluginMenuAction, disabled: string | null = null) =>
    menuEntry(action, localized(LABELS[action]), disabled)
  return [
    [entry('open'), entry('open-tab')],
    [entry('copy-link')],
    [entry('settings', hasSettings === false ? NO_PLUGIN_SETTINGS() : null)],
  ]
}

export type FilesMenuAction = 'open' | 'open-panel' | 'open-tab' | 'copy-link'

export function filesMenuModel(hasConversation: boolean): MenuEntry<FilesMenuAction>[][] {
  const entry = (action: FilesMenuAction, label: LocalizedText) => menuEntry(action, localized(label))
  return [
    [
      entry('open', LABELS.open),
      ...(hasConversation ? [entry('open-panel', bothOf(pluginMenuCopy, 'openPanel'))] : []),
      entry('open-tab', LABELS['open-tab']),
    ],
    [entry('copy-link', LABELS['copy-link'])],
  ]
}
