import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import type { ThreadState, ThreadSummary } from '../../../shared/api'
import { threadSwitcherCopy } from '../copy/lib/thread-switcher'

export interface ThreadStatusBadge {
  label: string
  tone: 'info' | 'warning'
  pulse: boolean
}

const STATUS_BADGES: Record<
  Exclude<ThreadState, 'idle'>,
  Omit<ThreadStatusBadge, 'label'> & { label: LocalizedText }
> = {
  running: { label: bothOf(threadSwitcherCopy, 'running'), tone: 'info', pulse: true },
  waiting: { label: bothOf(threadSwitcherCopy, 'waiting'), tone: 'warning', pulse: false },
}

export function threadStatusBadge(state: ThreadState): ThreadStatusBadge | null {
  if (state === 'idle') return null
  const badge = STATUS_BADGES[state]
  return { ...badge, label: localized(badge.label) }
}

export function switcherTitle(threads: ThreadSummary[] | null, currentId: string | null) {
  if (!currentId) return copyOf(threadSwitcherCopy).newThread
  return threads?.find((thread) => thread.id === currentId)?.title ?? copyOf(threadSwitcherCopy).thread
}

export function threadsAttention(threads: readonly ThreadSummary[] | null, exceptId: string | null = null) {
  let waiting = 0
  let running = 0
  for (const thread of threads ?? []) {
    if (thread.id === exceptId) continue
    if (thread.state === 'waiting') waiting++
    else if (thread.state === 'running') running++
  }
  return { waiting, running }
}

export function attentionLabel({ waiting, running }: { waiting: number; running: number }) {
  const parts = []
  if (waiting) parts.push(copyOf(threadSwitcherCopy).waitingCount(waiting))
  if (running) parts.push(copyOf(threadSwitcherCopy).runningCount(running))
  return parts.join(copyOf(threadSwitcherCopy).sep)
}
