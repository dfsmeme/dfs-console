import { copyOf } from '@dfs/contracts'
import type { ApprovalRequest, ThreadState, ThreadSummary } from '../../../shared/api'
import { firstSentence } from '../../../shared/first-sentence'
import { attentionCopy } from '../copy/lib/attention'

export interface TabPresence {
  foreground: boolean
  visible: boolean
  threadId: string | null
}

export interface ThreadChanges {
  waiting: ThreadSummary[]
  finished: ThreadSummary[]
}

export const NOTICE_LIMIT = 120

export function threadChanges(
  previous: ReadonlyMap<string, ThreadState> | null,
  threads: readonly ThreadSummary[],
): ThreadChanges {
  const changes: ThreadChanges = { waiting: [], finished: [] }
  if (!previous) return changes
  for (const thread of threads) {
    const before = previous.get(thread.id)
    if (before === undefined || before === thread.state) continue
    if (thread.state === 'waiting') changes.waiting.push(thread)
    else if (thread.state === 'idle' && thread.parentId === null) changes.finished.push(thread)
  }
  return changes
}

export function threadStates(threads: readonly ThreadSummary[]) {
  return new Map(threads.map((thread) => [thread.id, thread.state] as const))
}

export function unattended(tabs: readonly TabPresence[], threadId: string) {
  return !tabs.some((tab) => tab.foreground || (tab.visible && tab.threadId === threadId))
}

export function titlePrefix(waiting: number, done: boolean) {
  const wait =
    waiting > 1 ? copyOf(attentionCopy).waitingMany(waiting) : waiting === 1 ? copyOf(attentionCopy).waitingOne : ''
  return wait + (done ? '✓ ' : '')
}

function clip(text: string) {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > NOTICE_LIMIT ? `${line.slice(0, NOTICE_LIMIT - 1)}…` : line
}

const SHELL_WRAPPER = /^(?:\S*\/)?(?:ba|z)?sh -l?c (['"])([\s\S]*)\1$/

function shownCommand(command: string) {
  return SHELL_WRAPPER.exec(command.trim())?.[2] ?? command
}

export function waitingLead(request: ApprovalRequest | null) {
  if (!request) return copyOf(attentionCopy).waiting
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
