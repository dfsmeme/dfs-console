import { SHOTLIST_PLUGIN_ID } from '@dfs/contracts'
import type { PluginIdentity } from '@dfs/plugin-server/auth'
import { pluginName } from './copy/plugin.ts'

export const PLUGIN: PluginIdentity = { id: SHOTLIST_PLUGIN_ID, name: pluginName }
