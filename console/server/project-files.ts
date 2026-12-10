import { type Dirent, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, posix, relative, resolve, sep } from 'node:path'
import { copyOf } from '@dfs/contracts'
import type { LocatedFile } from '../shared/api.ts'
import { rawFileType } from '../shared/raw-files.ts'
import { projectFilesCopy } from './copy/project-files.ts'
import { expandHome } from './paths.ts'
import { isInside } from './projects.ts'

export const LOCATE_SCAN_LIMIT = 20_000
const SKIPPED_DIRS = new Set(['node_modules'])

function kindOf(path: string): 'file' | 'dir' | null {
  try {
    const stat = statSync(path)
    return stat.isDirectory() ? 'dir' : stat.isFile() ? 'file' : null
  } catch {
    return null
  }
}

function real(path: string) {
  try {
    return realpathSync(path)
  } catch {
    return resolve(path)
  }
}

function toPosix(path: string) {
  return sep === '/' ? path : path.split(sep).join('/')
}

function entriesOf(dir: string): Dirent[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}

export function findBySuffix(root: string, suffix: string, limit = LOCATE_SCAN_LIMIT) {
  const found: string[] = []
  const queue = ['']
  let seen = 0
  while (queue.length && seen < limit && found.length < 2) {
    const dir = queue.shift() as string
    for (const entry of entriesOf(join(root, dir))) {
      seen += 1
      if (seen > limit) break
      const path = dir ? `${dir}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (!entry.name.startsWith('.') && !SKIPPED_DIRS.has(entry.name)) queue.push(path)
      } else if (entry.isFile() && (path === suffix || path.endsWith(`/${suffix}`))) {
        found.push(path)
      }
    }
  }
  return found.length === 1 ? (found[0] as string) : null
}

export function locateProjectFile(projectDir: string, input: string, home = homedir()): LocatedFile {
  const root = real(projectDir)
  const expanded = expandHome(input.trim(), home)
  const absolute = isAbsolute(expanded) ? resolve(expanded) : resolve(root, expanded)
  const target = real(absolute)
  if (!isInside(target, root)) return { state: 'outside', path: absolute }
  const path = toPosix(relative(root, target))
  const kind = path ? kindOf(target) : 'dir'
  if (kind) return { state: kind, path }
  const wanted = posix.normalize(toPosix(expanded)).replace(/^\.\//, '')
  if (!isAbsolute(expanded) && wanted && !wanted.startsWith('../')) {
    const guess = findBySuffix(root, wanted)
    if (guess) return { state: 'file', path: guess }
  }
  return { state: 'missing', path }
}

export type RawProjectFile =
  | { ok: true; file: string; size: number; type: string }
  | { ok: false; status: 404 | 415; error: string }

export function rawProjectFile(projectDir: string, input: string): RawProjectFile {
  const root = real(projectDir)
  const target = real(resolve(root, input))
  const missing = { ok: false, status: 404, error: copyOf(projectFilesCopy).notFound } as const
  if (isAbsolute(input) || !isInside(target, root) || target === root) return missing
  const type = rawFileType(target)
  if (!type) return { ok: false, status: 415, error: copyOf(projectFilesCopy).cantOpen }
  try {
    const stat = statSync(target)
    return stat.isFile() ? { ok: true, file: target, size: stat.size, type } : missing
  } catch {
    return missing
  }
}

export function byteRange(header: string | undefined, size: number) {
  const match = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null
  if (!match || (!match[1] && !match[2])) return null
  if (!match[1]) {
    const suffix = Math.min(Number(match[2]), size)
    return suffix > 0 ? { start: size - suffix, end: size - 1 } : 'invalid'
  }
  const start = Number(match[1])
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start < size && start <= end ? { start, end } : 'invalid'
}
