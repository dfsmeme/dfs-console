import { isIPv4 } from 'node:net'
import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SOURCE_BUILD } from '../shared/edition.ts'
import type { LegacyDirs } from './home.ts'

export interface ConsoleConfig {
  host: string
  isolated: boolean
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

export function testCodexHomeFrom(env: Env) {
  const path = env.DFS_CONSOLE_TEST_CODEX_HOME
  if (path === undefined) return undefined
  if (SOURCE_BUILD) return path
  console.warn('DFS_CONSOLE_TEST_CODEX_HOME is ignored in packaged builds')
  return undefined
}

export function testVideoUrlFrom(env: Env, fromSource = SOURCE_BUILD) {
  const raw = env.DFS_CONSOLE_TEST_VIDEO_URL
  if (raw === undefined) return null
  if (!fromSource) {
    console.warn('DFS_CONSOLE_TEST_VIDEO_URL is ignored in packaged builds')
    return null
  }
  const url = URL.parse(raw)
  if (url?.protocol !== 'http:' || url.hostname !== '127.0.0.1')
    throw new Error('DFS_CONSOLE_TEST_VIDEO_URL must be an http://127.0.0.1 address')
  return url.origin
}

export function devModeFrom(env: Env) {
  return env[DEV_ENV] === '1' || env[LEGACY_PLUGIN_DEV_ENV] === '1'
}

export function loadConfig(env: Env = process.env): ConsoleConfig {
  const home = homeFrom(env)
  const host = SOURCE_BUILD && process.platform === 'linux' ? env.DFS_CONSOLE_ISOLATED_HOST : undefined
  if (
    host !== undefined &&
    (env.DFS_CONSOLE_DEV !== '1' ||
      !isIPv4(host) ||
      !host.startsWith('127.') ||
      host === '127.0.0.1' ||
      !home.startsWith(`/tmp/dfs-isolated-${process.getuid?.()}/`) ||
      !home.endsWith('/data') ||
      env.HOME !== join(home, '..', 'home') ||
      env.DFS_CONSOLE_PROJECTS_DIR !== join(home, '..', 'projects') ||
      env.DFS_CONSOLE_TEST_CODEX_HOME !== undefined ||
      !Number.isInteger(Number(env.PORT)) ||
      Number(env.PORT) < 1024 ||
      Number(env.PORT) > 65535 ||
      env.DFS_CONSOLE_TAILSCALE !== 'off')
  ) {
    throw new Error('Invalid isolated console configuration')
  }
  return {
    host: host ?? '127.0.0.1',
    isolated: host !== undefined,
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
