import { delimiter, join, resolve } from 'node:path'
import { bothOf, comma, copyOf, type LocalizedText } from '@dfs/contracts'
import { DESKTOP_ENV } from '@dfs/contracts/desktop'
import { launchCopy } from './copy/launch.ts'

export type Edition = 'personal' | 'release'

export const EDITIONS: readonly Edition[] = ['personal', 'release']

export const EDITION_NAMES: Record<Edition, LocalizedText> = {
  personal: bothOf(launchCopy, 'personal'),
  release: bothOf(launchCopy, 'release'),
}

export const DEFAULT_PORT = 9010

export const LOCKED_EXIT_CODE = 3

type Env = Record<string, string | undefined>

export interface DesktopManifest {
  version?: string
  dfs?: { edition?: string; updateFeed?: string }
}

export interface ServerLayout {
  edition: Edition
  serverDir: string
  entry: string
}

export function editionOf(manifest: DesktopManifest): Edition {
  return manifest.dfs?.edition === 'release' ? 'release' : 'personal'
}

export function updateFeedOf(manifest: DesktopManifest, packaged: boolean) {
  if (!packaged || editionOf(manifest) !== 'release') return null
  return manifest.dfs?.updateFeed || null
}

export function serverEntry(edition: Edition) {
  return join('console', edition === 'release' ? 'dist-release' : 'dist-personal', 'server.js')
}

export function serverLayout(options: {
  packaged: boolean
  appPath: string
  resourcesPath: string
  manifest: DesktopManifest
}): ServerLayout {
  const edition = editionOf(options.manifest)
  const serverDir = options.packaged ? join(options.resourcesPath, 'server') : resolve(options.appPath, '..')
  return { edition, serverDir, entry: join(serverDir, serverEntry(edition)) }
}

export function dataDirOf(env: Env, home: string) {
  return env.DFS_CONSOLE_HOME ? resolve(env.DFS_CONSOLE_HOME) : join(home, '.dfs-console')
}

export function portOf(env: Env) {
  const port = Number(env.PORT ?? DEFAULT_PORT)
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : DEFAULT_PORT
}

const PATH_MARK = '__DFS_LOGIN_PATH__'

export function loginShellArgs() {
  return ['-ilc', `printf '%s%s%s' ${PATH_MARK} "$PATH" ${PATH_MARK}`]
}

export function parseLoginPath(output: string) {
  const start = output.indexOf(PATH_MARK)
  if (start < 0) return null
  const end = output.indexOf(PATH_MARK, start + PATH_MARK.length)
  if (end < 0) return null
  const path = output.slice(start + PATH_MARK.length, end).trim()
  return path || null
}

export function mergePath(...paths: (string | null | undefined)[]) {
  const seen = new Set<string>()
  for (const path of paths) {
    for (const entry of (path ?? '').split(delimiter)) if (entry) seen.add(entry)
  }
  return [...seen].join(delimiter)
}

export function serverEnv(env: Env, path: string): Env {
  return { ...env, PATH: path, ELECTRON_RUN_AS_NODE: '1', [DESKTOP_ENV]: '1' }
}

export interface Busy {
  running: number
  waiting: number
}

export function busyLabel(busy: Busy) {
  if (!busy.running && !busy.waiting) return copyOf(launchCopy).idle
  const parts = []
  if (busy.running) parts.push(copyOf(launchCopy).running(busy.running))
  if (busy.waiting) parts.push(copyOf(launchCopy).waiting(busy.waiting))
  return parts.join(comma())
}

export function quitWarning(busy: Busy) {
  if (!busy.running) return null
  return copyOf(launchCopy).quitBusy(busy.running)
}

export function crashMessage(code: number | null, signal: string | null, logFile: string) {
  const how = signal ? copyOf(launchCopy).bySignal(signal) : copyOf(launchCopy).exited(code)
  return copyOf(launchCopy).crashed(how, logFile)
}
