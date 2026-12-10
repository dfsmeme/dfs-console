import { copyOf } from '@dfs/contracts'
import type { CurationThreadState, DraftBrief } from '../../../shared/api'
import { curatingStateCopy } from '../copy/library/curating-state'

export const THREAD_POLL_MS = 5000

type Curating = Pick<DraftBrief, 'kind' | 'base' | 'thread'>

export function isCurationBroken(state: CurationThreadState | null) {
  return state === 'stopped' || state === 'gone'
}

function endedText(title: string, state: CurationThreadState) {
  return state === 'gone'
    ? copyOf(curatingStateCopy).threadDeleted(title)
    : copyOf(curatingStateCopy).threadStopped(title)
}

export function curatingTitle(draft: Curating, state: CurationThreadState | null) {
  const what =
    draft.kind === 'import' ? copyOf(curatingStateCopy).firstVersion : copyOf(curatingStateCopy).nextVersion(draft.base)
  const thread = draft.thread
  if (!thread) return copyOf(curatingStateCopy).notHandedWhat(what)
  if (state && isCurationBroken(state)) {
    const kept =
      draft.kind === 'import'
        ? copyOf(curatingStateCopy).notSavedFirst
        : copyOf(curatingStateCopy).notSavedNext(draft.base)
    return copyOf(curatingStateCopy).interruptedWhat(endedText(thread.title, state), kept)
  }
  return copyOf(curatingStateCopy).curatingIn(thread.title, draft.kind === 'package', what)
}

export function curatingLine(draft: Curating, state: CurationThreadState | null) {
  const thread = draft.thread
  if (!thread) return copyOf(curatingStateCopy).notHanded
  if (state && isCurationBroken(state)) return copyOf(curatingStateCopy).interrupted(endedText(thread.title, state))
  return copyOf(curatingStateCopy).curatingShort(thread.title)
}
