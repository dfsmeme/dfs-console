import { mkdirSync, mkdtempSync } from 'node:fs'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import { bothOf, comma, copyOf, type LocalizedText } from '@dfs/contracts'
import { DESKTOP_ENV, type IdleReason, maintenanceBlockText } from '@dfs/contracts/desktop'
import { withPath } from '@dfs/contracts/process'
import { launchCopy } from './copy/launch.ts'

export type Edition = 'personal' | 'release'

export const EDITIONS: readonly Edition[] = ['personal', 'release']

export const EDITION_NAMES: Record<Edition, LocalizedText> = {
  personal: bothOf(launchCopy, 'personal'),
  release: bothOf(launchCopy, 'release'),
}

type Env = Record<string, string | undefined>

export interface DesktopManifest {
  version?: string
  dfs?: { edition?: string; updateFeed?: string; updateKeys?: string[] }
}

export interface ServerLayout {
  edition: Edition
  serverDir: string
  entry: string
}

export function editionOf(manifest: DesktopManifest): Edition {
  return manifest.dfs?.edition === 'release' ? 'release' : 'personal'
}

export function updateFeedOf(manifest: DesktopManifest, packaged: boolean, env: Env = {}) {
  if (process.env.DFS_BUILD_DEV_SHELL === '1' && !packaged) return env.DFS_DEV_UPDATE_FEED || null
  if (!packaged || editionOf(manifest) !== 'release') return null
  return manifest.dfs?.updateFeed || null
}

export function updateKeysOf(manifest: DesktopManifest, packaged: boolean, env: Env = {}) {
  if (process.env.DFS_BUILD_DEV_SHELL === '1' && !packaged)
    return (env.DFS_DEV_UPDATE_KEY ?? '').split(',').filter(Boolean)
  if (!packaged || editionOf(manifest) !== 'release') return []
  return (manifest.dfs?.updateKeys ?? []).filter((key) => typeof key === 'string' && key)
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

export function mergePath(...paths: (string | null | undefined)[]) {
  const seen = new Set<string>()
  for (const path of paths) {
    for (const entry of (path ?? '').split(delimiter)) if (entry) seen.add(entry)
  }
  return [...seen].join(delimiter)
}

export function appImageWindowLaunch(dataDir: string, exe: string, env: Env, args: string[]) {
  if (!env.APPIMAGE || !env.APPDIR || !basename(dirname(exe)).startsWith('appimage_extracted_')) return null
  const tmp = join(dataDir, 'run', 'appimage-window')
  if (dirname(dirname(env.APPDIR)) === tmp) return null

  mkdirSync(tmp, { recursive: true, mode: 0o700 })
  const dir = mkdtempSync(join(tmp, 'window-'))
  const run = `trap 'rmdir -- "$0"' EXIT
export DFS_APPIMAGE_TMPDIR="\${TMPDIR:-/tmp}"
TMPDIR="$0" APPIMAGE_EXTRACT_AND_RUN=1 "$@"`
  return { execPath: '/bin/sh', args: ['-c', run, dir, env.APPIMAGE, ...args] }
}

export const QUIT_FLAG = '--quit'
export const RESTORE_WINDOW_FLAG = '--dfs-restore-window'

export function isQuitRequest(argv: readonly string[]) {
  return argv.includes(QUIT_FLAG)
}

export interface ShellLock {
  requestSingleInstanceLock(): boolean
  releaseSingleInstanceLock(): void
}

export function takeShellLock(lock: ShellLock, argv: readonly string[]) {
  if (!lock.requestSingleInstanceLock()) return false
  if (!isQuitRequest(argv)) return true
  lock.releaseSingleInstanceLock()
  return false
}

export function ownedInstance(launchId: string, workspace: { launchId?: string; instanceId?: string }) {
  return launchId === workspace.launchId ? (workspace.instanceId ?? null) : null
}

export function serverEnv(env: Env, path: string): Env {
  return { ...withPath(env, path), ELECTRON_RUN_AS_NODE: '1', [DESKTOP_ENV]: '1' }
}

const INSTALL_CLICK: readonly IdleReason[] = ['write', 'activity']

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

export function quitWarning(busy: Busy, uploads = 0) {
  const lines = [
    busy.running ? copyOf(launchCopy).quitBusy(busy.running) : null,
    uploads ? copyOf(launchCopy).quitUploads(uploads) : null,
  ].filter(Boolean)
  return lines.length ? lines.join('\n') : null
}

export function updateWarning(busy: Busy, work: readonly IdleReason[]) {
  const others = work.filter((reason) => !(reason === 'turn' && busy.running) && !INSTALL_CLICK.includes(reason))
  const lines = [
    ...(busy.running ? [copyOf(launchCopy).updateBusy(busy.running)] : []),
    ...others.map((reason) => maintenanceBlockText(reason)),
  ]
  return lines.length ? lines.join('\n') : null
}
