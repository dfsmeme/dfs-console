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
import { join, resolve } from 'node:path'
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

function linkTarget(path: string) {
  try {
    return lstatSync(path).isSymbolicLink() ? readlinkSync(path) : undefined
  } catch {
    return null
  }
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

function sameTarget(current: string, target: string) {
  if (current === target) return true
  if (!isWindows()) return false
  const clean = (path: string) => resolve(path.replace(/^\\\\\?\\/, '')).toLowerCase()
  return clean(current) === clean(target)
}

export function prepareCodexHome(dir: string, shared: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  if (resolve(shared) === resolve(dir)) throw new Error(copyOf(codexHomeCopy).ownHome)
  const sharedEntries = new Set<string>()
  if (existsSync(shared)) {
    for (const name of readdirSync(shared)) {
      if (isPrivateCodexEntry(name)) continue
      sharedEntries.add(name)
      const path = join(dir, name)
      const target = join(shared, name)
      const current = linkTarget(path)
      if (current !== null && current !== undefined && sameTarget(current, target)) continue
      if (current === null) {
        linkShared(target, path)
        continue
      }
      if (current === undefined) continue
      rmSync(path, { force: true })
      linkShared(target, path)
    }
  }
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    const current = linkTarget(path)
    if (PRIVATE_ENTRIES.has(name)) rmSync(path, { force: true, recursive: true })
    else if (typeof current === 'string' && !sharedEntries.has(name)) rmSync(path, { force: true })
  }
  return dir
}
