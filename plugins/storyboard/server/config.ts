import { homedir } from 'node:os'
import path from 'node:path'
import {
  PLUGIN_CACHE_DIR_ENV,
  PLUGIN_DATA_DIR_ENV,
  PLUGIN_HOST_URL_ENV,
  ProjectId,
  parsePluginBase,
  STORYBOARD_PLUGIN_ID,
} from '@dfs/contracts'
import { projectIdOfRepo } from './project-files.ts'

type Env = Record<string, string | undefined>

export const HOME_DIR_NAME = '.dfs-console'

function consoleHome(env: Env) {
  return env.DFS_CONSOLE_HOME ? path.resolve(env.DFS_CONSOLE_HOME) : path.join(homedir(), HOME_DIR_NAME)
}

export function dataDirFrom(env: Env) {
  const given = env[PLUGIN_DATA_DIR_ENV]
  return given ? path.resolve(given) : path.join(consoleHome(env), 'data', STORYBOARD_PLUGIN_ID)
}

export function hostUrlFrom(env: Env) {
  const given = env[PLUGIN_HOST_URL_ENV]
  return given ? given.replace(/\/+$/, '') : null
}

export function projectIdFrom(base: string, repoDir: string): string | null {
  const fromBase = parsePluginBase(base)?.projectId ?? null
  const id = fromBase ?? projectIdOfRepo(repoDir)
  return id && ProjectId.safeParse(id).success ? id : null
}

export function cacheDirFrom(env: Env) {
  const given = env[PLUGIN_CACHE_DIR_ENV]
  return given ? path.resolve(given) : path.join(consoleHome(env), 'cache', STORYBOARD_PLUGIN_ID)
}
