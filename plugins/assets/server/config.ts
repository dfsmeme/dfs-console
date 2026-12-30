import path from 'node:path'
import { ASSETS_PLUGIN_ID, type PluginStorage, readPluginStorage, storagePrefix } from '@dfs/contracts'
import { consoleHome, type Env } from '@dfs/plugin-server/config'

export function storageFrom(env: Env, storageArg: string | undefined): PluginStorage {
  const given = readPluginStorage(env)
  if (given) return given
  const dir = storageArg ? path.resolve(storageArg) : path.join(consoleHome(env), 'storage')
  return { config: { kind: 'local', dir, prefix: storagePrefix(ASSETS_PLUGIN_ID) }, moving: false }
}
