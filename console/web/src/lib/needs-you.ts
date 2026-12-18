import type { ThreadSummary } from '../../../shared/api'
import { type AttentionKind, isFailed, isUnseen } from '../../../shared/thread-attention'

export type NeedsKind = Exclude<AttentionKind, 'running'>

export const NEEDS_ORDER: readonly NeedsKind[] = ['waiting', 'failed', 'unseen']
export const NEEDS_SHOWN = 5

export interface NeedsEntry {
  id: string
  kind: NeedsKind
  seq: number
  fading: boolean
}

export interface NeedsState {
  entries: readonly NeedsEntry[]
  next: number
}

export interface NeedsRow {
  thread: ThreadSummary
  kind: NeedsKind
  fading: boolean
}

export const EMPTY_NEEDS: NeedsState = { entries: [], next: 0 }

type NeedsInput = Pick<
  ThreadSummary,
  'state' | 'parentId' | 'lastTurn' | 'seenAt' | 'attentionDismissedAt' | 'archived' | 'historyThrough'
>

export function needsKind(thread: NeedsInput, now: number): NeedsKind | null {
  if (thread.archived) return null
  if (thread.state === 'waiting') return thread.historyThrough === undefined ? 'waiting' : null
  if (thread.parentId !== null) return null
  if (isFailed(thread)) return 'failed'
  return isUnseen(thread, now) ? 'unseen' : null
}

function arrival(thread: ThreadSummary) {
  return thread.lastTurn?.endedAt ?? thread.updatedAt
}

export function stepNeeds(
  previous: NeedsState,
  threads: readonly ThreadSummary[],
  now: number,
  currentThread: string | null,
): NeedsState {
  const byId = new Map(threads.map((thread) => [thread.id, thread] as const))
  const kept: NeedsEntry[] = []
  const placed = new Set<string>()
  for (const entry of previous.entries) {
    const thread = byId.get(entry.id)
    if (!thread || (entry.kind === 'waiting' && thread.historyThrough !== undefined)) continue
    const kind = needsKind(thread, now)
    if (kind === entry.kind) {
      kept.push(entry.fading ? { ...entry, fading: false } : entry)
      placed.add(entry.id)
    } else if (kind === null && entry.id === currentThread) {
      kept.push(entry.fading ? entry : { ...entry, fading: true })
      placed.add(entry.id)
    }
  }
  const arriving = threads
    .filter((thread) => !placed.has(thread.id) && needsKind(thread, now) !== null)
    .sort((a, b) => arrival(a) - arrival(b))
  let next = previous.next
  for (const thread of arriving) {
    kept.push({ id: thread.id, kind: needsKind(thread, now) as NeedsKind, seq: next++, fading: false })
  }
  const unchanged =
    next === previous.next &&
    kept.length === previous.entries.length &&
    kept.every((entry, index) => entry === previous.entries[index])
  return unchanged ? previous : { entries: kept, next }
}

export function needsRows(state: NeedsState, threads: readonly ThreadSummary[]): NeedsRow[] {
  const byId = new Map(threads.map((thread) => [thread.id, thread] as const))
  return [...state.entries]
    .sort((a, b) => NEEDS_ORDER.indexOf(a.kind) - NEEDS_ORDER.indexOf(b.kind) || a.seq - b.seq)
    .flatMap((entry) => {
      const thread = byId.get(entry.id)
      return thread ? [{ thread, kind: entry.kind, fading: entry.fading }] : []
    })
}

export function needsUrgent(kinds: Iterable<NeedsKind>): NeedsKind | null {
  let best: NeedsKind | null = null
  for (const kind of kinds) {
    if (best === null || NEEDS_ORDER.indexOf(kind) < NEEDS_ORDER.indexOf(best)) best = kind
  }
  return best
}

export function needsSummary(threads: readonly ThreadSummary[] | null, now: number) {
  const kinds = (threads ?? []).flatMap((thread) => {
    const kind = needsKind(thread, now)
    return kind ? [kind] : []
  })
  return { count: kinds.length, urgent: needsUrgent(kinds) }
}

export function liveRows(rows: readonly NeedsRow[]) {
  return rows.filter((row) => !row.fading)
}

export function unseenToMark(rows: readonly NeedsRow[]) {
  return rows.flatMap((row) => (row.kind === 'unseen' && !row.fading ? [row.thread.id] : []))
}
