import { accessSync, constants, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { tildePath } from '../shared/home-path.ts'
import { pathsCopy } from './copy/paths.ts'

export function expandHome(path: string, home = homedir()) {
  if (path === '~') return home
  if (path.startsWith('~/')) return join(home, path.slice(2))
  return path
}

export const NOT_ABSOLUTE = (): string => copyOf(pathsCopy).notAbsolute

export function absolutePath(input: string, home = homedir()) {
  const expanded = expandHome(input.trim(), home)
  return isAbsolute(expanded) ? resolve(expanded) : null
}

export function dirProblem(dir: string, { writable = false, home = homedir() } = {}): string | null {
  const shown = tildePath(dir, home)
  try {
    if (!statSync(dir).isDirectory()) return copyOf(pathsCopy).notDir(shown)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return copyOf(pathsCopy).missing(shown)
    return copyOf(pathsCopy).unreadable(code ?? copyOf(pathsCopy).unknownReason, shown)
  }
  try {
    accessSync(dir, constants.R_OK | constants.X_OK)
    readdirSync(dir)
  } catch {
    return copyOf(pathsCopy).noRead(shown)
  }
  if (!writable) return null
  try {
    accessSync(dir, constants.W_OK)
  } catch {
    return copyOf(pathsCopy).noWrite(shown)
  }
  return null
}
