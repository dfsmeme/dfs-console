import { copyOf } from '@dfs/contracts'
import type { ThreadState, ThreadStopTarget } from './api.ts'
import { threadActionsCopy } from './copy/thread-actions.ts'

export function sameStopTarget(current: ThreadStopTarget | undefined, target: ThreadStopTarget) {
  if (!current || !target) return false
  return current.turnId === target.turnId && current.seq === target.seq && current.waiting === target.waiting
}

export function threadGoneMessage() {
  return copyOf(threadActionsCopy).threadGone
}

export function projectGoneMessage() {
  return copyOf(threadActionsCopy).projectGone
}

export type BlockedAction = 'archive' | 'delete'

export function busyReason(state: ThreadState, action: BlockedAction) {
  const copy = copyOf(threadActionsCopy)
  if (state === 'running') return copy.running(copy.actions[action])
  if (state === 'waiting') return copy.waiting(copy.actions[action])
  return null
}

export function busyChildrenReason(titles: readonly string[], action: BlockedAction) {
  if (!titles.length) return null
  const copy = copyOf(threadActionsCopy)
  return copy.children(copy.actions[action], titles.map(copy.childTitle).join(copy.childSeparator))
}

export function projectUndoingReason() {
  return copyOf(threadActionsCopy).undoing
}
