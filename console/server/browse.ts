import { type Dirent, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import type { BrowseEntry, BrowseResponse } from '../shared/api.ts'
import { tildePath } from '../shared/home-path.ts'
import { browseCopy } from './copy/browse.ts'
import { absolutePath, NOT_ABSOLUTE } from './paths.ts'
import { containsHome, isVideoRepo } from './projects.ts'

export const BROWSE_LIMIT = 1000

function isDirectoryEntry(dir: string, entry: Dirent) {
  if (entry.isDirectory()) return true
  if (!entry.isSymbolicLink()) return false
  try {
    return statSync(join(dir, entry.name)).isDirectory()
  } catch {
    return false
  }
}

function readEntries(dir: string, home: string): Dirent[] | string {
  try {
    return readdirSync(dir, { withFileTypes: true })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'EACCES' || code === 'EPERM') return []
    return copyOf(browseCopy).unreadable(code ?? copyOf(browseCopy).unknownReason, tildePath(dir, home))
  }
}

export function browseDirectory(input: string, home = homedir()): BrowseResponse {
  const dir = absolutePath(input, home)
  if (!dir) return { ok: false, error: NOT_ABSOLUTE() }
  try {
    if (!statSync(dir).isDirectory()) return { ok: false, error: copyOf(browseCopy).notDir(tildePath(dir, home)) }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR')
      return { ok: false, error: copyOf(browseCopy).missing(tildePath(dir, home)) }
    return {
      ok: false,
      error: copyOf(browseCopy).unreadable(code ?? copyOf(browseCopy).unknownReason, tildePath(dir, home)),
    }
  }
  const entries = readEntries(dir, home)
  if (typeof entries === 'string') return { ok: false, error: entries }
  const names = entries
    .filter((entry) => isDirectoryEntry(dir, entry))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))
  const listed = names.slice(0, BROWSE_LIMIT).map((name): BrowseEntry => {
    const path = join(dir, name)
    return { name, path, video: isVideoRepo(path), home: containsHome(path, home) }
  })
  return {
    ok: true,
    dir,
    video: isVideoRepo(dir),
    home: containsHome(dir, home),
    entries: listed,
    truncated: names.length > BROWSE_LIMIT,
  }
}
