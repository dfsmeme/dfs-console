import type { ThreadSummary } from '../../../shared/api'
import { type AttentionKind, mostUrgent, threadAttention } from '../../../shared/thread-attention'

export const RECENT_DAYS = 7
export const RECENT_MS = RECENT_DAYS * 24 * 60 * 60 * 1000
export const RECENT_MIN_ROWS = 15

export interface ThreadNode {
  thread: ThreadSummary
  children: ThreadNode[]
}

export interface ListedDraft {
  key: string
  projectId: string
  openedAt: number
  snippet: string
}

export interface ThreadListInput {
  threads: readonly ThreadSummary[]
  drafts?: readonly ListedDraft[]
  filter?: string | null
  currentThreadId?: string | null
  now: number
  actedOf?: (thread: ThreadSummary) => number
}

export interface ThreadListModel {
  pinned: ThreadNode[]
  drafts: ListedDraft[]
  recent: ThreadNode[]
  older: ThreadNode[]
  archived: ThreadSummary[]
}

function byCreation(a: ThreadSummary, b: ThreadSummary) {
  return a.createdAt - b.createdAt
}

export function threadTree(threads: readonly ThreadSummary[]): ThreadNode[] {
  const listed = new Set(threads.map((thread) => thread.id))
  const children = new Map<string, ThreadSummary[]>()
  for (const thread of threads) {
    if (!thread.parentId || !listed.has(thread.parentId)) continue
    children.set(thread.parentId, [...(children.get(thread.parentId) ?? []), thread])
  }
  const node = (thread: ThreadSummary): ThreadNode => ({
    thread,
    children: [...(children.get(thread.id) ?? [])].sort(byCreation).map(node),
  })
  return threads.filter((thread) => !thread.parentId || !listed.has(thread.parentId)).map(node)
}

export function descendantsOf(node: ThreadNode): ThreadSummary[] {
  return node.children.flatMap((child) => [child.thread, ...descendantsOf(child)])
}

export function nodeAttention(node: ThreadNode, now: number, open = false): AttentionKind | null {
  const own = threadAttention(node.thread, now)
  if (open) return own
  return mostUrgent([own, ...descendantsOf(node).map((child) => threadAttention(child, now))])
}

function holds(node: ThreadNode, id: string | null) {
  return id !== null && (node.thread.id === id || descendantsOf(node).some((child) => child.id === id))
}

export function threadListModel(input: ThreadListInput): ThreadListModel {
  const filter = input.filter ?? null
  const current = input.currentThreadId ?? null
  const acted = input.actedOf ?? ((thread: ThreadSummary) => thread.actedAt)
  const inScope = input.threads.filter((thread) => filter === null || thread.projectId === filter)
  const live = inScope.filter((thread) => !thread.archived)
  const nodes = threadTree(live)
  const pinned = nodes
    .filter((node) => node.thread.pinned)
    .sort((a, b) => (b.thread.pinnedAt ?? 0) - (a.thread.pinnedAt ?? 0) || acted(b.thread) - acted(a.thread))
  const rest = nodes
    .filter((node) => !node.thread.pinned)
    .sort((a, b) => acted(b.thread) - acted(a.thread) || b.thread.createdAt - a.thread.createdAt)
  const cutoff = input.now - RECENT_MS
  const recent: ThreadNode[] = []
  const older: ThreadNode[] = []
  for (const node of rest) {
    const kept = acted(node.thread) >= cutoff || holds(node, current) || nodeAttention(node, input.now) !== null
    ;(kept ? recent : older).push(node)
  }
  while (recent.length < RECENT_MIN_ROWS && older.length) {
    const next = older.shift() as ThreadNode
    const at = recent.findIndex((node) => acted(node.thread) < acted(next.thread))
    if (at < 0) recent.push(next)
    else recent.splice(at, 0, next)
  }
  const drafts = (input.drafts ?? [])
    .filter((draft) => filter === null || draft.projectId === filter)
    .sort((a, b) => b.openedAt - a.openedAt)
  const archived = inScope
    .filter((thread) => thread.archived)
    .sort((a, b) => acted(b) - acted(a) || b.updatedAt - a.updatedAt)
  return { pinned, drafts, recent, older, archived }
}

export type ThreadScope = 'all' | 'pinned' | 'archivedOnly'

export function scopeThreads(model: ThreadListModel, scope: ThreadScope, query: string): ThreadListModel {
  const keyword = query.trim().toLowerCase()
  const matches = (text: string) => text.toLowerCase().includes(keyword)
  const nodeMatches = (node: ThreadNode) =>
    matches(node.thread.title) || descendantsOf(node).some((t) => matches(t.title))
  const all = scope === 'all'
  return {
    pinned: scope !== 'archivedOnly' ? model.pinned.filter(nodeMatches) : [],
    recent: all ? model.recent.filter(nodeMatches) : [],
    older: all ? model.older.filter(nodeMatches) : [],
    drafts: all ? model.drafts.filter((d) => matches(d.snippet)) : [],
    archived: scope === 'archivedOnly' ? model.archived.filter((t) => matches(t.title)) : [],
  }
}

export function isEmptyList(model: ThreadListModel) {
  return (
    !model.pinned.length &&
    !model.drafts.length &&
    !model.recent.length &&
    !model.older.length &&
    !model.archived.length
  )
}

export function heldActedAt(held: ReadonlyMap<string, number> | null): ((thread: ThreadSummary) => number) | undefined {
  if (!held) return undefined
  return (thread) => held.get(thread.id) ?? thread.actedAt
}

export function parseIdSet(raw: string | null): ReadonlySet<string> {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]')
    return new Set(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : [])
  } catch {
    return new Set()
  }
}

export function toggleIdSet(set: ReadonlySet<string>, id: string) {
  const next = new Set(set)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next.size ? JSON.stringify([...next]) : null
}

export function statusOf(attention: AttentionKind | null, pinned: boolean) {
  return attention ?? (pinned ? ('pinned' as const) : null)
}

export interface ProjectThreadCount {
  count: number
  urgent: AttentionKind | null
  urgentCount: number
}

export function projectThreadCounts(threads: readonly ThreadSummary[] | null, now: number) {
  const counts = new Map<string, ProjectThreadCount>()
  for (const thread of threads ?? []) {
    if (thread.archived) continue
    const entry = counts.get(thread.projectId) ?? { count: 0, urgent: null, urgentCount: 0 }
    if (!thread.parentId) entry.count++
    const kind = threadAttention(thread, now)
    if (kind) {
      if (kind === entry.urgent) entry.urgentCount++
      else if (mostUrgent([kind, entry.urgent]) === kind) {
        entry.urgent = kind
        entry.urgentCount = 1
      }
    }
    counts.set(thread.projectId, entry)
  }
  return counts
}
