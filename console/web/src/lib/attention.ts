import { copyOf } from '@dfs/contracts'
import type { ApprovalRequest, ThreadState, ThreadSummary } from '../../../shared/api'
import { firstSentence } from '../../../shared/first-sentence'
import { attentionCopy } from '../copy/lib/attention'
import { summaryTurnSeq } from './thread-stops'

export interface TabPresence {
  foreground: boolean
  visible: boolean
  threadId: string | null
}

export interface ThreadActivity {
  id: string
  projectId: string
  state: ThreadState
  seq: number
  endedAt?: number
  eligible: boolean
}

export const NOTICE_LIMIT = 120

export function sameActivity(activity: ThreadActivity, thread: ThreadSummary) {
  return (
    activity.id === thread.id &&
    activity.projectId === thread.projectId &&
    activity.state === thread.state &&
    activity.seq === summaryTurnSeq(thread) &&
    activity.endedAt === thread.lastTurn?.endedAt &&
    activity.eligible === needsNotice(thread)
  )
}

function needsNotice(thread: ThreadSummary) {
  if (thread.historyThrough !== undefined || thread.archived) return false
  if (thread.state === 'waiting') return true
  const last = thread.lastTurn
  return (
    thread.state === 'idle' &&
    thread.parentId === null &&
    !!last &&
    last.endedAt > Math.max(thread.seenAt ?? 0, thread.attentionDismissedAt ?? 0)
  )
}

export function threadChanges(previous: ReadonlyMap<string, ThreadActivity>, threads: readonly ThreadSummary[]) {
  const states = new Map<string, ThreadActivity>()
  const notices: ThreadActivity[] = []
  for (const thread of threads) {
    const { id, state, projectId } = thread
    const before = previous.get(id)
    if (before && sameActivity(before, thread)) {
      states.set(id, before)
      continue
    }
    const activity = {
      id,
      state,
      projectId,
      seq: summaryTurnSeq(thread),
      endedAt: thread.lastTurn?.endedAt,
      eligible: needsNotice(thread),
    }
    states.set(id, activity)
    if (before && before.state !== state && activity.eligible) notices.push(activity)
  }
  return { states, notices }
}

export function unattended(tabs: readonly TabPresence[], threadId: string) {
  return !tabs.some((tab) => tab.foreground || (tab.visible && tab.threadId === threadId))
}

export function clip(text: string) {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > NOTICE_LIMIT ? `${line.slice(0, NOTICE_LIMIT - 1)}…` : line
}

const SHELL_WRAPPER = /^(?:\S*\/)?(?:ba|z)?sh -l?c (['"])([\s\S]*)\1$/

export function shownCommand(command: string) {
  return SHELL_WRAPPER.exec(command.trim())?.[2] ?? command
}

export function waitingLead(request: ApprovalRequest) {
  switch (request.kind) {
    case 'question': {
      const first = request.questions[0]
      return clip(
        first
          ? firstSentence(first.question) || first.header || copyOf(attentionCopy).question
          : copyOf(attentionCopy).question,
      )
    }
    case 'command':
      return clip(copyOf(attentionCopy).runCommand(shownCommand(request.command)))
    case 'file_change':
      return copyOf(attentionCopy).editFiles(request.changes.length)
    case 'tool':
      return clip(copyOf(attentionCopy).useTool(request.name))
    case 'permissions':
      return clip(copyOf(attentionCopy).permissions(request.permissions))
  }
}

export function finishedLead(lead: string | null) {
  return lead ? clip(lead) : copyOf(attentionCopy).turnDone
}

export function notificationTag(threadId: string) {
  return `thread:${threadId}`
}
