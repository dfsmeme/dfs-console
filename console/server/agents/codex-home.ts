import {
  chmodSync,
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join, posix, resolve, win32 } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { isWindows } from '@dfs/contracts/process'
import { codexHomeCopy } from '../copy/agents/codex-home.ts'

const PRIVATE_ENTRIES = new Set(['auth.json', 'auth.json.lock', 'auth.lock'])
const MODELS_CACHE = /^models_cache(\.[^.]+)?\.json$/

export function isPrivateCodexEntry(name: string) {
  return PRIVATE_ENTRIES.has(name) || MODELS_CACHE.test(name)
}

export function sharedCodexHome(configDir: string | null, env: Record<string, string | undefined>, home = homedir()) {
  return resolve(configDir || env.CODEX_HOME || join(home, '.codex'))
}

export interface LinkOps {
  isDirectory: (path: string) => boolean
  symlink: (target: string, path: string, type?: 'dir' | 'file' | 'junction') => void
  hardlink: (target: string, path: string) => void
  copy: (target: string, path: string) => void
}

const FS_LINKS: LinkOps = {
  isDirectory: (path) => {
    try {
      return statSync(path).isDirectory()
    } catch {
      return false
    }
  },
  symlink: (target, path, type) => symlinkSync(target, path, type),
  hardlink: (target, path) => linkSync(target, path),
  copy: (target, path) => copyFileSync(target, path),
}

export function linkShared(
  target: string,
  path: string,
  platform: NodeJS.Platform = process.platform,
  ops: LinkOps = FS_LINKS,
) {
  if (!isWindows(platform)) {
    ops.symlink(target, path)
    return
  }
  if (ops.isDirectory(target)) {
    ops.symlink(target, path, 'junction')
    return
  }
  try {
    ops.symlink(target, path, 'file')
    return
  } catch {}
  try {
    ops.hardlink(target, path)
  } catch {
    ops.copy(target, path)
  }
}

export function sameTarget(current: string, target: string, platform: NodeJS.Platform = process.platform) {
  if (current === target) return true
  if (!isWindows(platform)) return false
  const clean = (path: string) => win32.resolve(path.replace(/^\\\\\?\\/, '')).toLowerCase()
  return clean(current) === clean(target)
}

export const SHARED_CODEX_ENTRIES = [
  'config.toml',
  'AGENTS.md',
  'hooks.json',
  'skills',
  'plugins',
  'packages',
  'sessions',
  'archived_sessions',
] as const

const SHARED = new Set<string>(SHARED_CODEX_ENTRIES)
const SQLITE = /\.sqlite(?:-wal|-shm|-journal)?$/

export function isSharedCodexEntry(name: string) {
  return SHARED.has(name)
}

export interface HomeEntry {
  name: string
  link: string | undefined
  links: number
}

export function homeEntryAction(
  entry: HomeEntry,
  shared: string,
  sharedNames: ReadonlySet<string>,
  platform: NodeJS.Platform = process.platform,
): 'keep' | 'remove' | 'relink' {
  const { name, link } = entry
  if (PRIVATE_ENTRIES.has(name)) return 'remove'
  const path = isWindows(platform) ? win32 : posix
  if (SHARED.has(name) && sharedNames.has(name)) {
    if (link !== undefined) return sameTarget(link, path.join(shared, name), platform) ? 'keep' : 'relink'
    return 'relink'
  }
  if (link !== undefined) return 'remove'
  if (SQLITE.test(name)) return 'remove'
  if (entry.links > 1) return 'remove'
  return 'keep'
}

function entryOf(dir: string, name: string): HomeEntry | null {
  const path = join(dir, name)
  try {
    const stat = lstatSync(path)
    if (stat.isSymbolicLink()) return { name, link: readlinkSync(path), links: 1 }
    return { name, link: undefined, links: stat.isFile() ? stat.nlink : 1 }
  } catch {
    return null
  }
}

function remove(path: string, recursive = false) {
  try {
    rmSync(path, { force: true, recursive })
  } catch {}
}

export function prepareCodexHome(dir: string, shared: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  if (resolve(shared) === resolve(dir)) throw new Error(copyOf(codexHomeCopy).ownHome)
  const sharedNames = new Set<string>()
  if (existsSync(shared)) {
    for (const name of SHARED_CODEX_ENTRIES) if (existsSync(join(shared, name))) sharedNames.add(name)
  }
  const present = new Set<string>()
  for (const name of readdirSync(dir)) {
    const entry = entryOf(dir, name)
    if (!entry) continue
    const path = join(dir, name)
    const action = homeEntryAction(entry, shared, sharedNames)
    if (action === 'keep') {
      present.add(name)
      continue
    }
    if (action === 'remove') {
      remove(path, PRIVATE_ENTRIES.has(name) && entry.link === undefined)
      continue
    }
    if (entry.link === undefined && FS_LINKS.isDirectory(path)) {
      present.add(name)
      continue
    }
    remove(path)
  }
  for (const name of sharedNames) {
    if (present.has(name)) continue
    try {
      linkShared(join(shared, name), join(dir, name))
    } catch {}
  }
  return dir
}
