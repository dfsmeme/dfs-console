import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readlinkSync, rmSync, symlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { copyOf } from '@dfs/contracts'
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
      if (current === target) continue
      if (current === null) {
        symlinkSync(target, path)
        continue
      }
      if (current === undefined) continue
      rmSync(path, { force: true })
      symlinkSync(target, path)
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
