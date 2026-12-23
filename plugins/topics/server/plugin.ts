import { TOPICS_PLUGIN_ID } from '@dfs/contracts'
import type { PluginIdentity } from '@dfs/plugin-server/auth'
import { pluginName } from './copy/plugin.ts'

export const PLUGIN: PluginIdentity = { id: TOPICS_PLUGIN_ID, name: pluginName }
