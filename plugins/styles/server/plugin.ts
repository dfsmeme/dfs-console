import type { PluginIdentity } from '@dfs/plugin-server/auth'
import { pluginName } from './copy/plugin.ts'

export const PLUGIN: PluginIdentity = { id: 'styles', name: pluginName }
