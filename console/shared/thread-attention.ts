import type { LastTurn, ThreadState } from './api.ts'

export const WORKING_EXIT_GRACE_MS = 2000

export type AttentionKind = 'waiting' | 'failed' | 'running' | 'unseen'

export const ATTENTION_ORDER: readonly AttentionKind[] = ['waiting', 'failed', 'running', 'unseen']

export interface AttentionInput {
  state: ThreadState
  parentId: string | null
  lastTurn: LastTurn | null
  seenAt: number | null
  attentionDismissedAt: number | null
}

export function isUnseen(thread: AttentionInput, now: number) {
  const last = thread.lastTurn
  return (
    thread.parentId === null &&
    thread.state === 'idle' &&
    last !== null &&
    last.outcome === 'completed' &&
    last.endedAt > (thread.seenAt ?? 0) &&
    now - last.endedAt >= WORKING_EXIT_GRACE_MS
  )
}

export function isFailed(thread: AttentionInput) {
  const last = thread.lastTurn
  return (
    thread.state === 'idle' &&
    last !== null &&
    last.outcome === 'failed' &&
    (thread.attentionDismissedAt ?? 0) < last.endedAt
  )
}

export function threadAttention(thread: AttentionInput, now: number): AttentionKind | null {
  if (thread.state === 'waiting') return 'waiting'
  if (isFailed(thread)) return 'failed'
  if (thread.state === 'running') return 'running'
  return isUnseen(thread, now) ? 'unseen' : null
}

export function mostUrgent(kinds: Iterable<AttentionKind | null>): AttentionKind | null {
  let best: AttentionKind | null = null
  for (const kind of kinds) {
    if (kind && (best === null || ATTENTION_ORDER.indexOf(kind) < ATTENTION_ORDER.indexOf(best))) best = kind
  }
  return best
}

export function nextGraceEnd(threads: readonly AttentionInput[], now: number) {
  let next: number | null = null
  for (const thread of threads) {
    const last = thread.lastTurn
    if (thread.state !== 'idle' || last?.outcome !== 'completed') continue
    const end = last.endedAt + WORKING_EXIT_GRACE_MS
    if (end > now && last.endedAt > (thread.seenAt ?? 0) && (next === null || end < next)) next = end
  }
  return next
}

export function canMarkUnseen(thread: AttentionInput) {
  const last = thread.lastTurn
  return thread.parentId === null && last?.outcome === 'completed' && (thread.seenAt ?? 0) >= last.endedAt
}
