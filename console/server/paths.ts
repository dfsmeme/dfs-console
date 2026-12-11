import { accessSync, constants, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import {
  copyOf,
  expandHostHome,
  type HostPlatform,
  hostPlatform,
  notAbsolutePath,
  resolveHostPath,
} from '@dfs/contracts'
import { tildePath } from '../shared/home-path.ts'
import { pathsCopy } from './copy/paths.ts'

export const HOST_PLATFORM: HostPlatform = hostPlatform()

export function expandHome(path: string, home = homedir(), platform = HOST_PLATFORM) {
  return expandHostHome(path, home, platform)
}

export const NOT_ABSOLUTE = (platform = HOST_PLATFORM): string => notAbsolutePath(platform)

export function absolutePath(input: string, home = homedir(), platform = HOST_PLATFORM) {
  return resolveHostPath(input, home, platform)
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
