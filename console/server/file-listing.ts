import { type Dirent, lstatSync, readdirSync, realpathSync, type Stats, statSync } from 'node:fs'
import { join, posix, resolve, win32 } from 'node:path'
import { fileKindOf, type HostPlatform, relPathSegments } from '@dfs/contracts'
import {
  type FileEntry,
  type FileListResponse,
  type FileMark,
  type FileSearchResponse,
  LIST_LIMIT,
  SCAN_LIMIT,
  SEARCH_LIMIT,
} from '../shared/project-files.ts'
import { HOST_PLATFORM } from './paths.ts'
import { isInside } from './projects.ts'

export const HIDDEN_DIRS = new Set(['node_modules'])
export const SCAN_SKIPPED = new Set(['.git', 'node_modules', '.cache'])
export const TRASH_DIR = '.dfs/trash'

const WIN_RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i

export function readableSegments(rel: string, platform: HostPlatform = HOST_PLATFORM): string[] | null {
  const segments = relPathSegments(rel, { colon: platform === 'posix' })
  if (!segments) return null
  if (platform === 'win32' && segments.some((segment) => WIN_RESERVED.test(segment) || /[. ]$/.test(segment)))
    return null
  return segments
}

export function hostPathOf(root: string, segments: readonly string[], platform: HostPlatform = HOST_PLATFORM) {
  return (platform === 'win32' ? win32 : posix).join(root, ...segments)
}

export function realRoot(dir: string) {
  try {
    return realpathSync(dir)
  } catch {
    return resolve(dir)
  }
}

export type ReadTarget = { ok: true; file: string; stat: Stats; rel: string } | { ok: false; reason: 'bad' | 'missing' }

export function readTarget(projectDir: string, rel: string, platform: HostPlatform = HOST_PLATFORM): ReadTarget {
  const segments = readableSegments(rel, platform)
  if (!segments) return { ok: false, reason: 'bad' }
  const root = realRoot(projectDir)
  let target: string
  try {
    target = realpathSync(hostPathOf(root, segments, platform))
  } catch {
    return { ok: false, reason: 'missing' }
  }
  if (!isInside(target, root, platform)) return { ok: false, reason: 'missing' }
  try {
    return { ok: true, file: target, stat: statSync(target), rel: segments.join('/') }
  } catch {
    return { ok: false, reason: 'missing' }
  }
}

export function isHiddenName(name: string) {
  return name.startsWith('.') || HIDDEN_DIRS.has(name)
}

export type MarkOf = (path: string, stat: Stats) => FileMark | null

function entryOf(root: string, dir: string, dirent: Dirent, markOf: MarkOf | null): FileEntry | null {
  const path = dir ? `${dir}/${dirent.name}` : dirent.name
  const full = join(root, path)
  let stat: Stats
  try {
    stat = lstatSync(full)
  } catch {
    return null
  }
  const link = stat.isSymbolicLink()
  let outside = false
  let target = stat
  if (link) {
    try {
      const real = realpathSync(full)
      outside = !isInside(real, root)
      target = statSync(full)
    } catch {
      outside = true
    }
  }
  const isDir = target.isDirectory()
  if (!isDir && !target.isFile() && !link) return null
  return {
    name: dirent.name,
    path,
    kind: link ? 'link' : isDir ? 'dir' : 'file',
    type: isDir || (link && outside) ? null : fileKindOf(dirent.name),
    size: isDir ? 0 : target.size,
    mtimeMs: Math.round(target.mtimeMs),
    hidden: isHiddenName(dirent.name),
    outside,
    mark: !isDir && !outside && markOf ? markOf(path, target) : null,
  }
}

function readEntries(full: string): Dirent[] | null {
  try {
    return readdirSync(full, { withFileTypes: true })
  } catch {
    return null
  }
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

export function compareEntries(a: Pick<FileEntry, 'name' | 'kind'>, b: Pick<FileEntry, 'name' | 'kind'>) {
  const aDir = a.kind === 'dir' ? 0 : 1
  const bDir = b.kind === 'dir' ? 0 : 1
  return aDir - bDir || collator.compare(a.name, b.name)
}

export type ListResult =
  | { ok: true; list: FileListResponse; dirMtime: number }
  | { ok: false; reason: 'bad' | 'missing' }

export function listDir(
  projectDir: string,
  dir: string,
  markOf: MarkOf | null,
  limit = LIST_LIMIT,
  platform: HostPlatform = HOST_PLATFORM,
): ListResult {
  const root = realRoot(projectDir)
  let full = root
  let rel = ''
  let dirMtime: number
  if (dir) {
    const target = readTarget(projectDir, dir, platform)
    if (!target.ok) return target
    if (!target.stat.isDirectory()) return { ok: false, reason: 'missing' }
    full = target.file
    rel = target.rel
    dirMtime = target.stat.mtimeMs
  } else {
    try {
      dirMtime = statSync(root).mtimeMs
    } catch {
      return { ok: false, reason: 'missing' }
    }
  }
  const dirents = readEntries(full)
  if (!dirents) return { ok: false, reason: 'missing' }
  dirents.sort((a, b) => collator.compare(a.name, b.name))
  const entries: FileEntry[] = []
  for (const dirent of dirents) {
    if (entries.length >= limit) break
    const entry = entryOf(root, rel, dirent, markOf)
    if (entry) entries.push(entry)
  }
  entries.sort(compareEntries)
  return {
    ok: true,
    list: { dir: rel, entries, total: dirents.length, truncated: dirents.length > limit },
    dirMtime: Math.round(dirMtime),
  }
}

export function statEntry(projectDir: string, rel: string, markOf: MarkOf | null): FileEntry | null {
  const target = readTarget(projectDir, rel)
  if (!target.ok || !rel) return null
  const root = realRoot(projectDir)
  const name = rel.slice(rel.lastIndexOf('/') + 1)
  const isDir = target.stat.isDirectory()
  return {
    name,
    path: target.rel,
    kind: isDir ? 'dir' : 'file',
    type: isDir ? null : fileKindOf(name),
    size: isDir ? 0 : target.stat.size,
    mtimeMs: Math.round(target.stat.mtimeMs),
    hidden: target.rel.split('/').some(isHiddenName),
    outside: !isInside(target.file, root),
    mark: !isDir && markOf ? markOf(target.rel, target.stat) : null,
  }
}

export interface WalkedFile {
  path: string
  stat: Stats
}

export function isScanSkipped(path: string) {
  if (path === TRASH_DIR || path.startsWith(`${TRASH_DIR}/`)) return true
  return path.split('/').some((segment) => SCAN_SKIPPED.has(segment))
}

export function walkProject(
  projectDir: string,
  visit: (file: WalkedFile) => boolean | undefined,
  limit = SCAN_LIMIT,
): { scanned: number; complete: boolean } {
  const root = realRoot(projectDir)
  const queue = ['']
  let scanned = 0
  while (queue.length) {
    const dir = queue.shift() as string
    const dirents = readEntries(dir ? join(root, dir) : root)
    if (!dirents) continue
    for (const dirent of dirents) {
      const path = dir ? `${dir}/${dirent.name}` : dirent.name
      if (isScanSkipped(path)) continue
      if (scanned >= limit) return { scanned, complete: false }
      scanned += 1
      if (dirent.isDirectory()) {
        queue.push(path)
        continue
      }
      if (!dirent.isFile()) continue
      let stat: Stats
      try {
        stat = statSync(join(root, path))
      } catch {
        continue
      }
      if (visit({ path, stat }) === false) return { scanned, complete: false }
    }
  }
  return { scanned, complete: true }
}

export function searchFiles(
  projectDir: string,
  query: string,
  type: string | null,
  markOf: MarkOf | null,
  markedOnly = false,
): FileSearchResponse {
  const needle = query.trim().toLowerCase()
  const entries: FileEntry[] = []
  const result = walkProject(projectDir, ({ path, stat }) => {
    const name = path.slice(path.lastIndexOf('/') + 1)
    if (needle && !name.toLowerCase().includes(needle)) return true
    const kind = fileKindOf(name)
    if (type && kind !== type) return true
    const mark = markOf ? markOf(path, stat) : null
    if (markedOnly && !mark) return true
    entries.push({
      name,
      path,
      kind: 'file',
      type: kind,
      size: stat.size,
      mtimeMs: Math.round(stat.mtimeMs),
      hidden: path.split('/').some(isHiddenName),
      outside: false,
      mark,
    })
    return entries.length < SEARCH_LIMIT
  })
  return { entries, scanned: result.scanned, complete: result.complete }
}

export function weakEtag(...parts: (string | number)[]) {
  return `W/"${parts.map((part) => (typeof part === 'number' ? Math.round(part).toString(36) : part)).join('-')}"`
}

export function etagMatches(header: string | undefined, etag: string) {
  if (!header) return false
  const bare = etag.replace(/^W\//, '')
  return header.split(',').some((value) => {
    const trimmed = value.trim()
    return trimmed === '*' || trimmed.replace(/^W\//, '') === bare
  })
}
