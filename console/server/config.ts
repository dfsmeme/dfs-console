import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { LegacyDirs } from './home.ts'

export interface ConsoleConfig {
  host: '127.0.0.1'
  port: number
  home: string
  dataDir: string
  cacheDir: string
  pluginDataDir: string
  legacy: LegacyDirs | null
  tailscaleAllowed: boolean
  pluginManifests: string[]
  repoDir: string
  dev: boolean
}

type Env = Record<string, string | undefined>

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))

export const HOME_DIR_NAME = '.dfs-console'
function homeFrom(env: Env) {
  return env.DFS_CONSOLE_HOME ? resolve(env.DFS_CONSOLE_HOME) : join(homedir(), HOME_DIR_NAME)
}

function legacyFrom(env: Env): LegacyDirs | null {
  if (env.DFS_CONSOLE_HOME) return null
  return {
    data: join(env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'dfs-console'),
    cache: join(env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'dfs-console'),
  }
}

function pluginManifestsFrom(env: Env) {
  const listed = env.DFS_CONSOLE_PLUGINS
  if (listed === undefined) return [join(repoRoot, 'plugins')]
  return listed
    .split(delimiter)
    .filter(Boolean)
    .map((path) => resolve(path))
}

export const DEV_ENV = 'DFS_CONSOLE_DEV'
const LEGACY_PLUGIN_DEV_ENV = 'DFS_CONSOLE_PLUGIN_DEV'

export function devModeFrom(env: Env) {
  return env[DEV_ENV] === '1' || env[LEGACY_PLUGIN_DEV_ENV] === '1'
}

export function loadConfig(env: Env = process.env): ConsoleConfig {
  const home = homeFrom(env)
  return {
    host: '127.0.0.1',
    port: Number(env.PORT ?? 9010),
    home,
    dataDir: home,
    cacheDir: join(home, 'cache'),
    pluginDataDir: join(home, 'data'),
    legacy: legacyFrom(env),
    tailscaleAllowed: env.DFS_CONSOLE_TAILSCALE !== 'off',
    pluginManifests: pluginManifestsFrom(env),
    repoDir: repoRoot,
    dev: devModeFrom(env),
  }
}
