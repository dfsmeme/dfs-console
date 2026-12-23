import { PLUGIN_PROJECT_QUERY, type ViewParams, type WorkspaceShortcut } from '@dfs/contracts'
import type { PluginStatus } from '../../../shared/api'

type WorkflowPlugin = Pick<PluginStatus, 'pluginId' | 'scope' | 'panel' | 'icon' | 'workspace'>

export interface WorkflowEntry<Plugin extends WorkflowPlugin = PluginStatus> {
  key: string
  plugin: Plugin
  shortcut: WorkspaceShortcut
  params: ViewParams
}

export function workflowEntries<Plugin extends WorkflowPlugin>(
  plugins: readonly Plugin[],
  projectId: string,
): WorkflowEntry<Plugin>[] {
  return plugins
    .filter((plugin) => plugin.panel)
    .flatMap((plugin) =>
      (plugin.workspace?.shortcuts ?? []).map((shortcut) => ({
        key: `${plugin.pluginId}:${shortcut.order}`,
        plugin,
        shortcut,
        params: plugin.scope === 'global' ? { ...shortcut.params, [PLUGIN_PROJECT_QUERY]: projectId } : shortcut.params,
      })),
    )
    .sort((a, b) => a.shortcut.order - b.shortcut.order)
}

export function showsWorkflow(
  { plugin, shortcut }: { plugin: Pick<PluginStatus, 'pluginId'>; shortcut: Pick<WorkspaceShortcut, 'params'> },
  tab: string | null,
  params: ViewParams | null,
) {
  if (tab !== plugin.pluginId || !params) return false
  return Object.entries(shortcut.params).every(([key, value]) => params[key] === value)
}
