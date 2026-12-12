import { randomBytes } from 'node:crypto'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import type {
  CarryNote,
  CurationEntry,
  CurationKind,
  CurationRecord,
  DroppedEntry,
  MaterialChanges,
  RestoredFile,
} from '../shared/api.ts'
import { lineDiff } from '../shared/text-diff.ts'
import { curationAgentText } from './agent-text/curation.ts'
import { compareFiles, type MaterialRecord } from './history.ts'

export interface CurationState {
  originals: ReadonlyMap<string, MaterialRecord>
  materials: Map<string, MaterialRecord>
  sources: Record<string, string>
  reasons: Record<string, string>
}

export type PlainEntry = Omit<CurationEntry, 'id' | 'carry' | 'restored'>

export const MATERIAL_KEY = 'm:'
export const ORIGINAL_KEY = 'o:'

export function newEntryId() {
  return `ce_${randomBytes(4).toString('hex')}`
}

export function byPath(files: readonly MaterialRecord[]) {
  return new Map(files.map((file) => [file.path, file]))
}

function sourceOf(state: Pick<CurationState, 'originals' | 'sources'>, path: string) {
  const given = state.sources[path]
  if (given && state.originals.has(given)) return given
  return state.originals.has(path) ? path : null
}

export function entriesOf(state: Pick<CurationState, 'originals' | 'materials' | 'sources' | 'reasons'>) {
  const entries: PlainEntry[] = []
  const used = new Set<string>()
  for (const path of [...state.materials.keys()].sort()) {
    const file = state.materials.get(path) as MaterialRecord
    const source = sourceOf(state, path)
    const reason = state.reasons[`${MATERIAL_KEY}${path}`] ?? ''
    if (source) {
      used.add(source)
      if (source === path && state.originals.get(source)?.blob === file.blob) continue
      entries.push({ kind: 'edit', path, original: source, reason })
    } else entries.push({ kind: 'add', path, original: null, reason })
  }
  for (const original of [...state.originals.keys()].sort()) {
    if (state.materials.has(original) || used.has(original)) continue
    entries.push({
      kind: 'remove',
      path: null,
      original,
      reason: state.reasons[`${ORIGINAL_KEY}${original}`] ?? '',
    })
  }
  return entries
}

export function usedReasons(state: CurationState) {
  const kept: Record<string, string> = {}
  for (const entry of entriesOf(state)) {
    const key = entry.kind === 'remove' ? `${ORIGINAL_KEY}${entry.original}` : `${MATERIAL_KEY}${entry.path}`
    const reason = state.reasons[key]
    if (reason) kept[key] = reason
  }
  return kept
}

export function usedSources(state: CurationState) {
  const kept: Record<string, string> = {}
  for (const [path, source] of Object.entries(state.sources))
    if (state.materials.has(path) && state.originals.has(source)) kept[path] = source
  return kept
}

function sameEntry(
  a: Pick<PlainEntry, 'kind' | 'path' | 'original'>,
  b: Pick<PlainEntry, 'kind' | 'path' | 'original'>,
) {
  return a.kind === b.kind && a.path === b.path && a.original === b.original
}

export function recordFrom(
  entries: readonly PlainEntry[],
  previous: CurationRecord | null,
  base: number | null,
  why: ReadonlyMap<string, string> = new Map(),
): CurationRecord {
  const before = previous?.entries ?? []
  const carried = previous !== null
  const record: CurationRecord = {
    entries: entries.map((entry) => ({
      ...entry,
      id: newEntryId(),
      carry: carried ? (before.some((old) => sameEntry(old, entry)) ? 'kept' : 'new') : null,
    })),
    dropped: [],
    base,
    restored: [],
  }
  if (!carried) return record
  record.dropped = before
    .filter((old) => !entries.some((entry) => sameEntry(old, entry)))
    .map(
      (old): DroppedEntry => ({
        kind: old.kind,
        path: old.path,
        original: old.original,
        reason: old.reason,
        why: why.get(old.path ?? '') ?? why.get(old.original ?? '') ?? null,
      }),
    )
  return record
}

export function entryLabel(entry: Pick<PlainEntry, 'kind' | 'path' | 'original'>) {
  if (entry.kind === 'remove') return entry.original ?? ''
  if (entry.kind === 'edit' && entry.original && entry.original !== entry.path)
    return `${entry.original} → ${entry.path}`
  return entry.path ?? ''
}

export interface Carried {
  materials: Map<string, MaterialRecord>
  sources: Record<string, string>
  reasons: Record<string, string>
  carried: CarryNote[]
  review: CarryNote[]
}

function note(entry: Pick<PlainEntry, 'kind' | 'path' | 'original' | 'reason'>, why: string): CarryNote {
  return { kind: entry.kind, path: entry.path, original: entry.original, reason: entry.reason, why }
}

export const CARRY_SAME = (): string => agentCopy(curationAgentText).unchanged
export const CARRY_ADDED = (): string => agentCopy(curationAgentText).addedBefore
export const REVIEW_CHANGED = (): string => agentCopy(curationAgentText).changed
export const REVIEW_GONE = (): string => agentCopy(curationAgentText).gone
export const REVIEW_TAKEN = (): string => agentCopy(curationAgentText).newSamePath
export const REVIEW_MISSING = (): string => agentCopy(curationAgentText).lostDraft

export function carryOver(
  previous: readonly Pick<PlainEntry, 'kind' | 'path' | 'original' | 'reason'>[],
  oldOriginals: ReadonlyMap<string, MaterialRecord>,
  newOriginals: ReadonlyMap<string, MaterialRecord>,
  oldMaterials: ReadonlyMap<string, MaterialRecord>,
): Carried {
  const materials = new Map(newOriginals)
  const sources: Record<string, string> = {}
  const reasons: Record<string, string> = {}
  const carried: CarryNote[] = []
  const review: CarryNote[] = []
  const unchanged = (path: string) => {
    const now = newOriginals.get(path)
    return now !== undefined && oldOriginals.get(path)?.blob === now.blob
  }
  for (const entry of previous) {
    if (entry.kind === 'remove' && entry.original) {
      if (!newOriginals.has(entry.original)) review.push(note(entry, REVIEW_GONE()))
      else if (!unchanged(entry.original)) review.push(note(entry, REVIEW_CHANGED()))
      else {
        materials.delete(entry.original)
        reasons[`${ORIGINAL_KEY}${entry.original}`] = entry.reason
        carried.push(note(entry, CARRY_SAME()))
      }
      continue
    }
    if (!entry.path) continue
    const curated = oldMaterials.get(entry.path)
    if (entry.kind === 'add') {
      if (newOriginals.has(entry.path)) review.push(note(entry, REVIEW_TAKEN()))
      else if (!curated) review.push(note(entry, REVIEW_MISSING()))
      else {
        materials.set(entry.path, curated)
        reasons[`${MATERIAL_KEY}${entry.path}`] = entry.reason
        carried.push(note(entry, CARRY_ADDED()))
      }
      continue
    }
    const source = entry.original ?? entry.path
    if (!newOriginals.has(source)) review.push(note(entry, REVIEW_GONE()))
    else if (!unchanged(source)) review.push(note(entry, REVIEW_CHANGED()))
    else if (!curated) review.push(note(entry, REVIEW_MISSING()))
    else {
      materials.set(entry.path, curated)
      sources[entry.path] = source
      reasons[`${MATERIAL_KEY}${entry.path}`] = entry.reason
      if (source !== entry.path && !oldMaterials.has(source)) materials.delete(source)
      carried.push(note(entry, CARRY_SAME()))
    }
  }
  return { materials, sources, reasons, carried, review }
}

export function originalsChange(
  before: readonly MaterialRecord[] | null,
  after: readonly MaterialRecord[],
): MaterialChanges | null {
  return before ? compareFiles(before, after) : null
}

export function kindLabel(kind: CurationKind) {
  return {
    edit: agentCopy(curationAgentText).edit,
    remove: agentCopy(curationAgentText).remove,
    add: agentCopy(curationAgentText).add,
  }[kind]
}

export const RESTORED_HELD = (): string => agentCopy(curationAgentText).restoredUnchanged
export const RESTORED_GONE = (): string => agentCopy(curationAgentText).removedByOwner
export const RESTORED_CHANGED = (): string => agentCopy(curationAgentText).restoredChanged
export const PROSE_ONLY_TECHNICAL = (): string => agentCopy(curationAgentText).editorDocs

export function touches(entry: Pick<PlainEntry, 'path' | 'original'>, path: string) {
  return entry.path === path || entry.original === path
}

export function withRestored(
  restored: readonly RestoredFile[],
  entry: Pick<PlainEntry, 'path' | 'original'>,
  originalBlob: (path: string) => string | null,
): RestoredFile[] {
  const back = [...new Set([entry.original, entry.path])].flatMap((path) =>
    path ? [{ path, blob: originalBlob(path) }] : [],
  )
  return [...restored.filter((file) => !back.some((item) => item.path === file.path)), ...back]
}

export interface RestoredSplit {
  held: RestoredFile[]
  changed: RestoredFile[]
}

export function splitRestored(
  restored: readonly RestoredFile[],
  originals: ReadonlyMap<string, MaterialRecord>,
): RestoredSplit {
  const held: RestoredFile[] = []
  const changed: RestoredFile[] = []
  for (const file of restored) {
    if ((originals.get(file.path)?.blob ?? null) === file.blob) held.push(file)
    else changed.push(file)
  }
  return { held, changed }
}

export function heldReason(file: RestoredFile) {
  return `${file.path} ${file.blob === null ? RESTORED_GONE() : RESTORED_HELD()}`
}

export function markRestored(record: CurationRecord, changed: readonly RestoredFile[]): CurationRecord {
  if (!changed.length) return record
  return {
    ...record,
    entries: record.entries.map((entry) =>
      changed.some((file) => touches(entry, file.path)) ? { ...entry, restored: true } : entry,
    ),
  }
}

export function nextRestored(
  split: RestoredSplit,
  entries: readonly Pick<PlainEntry, 'path' | 'original'>[],
  originals: ReadonlyMap<string, MaterialRecord>,
): RestoredFile[] {
  const untouched = split.changed
    .filter((file) => !entries.some((entry) => touches(entry, file.path)))
    .map((file) => ({ path: file.path, blob: originals.get(file.path)?.blob ?? null }))
  return [...split.held, ...untouched]
}

function filled(line: string) {
  return line.trim() !== ''
}

export function addedProse(original: string, next: string): { line: number; text: string } | null {
  const lines = lineDiff(original.replace(/\r\n/g, '\n'), next.replace(/\r\n/g, '\n'))
  if (!lines) return null
  let at = 0
  while (at < lines.length) {
    if (lines[at]?.kind === 'same') {
      at += 1
      continue
    }
    let removed = 0
    const added: { line: number; text: string }[] = []
    while (at < lines.length && lines[at]?.kind !== 'same') {
      const line = lines[at]
      if (line && filled(line.text)) {
        if (line.kind === 'removed') removed += 1
        else added.push({ line: line.after ?? 0, text: line.text })
      }
      at += 1
    }
    if (added.length > removed) return added[removed] ?? added[0] ?? null
  }
  return null
}
