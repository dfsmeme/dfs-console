import type { FileKind } from '@dfs/contracts'
import type { DirMarks, FileEntry, FileListResponse } from '../../../../shared/project-files'

export type FileSort = 'name' | 'mtime' | 'size'
export type KindFilter = FileKind | 'all'

export const EXPANDED_KEY = 'dfs-files-expanded'
const EXPANDED_PROJECTS = 30
const EXPANDED_DIRS = 200

export type DirState =
  | { kind: 'loading' }
  | { kind: 'failed'; error: string }
  | { kind: 'ready'; list: FileListResponse }

export type TreeRow =
  | { kind: 'entry'; entry: FileEntry; depth: number; open: boolean; count: number }
  | { kind: 'loading'; dir: string; depth: number }
  | { kind: 'failed'; dir: string; depth: number; error: string }
  | { kind: 'hidden'; dir: string; depth: number; names: string[] }
  | { kind: 'more'; dir: string; depth: number; rest: number }
  | { kind: 'empty'; dir: string; depth: number }

export interface TreeInput {
  dirs: ReadonlyMap<string, DirState>
  expanded: ReadonlySet<string>
  showHidden: ReadonlySet<string>
  sort: FileSort
  filter: KindFilter
  marks: DirMarks
  writing: ReadonlySet<string>
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export function sortEntries(entries: readonly FileEntry[], sort: FileSort) {
  return [...entries].sort((a, b) => {
    const aDir = a.kind === 'dir' ? 0 : 1
    const bDir = b.kind === 'dir' ? 0 : 1
    if (aDir !== bDir) return aDir - bDir
    if (sort === 'mtime' && a.mtimeMs !== b.mtimeMs) return b.mtimeMs - a.mtimeMs
    if (sort === 'size' && a.size !== b.size) return b.size - a.size
    return collator.compare(a.name, b.name)
  })
}

export function markCount(marks: DirMarks, dir: string) {
  const counts = marks[dir]
  return counts ? counts.added + counts.modified : 0
}

export function entryMark(entry: FileEntry, writing: ReadonlySet<string>) {
  if (writing.has(entry.path)) return 'writing'
  return entry.mark
}

function matchesFilter(entry: FileEntry, filter: KindFilter) {
  return filter === 'all' || entry.kind === 'dir' || entry.type === filter
}

export function treeRows(input: TreeInput, dir = '', depth = 0): TreeRow[] {
  const state = input.dirs.get(dir)
  if (!state || state.kind === 'loading') return [{ kind: 'loading', dir, depth }]
  if (state.kind === 'failed') return [{ kind: 'failed', dir, depth, error: state.error }]
  const rows: TreeRow[] = []
  const entries = sortEntries(state.list.entries, input.sort).filter((entry) => matchesFilter(entry, input.filter))
  const shown = input.showHidden.has(dir) ? entries : entries.filter((entry) => !entry.hidden)
  const hidden = entries.filter((entry) => entry.hidden)
  for (const entry of shown) {
    const isDir = entry.kind === 'dir'
    const open = isDir && input.expanded.has(entry.path)
    rows.push({ kind: 'entry', entry, depth, open, count: isDir ? markCount(input.marks, entry.path) : 0 })
    if (open) rows.push(...treeRows(input, entry.path, depth + 1))
  }
  if (hidden.length && !input.showHidden.has(dir))
    rows.push({ kind: 'hidden', dir, depth, names: hidden.map((entry) => entry.name) })
  if (state.list.truncated) rows.push({ kind: 'more', dir, depth, rest: state.list.total - state.list.entries.length })
  if (!rows.length) rows.push({ kind: 'empty', dir, depth })
  return rows
}

export function rowKey(row: TreeRow) {
  return row.kind === 'entry' ? `e:${row.entry.path}` : `${row.kind}:${row.dir}`
}

type ExpandedMemory = Record<string, string[]>

function readMemory(): ExpandedMemory {
  try {
    const parsed = JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '{}') as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as ExpandedMemory) : {}
  } catch {
    return {}
  }
}

export function readExpanded(projectId: string): string[] {
  const dirs = readMemory()[projectId]
  return Array.isArray(dirs) ? dirs.filter((dir): dir is string => typeof dir === 'string') : []
}

export function writeExpanded(projectId: string, dirs: readonly string[]) {
  try {
    const memory = readMemory()
    delete memory[projectId]
    const next: ExpandedMemory = { [projectId]: dirs.slice(-EXPANDED_DIRS) }
    for (const [key, value] of Object.entries(memory).slice(0, EXPANDED_PROJECTS - 1)) next[key] = value
    localStorage.setItem(EXPANDED_KEY, JSON.stringify(next))
  } catch {}
}

export function ancestorDirs(path: string) {
  const dirs: string[] = []
  let index = path.indexOf('/')
  while (index >= 0) {
    dirs.push(path.slice(0, index))
    index = path.indexOf('/', index + 1)
  }
  return dirs
}

export function totalMarks(marks: DirMarks) {
  return markCount(marks, '')
}
