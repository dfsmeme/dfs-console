import { randomBytes } from 'node:crypto'
import { type Dirent, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { copyOf, expandHostHome, type HostPlatform, isAbsoluteHostPath, sameHostPath } from '@dfs/contracts'
import type {
  BrowseEntry,
  BrowsePlace,
  BrowseResponse,
  DirectoryCheckNote,
  DirectoryCheckResponse,
  DirectoryPurpose,
  MakeDirectoryResponse,
} from '../shared/api.ts'
import { tildePath } from '../shared/home-path.ts'
import { browseCopy } from './copy/browse.ts'
import { absolutePath, dirProblem, HOST_PLATFORM, NOT_ABSOLUTE } from './paths.ts'
import { containsHome, isVideoRepo } from './projects.ts'
import { formatBytes, freeSpace } from './storage.ts'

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

function statProblem(dir: string, home: string): string | null {
  try {
    if (!statSync(dir).isDirectory()) return copyOf(browseCopy).notDir(tildePath(dir, home))
    return null
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return copyOf(browseCopy).missing(tildePath(dir, home))
    return copyOf(browseCopy).unreadable(code ?? copyOf(browseCopy).unknownReason, tildePath(dir, home))
  }
}

export function browseDirectory(input: string, home = homedir(), platform = HOST_PLATFORM): BrowseResponse {
  const dir = absolutePath(input, home, platform)
  if (!dir) return { ok: false, error: NOT_ABSOLUTE(platform) }
  const problem = statProblem(dir, home)
  if (problem) return { ok: false, error: problem }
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
    platform,
    dir,
    video: isVideoRepo(dir),
    home: containsHome(dir, home),
    entries: listed,
    truncated: names.length > BROWSE_LIMIT,
  }
}

function isDir(path: string) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function xdgUserDirs(home: string) {
  const dirs: Record<string, string> = {}
  try {
    const text = readFileSync(join(home, '.config', 'user-dirs.dirs'), 'utf8')
    for (const line of text.split('\n')) {
      const match = /^XDG_([A-Z]+)_DIR="(.*)"$/.exec(line.trim())
      if (match?.[1] && match[2]) dirs[match[1]] = match[2].replace(/^\$HOME/, home)
    }
  } catch {}
  return dirs
}

function userPlaces(home: string, platform: NodeJS.Platform): BrowsePlace[] {
  const xdg = platform === 'linux' ? xdgUserDirs(home) : {}
  const candidates: [BrowsePlace['kind'], string[]][] = [
    ['desktop', [xdg.DESKTOP ?? '', join(home, 'Desktop'), join(home, 'OneDrive', 'Desktop')]],
    ['documents', [xdg.DOCUMENTS ?? '', join(home, 'Documents'), join(home, 'OneDrive', 'Documents')]],
    ['videos', [xdg.VIDEOS ?? '', join(home, platform === 'darwin' ? 'Movies' : 'Videos')]],
  ]
  const places: BrowsePlace[] = [{ kind: 'home', path: home }]
  for (const [kind, paths] of candidates) {
    const path = paths.find(
      (candidate) => candidate && !sameHostPath(candidate, home, HOST_PLATFORM) && isDir(candidate),
    )
    if (path) places.push({ kind, path })
  }
  return places
}

const MOUNT_PARENTS = ['/mnt/', '/media/', '/run/media/', '/Volumes/']

function linuxMounts() {
  try {
    return readFileSync('/proc/self/mounts', 'utf8')
      .split('\n')
      .map((line) => line.split(' ')[1]?.replace(/\\040/g, ' ') ?? '')
      .filter((mount) => MOUNT_PARENTS.some((parent) => mount.startsWith(parent)))
  } catch {
    return []
  }
}

function driveRoots(platform: NodeJS.Platform) {
  if (platform === 'win32') {
    const roots: string[] = []
    for (let code = 67; code <= 90; code++) {
      const root = `${String.fromCharCode(code)}:\\`
      if (existsSync(root)) roots.push(root)
    }
    return roots
  }
  const roots = ['/']
  if (platform === 'linux') roots.push(...linuxMounts())
  if (platform === 'darwin') {
    try {
      for (const name of readdirSync('/Volumes')) roots.push(join('/Volumes', name))
    } catch {}
  }
  return [...new Set(roots)].filter(isDir)
}

export function browsePlaces(home = homedir(), platform: NodeJS.Platform = process.platform): BrowsePlace[] {
  return [...userPlaces(home, platform), ...driveRoots(platform).map((path) => ({ kind: 'drive' as const, path }))]
}

function canWrite(dir: string) {
  const file = join(dir, `.dfs-write-test-${randomBytes(6).toString('hex')}`)
  try {
    writeFileSync(file, '')
    rmSync(file, { force: true })
    return true
  } catch {
    return false
  }
}

function nearestExisting(path: string) {
  let current = path
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) return current
    current = parent
  }
  return current
}

const CREATES: DirectoryPurpose[] = ['storage', 'projects', 'write']

export interface CheckContext {
  home?: string
  platform?: HostPlatform
  storageProblem?: (dir: string) => string | null
}

export function checkDirectory(input: string, purpose: DirectoryPurpose, context: CheckContext = {}) {
  const home = context.home ?? homedir()
  const platform = context.platform ?? HOST_PLATFORM
  const path = absolutePath(input, home, platform)
  if (!path) return { ok: false, error: NOT_ABSOLUTE(platform) } satisfies DirectoryCheckResponse
  const copy = copyOf(browseCopy)
  const notes: DirectoryCheckNote[] = []
  const exists = existsSync(path)
  const writes = CREATES.includes(purpose)
  if (!exists) {
    if (!writes) notes.push({ tone: 'error', text: copy.missing(tildePath(path, home)) })
    else {
      notes.push({ tone: 'info', text: copy.willCreate })
      const parent = nearestExisting(path)
      if (!isDir(parent) || !canWrite(parent)) notes.push({ tone: 'error', text: copy.notWritable })
    }
  } else {
    const problem = statProblem(path, home) ?? dirProblem(path, { home })
    if (problem) notes.push({ tone: 'error', text: problem })
    else {
      if (writes)
        notes.push(canWrite(path) ? { tone: 'ok', text: copy.writable } : { tone: 'error', text: copy.notWritable })
      const count = readEntries(path, home)
      if (Array.isArray(count) && purpose !== 'project') {
        notes.push({ tone: 'info', text: count.length === 0 ? copy.empty : copy.items(count.length) })
      }
      const video = isVideoRepo(path)
      if (purpose === 'project') {
        if (containsHome(path, home)) notes.push({ tone: 'error', text: copy.containsHome })
        else notes.push(video ? { tone: 'ok', text: copy.videoRepo } : { tone: 'info', text: copy.notVideo })
      } else if (video && purpose !== 'storage') notes.push({ tone: 'info', text: copy.videoRepo })
    }
  }
  if (purpose === 'storage') {
    const problem = context.storageProblem?.(path)
    if (problem) notes.push({ tone: 'error', text: problem })
  }
  if (writes || purpose === 'storage') {
    const free = freeSpace(path)
    if (free !== null) notes.push({ tone: 'info', text: copy.free(formatBytes(free)) })
  }
  return {
    ok: true,
    path,
    exists,
    usable: !notes.some((note) => note.tone === 'error'),
    notes,
  } satisfies DirectoryCheckResponse
}

const BAD_NAME = /[\\/:*?"<>|]/

function hasControl(name: string) {
  return [...name].some((char) => (char.codePointAt(0) ?? 0) < 32)
}

export function makeDirectory(parentInput: string, name: string, home = homedir()): MakeDirectoryResponse {
  const parent = absolutePath(parentInput, home)
  if (!parent) return { ok: false, error: NOT_ABSOLUTE() }
  const trimmed = name.trim()
  if (
    !trimmed ||
    trimmed === '.' ||
    trimmed === '..' ||
    BAD_NAME.test(trimmed) ||
    hasControl(trimmed) ||
    /[. ]$/.test(trimmed)
  ) {
    return { ok: false, error: copyOf(browseCopy).badName }
  }
  const problem = statProblem(parent, home)
  if (problem) return { ok: false, error: problem }
  const path = join(parent, trimmed)
  if (existsSync(path)) return { ok: false, error: copyOf(browseCopy).exists(trimmed) }
  try {
    mkdirSync(path)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return { ok: false, error: copyOf(browseCopy).mkdirFailed(code ?? (error as Error).message) }
  }
  return { ok: true, path }
}

export function expandedStart(input: string | undefined, home: string) {
  if (!input) return home
  const expanded = expandHostHome(input.trim(), home, HOST_PLATFORM)
  return isAbsoluteHostPath(expanded, HOST_PLATFORM) ? nearestExisting(expanded) : home
}
