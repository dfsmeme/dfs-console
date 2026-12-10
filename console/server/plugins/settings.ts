import type { PluginSettingValues } from '@dfs/contracts'
import { pluginSectionId } from '../../shared/plugin-sections.ts'
import type { Settings } from '../settings.ts'
import type { PluginHost } from './host.ts'
import type { LoadedPlugin } from './manifests.ts'

export function pluginSettingKey(pluginId: string, name: string) {
  return `plugins.${pluginId}.${name}`
}

export function pluginSettingValues(settings: Settings, plugin: LoadedPlugin): PluginSettingValues {
  const values: PluginSettingValues = {}
  for (const { name } of plugin.manifest.settings)
    values[name] = settings.get(pluginSettingKey(plugin.manifest.id, name))
  return values
}

const SCOPE_ORDER = { project: 0, global: 1 } as const

export function sidebarOrder(plugins: readonly LoadedPlugin[]) {
  return [...plugins].sort((a, b) => SCOPE_ORDER[a.manifest.scope] - SCOPE_ORDER[b.manifest.scope])
}

export function definePluginSettings(settings: Settings, host: PluginHost) {
  for (const plugin of sidebarOrder(host.plugins)) {
    const { manifest, settingsProblem } = plugin
    if (!settingsProblem && manifest.settings.length === 0) continue
    const section = pluginSectionId(manifest.id)
    settings.defineSection({
      id: section,
      title: manifest.name,
      problem: settingsProblem ?? null,
      icon: manifest.icon ?? null,
    })
    settings.define(
      ...manifest.settings.map((declaration) => ({
        key: pluginSettingKey(manifest.id, declaration.name),
        section,
        label: declaration.label,
        description: declaration.description,
        group: declaration.group,
        input: declaration.input,
        defaultValue: declaration.default,
        applies: declaration.applies,
        restart:
          declaration.applies === 'restart'
            ? {
                pending: () => host.pendingRestarts(manifest.id, declaration.name),
                run: () => host.restartOutdated(manifest.id),
              }
            : undefined,
      })),
    )
  }
}

export function wirePluginSettings(settings: Settings, host: PluginHost) {
  for (const { manifest } of host.plugins) {
    const keys = manifest.settings.map((declaration) => pluginSettingKey(manifest.id, declaration.name))
    for (const key of keys) settings.onChange(key, () => host.applySettings(manifest.id))
    const restartKeys = manifest.settings
      .filter((declaration) => declaration.applies === 'restart')
      .map((declaration) => pluginSettingKey(manifest.id, declaration.name))
    if (restartKeys.length === 0) continue
    host.onChange((status) => {
      if (status.pluginId !== manifest.id) return
      for (const key of restartKeys) settings.refresh(key)
    })
  }
}
