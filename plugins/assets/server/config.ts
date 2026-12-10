import { homedir } from 'node:os'
import path from 'node:path'
import {
  ASSETS_PLUGIN_ID,
  PLUGIN_CACHE_DIR_ENV,
  PLUGIN_DATA_DIR_ENV,
  PLUGIN_HOST_URL_ENV,
  type PluginStorage,
  readPluginStorage,
  storagePrefix,
} from '@dfs/contracts'

type Env = Record<string, string | undefined>

export const HOME_DIR_NAME = '.dfs-console'

function consoleHome(env: Env) {
  return env.DFS_CONSOLE_HOME ? path.resolve(env.DFS_CONSOLE_HOME) : path.join(homedir(), HOME_DIR_NAME)
}

export function dataDirFrom(env: Env) {
  const given = env[PLUGIN_DATA_DIR_ENV]
  return given ? path.resolve(given) : path.join(consoleHome(env), 'data', ASSETS_PLUGIN_ID)
}

export function cacheDirFrom(env: Env) {
  const given = env[PLUGIN_CACHE_DIR_ENV]
  return given ? path.resolve(given) : path.join(consoleHome(env), 'cache', ASSETS_PLUGIN_ID)
}

export function hostUrlFrom(env: Env) {
  const given = env[PLUGIN_HOST_URL_ENV]
  return given ? given.replace(/\/+$/, '') : null
}

export function storageFrom(env: Env, storageArg: string | undefined): PluginStorage {
  const given = readPluginStorage(env)
  if (given) return given
  const dir = storageArg ? path.resolve(storageArg) : path.join(consoleHome(env), 'storage')
  return { config: { kind: 'local', dir, prefix: storagePrefix(ASSETS_PLUGIN_ID) }, moving: false }
}
