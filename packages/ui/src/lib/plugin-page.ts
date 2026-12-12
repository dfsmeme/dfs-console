import { type Bilingual, copyOf } from '@dfs/contracts'

export interface PluginNames {
  title: string
  noun: string
}

let page: { id: string; names: Bilingual<PluginNames> } | null = null

export function setPluginPage(id: string, names: Bilingual<PluginNames>) {
  page = { id, names }
}

export function pluginId() {
  return page?.id ?? 'plugin'
}

export function pluginNames(): PluginNames {
  return page ? copyOf(page.names) : { title: '', noun: '' }
}
