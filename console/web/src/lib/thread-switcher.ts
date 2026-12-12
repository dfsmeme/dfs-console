import { copyOf } from '@dfs/contracts'
import type { ThreadSummary } from '../../../shared/api'
import { threadSwitcherCopy } from '../copy/lib/thread-switcher'

export function switcherTitle(threads: ThreadSummary[] | null, currentId: string | null) {
  if (!currentId) return copyOf(threadSwitcherCopy).newThread
  return threads?.find((thread) => thread.id === currentId)?.title ?? copyOf(threadSwitcherCopy).thread
}
