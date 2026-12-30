import { homedir } from 'node:os'
import path from 'node:path'
import { PLUGIN_CACHE_DIR_ENV, PLUGIN_DATA_DIR_ENV, PLUGIN_HOST_URL_ENV } from '@dfs/contracts'

export type Env = Record<string, string | undefined>

const HOME_DIR_NAME = '.dfs-console'

export function consoleHome(env: Env) {
  return env.DFS_CONSOLE_HOME ? path.resolve(env.DFS_CONSOLE_HOME) : path.join(homedir(), HOME_DIR_NAME)
}

export function dataDirFrom(env: Env, pluginId: string) {
  const given = env[PLUGIN_DATA_DIR_ENV]
  return given ? path.resolve(given) : path.join(consoleHome(env), 'data', pluginId)
}

export function hostUrlFrom(env: Env) {
  const given = env[PLUGIN_HOST_URL_ENV]
  return given ? given.replace(/\/+$/, '') : null
}

export function cacheDirFrom(env: Env, pluginId: string) {
  const given = env[PLUGIN_CACHE_DIR_ENV]
  return given ? path.resolve(given) : path.join(consoleHome(env), 'cache', pluginId)
}
