import { randomBytes } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, posix, sep } from 'node:path'
import { bothOf, copyOf, localized } from '@dfs/contracts'
import type { UndoConflict } from '../../shared/api.ts'
import { undoCopy } from '../copy/checkpoints/undo.ts'
import type { IntervalKind } from './recorder.ts'
import { type Listing, type ShadowRepo, sameEntry, type TreeEntry } from './shadow-repo.ts'

export interface Segment {
  start: string
  end: string
  kind: IntervalKind
  paths: string[]
}

export interface UndoAction {
  path: string
  entry: TreeEntry | null
}

export interface UndoPlan {
  actions: UndoAction[]
  conflicts: UndoConflict[]
}

const TEXT_MODES = new Set(['100644', '100755'])
const BINARY_SNIFF_BYTES = 8000
const EXCERPT_LINES = 3
const EXCERPT_WIDTH = 120

export const CONFLICT_REASONS = {
  edited: bothOf(undoCopy, 'changedAgain'),
  removedLines: bothOf(undoCopy, 'lineDeleted'),
  deleted: bothOf(undoCopy, 'fileDeleted'),
  recreated: bothOf(undoCopy, 'fileReappeared'),
  editedNew: bothOf(undoCopy, 'newFileChanged'),
  binary: bothOf(undoCopy, 'binaryChanged'),
}

type MergeResult = { entry: TreeEntry | null } | { conflicts: UndoConflict[] }

function isBinary(data: Buffer) {
  return data.subarray(0, BINARY_SNIFF_BYTES).includes(0)
}

function clipLine(line: string) {
  return line.length > EXCERPT_WIDTH ? `${line.slice(0, EXCERPT_WIDTH)}…` : line
}

function dedent(lines: string[]) {
  const indents = lines.filter((line) => line.trim()).map((line) => line.length - line.trimStart().length)
  const shared = indents.length ? Math.min(...indents) : 0
  return lines.map((line) => line.slice(shared))
}

function findSequence(lines: string[], section: string[], from: number) {
  if (!section.length) return -1
  for (let at = from; at + section.length <= lines.length; at++) {
    if (section.every((line, offset) => lines[at + offset] === line)) return at
  }
  return -1
}

export function locateConflicts(path: string, current: string, merged: string): UndoConflict[] {
  const ours = current.split('\n')
  const lines = merged.split('\n')
  const conflicts: UndoConflict[] = []
  let cursor = 0
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('<<<<<<< current')) {
      if (ours[cursor] === lines[i]) cursor++
      continue
    }
    const section: string[] = []
    i++
    while (i < lines.length && lines[i] !== '=======' && !lines[i].startsWith('||||||| ')) section.push(lines[i++])
    while (i < lines.length && !lines[i].startsWith('>>>>>>> before')) i++
    const found = findSequence(ours, section, cursor)
    const at = found < 0 ? cursor : found
    if (section.length) {
      const excerpt = dedent(section.slice(0, EXCERPT_LINES)).map(clipLine)
      if (section.length > EXCERPT_LINES) excerpt.push('…')
      conflicts.push({
        path,
        reason: localized(CONFLICT_REASONS.edited),
        lines: { start: at + 1, end: at + section.length },
        excerpt: excerpt.join('\n'),
      })
    } else {
      const line = Math.max(at, 1)
      conflicts.push({
        path,
        reason: localized(CONFLICT_REASONS.removedLines),
        lines: { start: line, end: line },
        excerpt: null,
      })
    }
    cursor = at + section.length
  }
  return conflicts.length
    ? conflicts
    : [{ path, reason: localized(CONFLICT_REASONS.edited), lines: null, excerpt: null } satisfies UndoConflict]
}

function wholeFile(path: string, reason: string): MergeResult {
  return { conflicts: [{ path, reason, lines: null, excerpt: null }] }
}

async function merge3(
  repo: ShadowRepo,
  path: string,
  ours: TreeEntry | null,
  base: TreeEntry | null,
  theirs: TreeEntry | null,
): Promise<MergeResult> {
  if (sameEntry(ours, base)) return { entry: theirs }
  if (sameEntry(theirs, base)) return { entry: ours }
  if (sameEntry(ours, theirs)) return { entry: ours }
  if (!ours) return wholeFile(path, localized(CONFLICT_REASONS.deleted))
  if (!base) return wholeFile(path, localized(CONFLICT_REASONS.recreated))
  if (!theirs) return wholeFile(path, localized(CONFLICT_REASONS.editedNew))
  if (![ours, base, theirs].every((entry) => TEXT_MODES.has(entry.mode))) {
    return wholeFile(path, localized(CONFLICT_REASONS.binary))
  }
  const [current, ...rest] = await Promise.all([ours, base, theirs].map((entry) => repo.readBlob(entry.oid)))
  if ([current, ...rest].some(isBinary)) return wholeFile(path, localized(CONFLICT_REASONS.binary))
  const merged = await repo.mergeBlobs(ours.oid, base.oid, theirs.oid)
  const mode = ours.mode === base.mode ? theirs.mode : ours.mode
  if (merged.conflicts === 0) return { entry: { mode, oid: merged.oid } }
  const text = (await repo.readBlob(merged.oid)).toString('utf8')
  return { conflicts: locateConflicts(path, current.toString('utf8'), text) }
}

export async function planUndo(
  repo: ShadowRepo,
  checkpoint: { before: string; after: string; segments: Segment[] },
  nowTree: string,
): Promise<UndoPlan> {
  const agentSegments = checkpoint.segments
    .filter((segment) => segment.kind === 'agent')
    .map((segment) => ({ ...segment, touched: new Set(segment.paths) }))
  const ownerPaths = new Set(checkpoint.segments.filter((segment) => segment.kind === 'owner').flatMap((s) => s.paths))
  const paths = [...new Set(agentSegments.flatMap((segment) => segment.paths))].sort()
  const now = await repo.listing(nowTree)
  const after = await repo.listing(checkpoint.after)
  const before = await repo.listing(checkpoint.before)
  const listings = new Map<string, Listing>()
  const listingOf = async (commit: string) => {
    let listing = listings.get(commit)
    if (!listing) {
      listing = await repo.listing(commit)
      listings.set(commit, listing)
    }
    return listing
  }
  const actions: UndoAction[] = []
  const conflicts: UndoConflict[] = []
  for (const path of paths) {
    const current = now.get(path) ?? null
    let target: TreeEntry | null
    if (!ownerPaths.has(path) && sameEntry(current, after.get(path))) {
      target = before.get(path) ?? null
    } else {
      let value = current
      let blocked = false
      for (const segment of [...agentSegments].reverse()) {
        if (!segment.touched.has(path)) continue
        const base = (await listingOf(segment.end)).get(path) ?? null
        const theirs = (await listingOf(segment.start)).get(path) ?? null
        const merged = await merge3(repo, path, value, base, theirs)
        if ('conflicts' in merged) {
          conflicts.push(...merged.conflicts)
          blocked = true
          break
        }
        value = merged.entry
      }
      if (blocked) continue
      target = value
    }
    if (!sameEntry(target, current)) actions.push({ path, entry: target })
  }
  return { actions, conflicts }
}

function insideRoot(root: string, path: string) {
  return path === root || path.startsWith(`${root}${sep}`)
}

function existingAncestor(path: string) {
  let dir = path
  while (!existsSync(dir)) dir = dirname(dir)
  return realpathSync(dir)
}

function fileMode(entry: TreeEntry, existing: number | null) {
  const executable = entry.mode === '100755'
  if (existing === null) return executable ? 0o755 : 0o644
  const bits = existing & 0o777
  return executable ? bits | ((bits & 0o444) >> 2) : bits & ~0o111
}

async function pruneEmptyDirs(repo: ShadowRepo, workTree: string, before: string, path: string) {
  let dir = posix.dirname(path)
  while (dir !== '.' && dir !== '/') {
    if (await repo.hasDirectory(before, dir)) return
    try {
      rmdirSync(join(workTree, dir))
    } catch {
      return
    }
    dir = posix.dirname(dir)
  }
}

export async function applyUndo(repo: ShadowRepo, workTree: string, before: string, actions: UndoAction[]) {
  const root = realpathSync(workTree)
  const targets = actions.map((action) => {
    const target = join(workTree, action.path)
    if (!insideRoot(root, existingAncestor(dirname(target)))) {
      throw new Error(copyOf(undoCopy).outsideProject(action.path))
    }
    const stat = lstatSync(target, { throwIfNoEntry: false }) ?? null
    if (stat?.isDirectory()) throw new Error(copyOf(undoCopy).nowDir(action.path))
    return { action, target, stat }
  })
  for (const { action, target, stat } of targets) {
    if (!action.entry) {
      if (stat) rmSync(target, { force: true })
      await pruneEmptyDirs(repo, workTree, before, action.path)
      continue
    }
    const data = await repo.readBlob(action.entry.oid)
    mkdirSync(dirname(target), { recursive: true })
    if (action.entry.mode === '120000') {
      if (stat) rmSync(target, { force: true })
      symlinkSync(data.toString('utf8'), target)
      continue
    }
    const mode = fileMode(action.entry, stat?.isFile() ? stat.mode : null)
    const temp = join(dirname(target), `.${basename(target)}.dfs-undo-${randomBytes(4).toString('hex')}`)
    writeFileSync(temp, data, { mode })
    chmodSync(temp, mode)
    renameSync(temp, target)
  }
}
