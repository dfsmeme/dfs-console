import { type Dirent, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import type { BrowseEntry, BrowseResponse } from '../shared/api.ts'
import { browseCopy } from './copy/browse.ts'
import { extensionOf, isMediaExtension } from './probe.ts'

export const BROWSE_LIMIT = 1000
const COUNT_LIMIT = 5000

export function expandHome(input: string, home = homedir()) {
  const trimmed = input.trim()
  if (trimmed === '~') return home
  if (trimmed.startsWith('~/')) return path.join(home, trimmed.slice(2))
  return trimmed
}

function isDirectoryEntry(dir: string, entry: Dirent) {
  if (entry.isDirectory()) return true
  if (!entry.isSymbolicLink()) return false
  try {
    return statSync(path.join(dir, entry.name)).isDirectory()
  } catch {
    return false
  }
}

function countMedia(dir: string) {
  let count = 0
  let visited = 0
  const stack = [dir]
  while (stack.length) {
    const current = stack.pop() as string
    let entries: Dirent[]
    try {
      entries = readdirSync(current, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (++visited > COUNT_LIMIT) return { count, more: true }
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
      if (entry.isDirectory()) stack.push(path.join(current, entry.name))
      else if (entry.isFile() && isMediaExtension(extensionOf(entry.name))) count += 1
    }
  }
  return { count, more: false }
}

export function browseDirectory(input: string, home = homedir()): BrowseResponse {
  const expanded = expandHome(input || '~', home)
  if (!path.isAbsolute(expanded)) return { ok: false, error: copyOf(browseCopy).needAbsolute }
  const dir = path.resolve(expanded)
  try {
    if (!statSync(dir).isDirectory()) return { ok: false, error: copyOf(browseCopy).notDir(dir) }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return { ok: false, error: copyOf(browseCopy).dirMissing(dir) }
    return { ok: false, error: copyOf(browseCopy).dirReadFailed(code ?? copyOf(browseCopy).unknownReason, dir) }
  }
  let entries: Dirent[] = []
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'EACCES' && code !== 'EPERM') return { ok: false, error: copyOf(browseCopy).dirReadFailed(code, dir) }
  }
  const names = entries
    .filter((entry) => isDirectoryEntry(dir, entry))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))
  const listed: BrowseEntry[] = names.slice(0, BROWSE_LIMIT).map((name) => ({ name, path: path.join(dir, name) }))
  const parent = path.dirname(dir)
  const media = countMedia(dir)
  return {
    ok: true,
    dir,
    parent: parent === dir ? null : parent,
    home,
    entries: listed,
    truncated: names.length > BROWSE_LIMIT,
    media: media.count,
    more: media.more,
  }
}
