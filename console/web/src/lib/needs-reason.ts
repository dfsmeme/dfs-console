import { copyOf } from '@dfs/contracts'
import { useEffect, useState } from 'react'
import type { ApprovalRequest, LastReply, ThreadSummary } from '../../../shared/api'
import { firstSentence } from '../../../shared/first-sentence'
import { needsYouCopy } from '../copy/lib/needs-you'
import { api } from './api'
import { clip, finishedLead, shownCommand } from './attention'
import { failureText } from './error-text'
import type { NeedsKind } from './needs-you'
import { usePendingApprovals } from './pending-approvals'

export type InboxState = 'question' | 'approval' | 'waiting' | 'failed' | 'unseen'

export interface InboxNote {
  state: InboxState
  text: string
}

const MAX_REPLIES = 32
const replies = new Map<string, Promise<string | null | undefined>>()

function replyKey(thread: Pick<ThreadSummary, 'id' | 'lastTurn'>) {
  return `${thread.id}:${thread.lastTurn?.seq ?? ''}:${thread.lastTurn?.endedAt ?? ''}`
}

export function fetchReplyLead(thread: Pick<ThreadSummary, 'id' | 'lastTurn'>) {
  const key = replyKey(thread)
  const cached = replies.get(key)
  if (cached) return cached
  const request = api<LastReply>(`/api/threads/${encodeURIComponent(thread.id)}/last-reply`)
    .then((reply) => reply.lead)
    .catch(() => {
      if (replies.get(key) === request) replies.delete(key)
      return undefined
    })
  if (replies.size >= MAX_REPLIES) replies.delete(replies.keys().next().value as string)
  replies.set(key, request)
  return request
}

export function failedReason(thread: Pick<ThreadSummary, 'lastTurn'>) {
  const last = thread.lastTurn
  const text = failureText(last?.error ?? '', last?.failure)
  return text.split('\n')[0] ?? text
}

export function waitingNote(request: ApprovalRequest | null): InboxNote {
  const tx = copyOf(needsYouCopy)
  if (!request) return { state: 'waiting', text: '' }
  switch (request.kind) {
    case 'question': {
      const first = request.questions[0]
      return { state: 'question', text: clip(first ? firstSentence(first.question) || first.header : '') }
    }
    case 'command':
      return { state: 'approval', text: clip(tx.runCommand(shownCommand(request.command))) }
    case 'file_change':
      return { state: 'approval', text: tx.editFiles(request.changes.length) }
    case 'tool':
      return { state: 'approval', text: clip(tx.toolUse(request.name)) }
    case 'permissions':
      return { state: 'approval', text: clip(request.permissions) }
  }
}

export function finishedNote(lead: string | null): InboxNote {
  return { state: 'unseen', text: finishedLead(lead) }
}

export function useInboxNote(thread: ThreadSummary, kind: NeedsKind): InboxNote | null {
  const pending = usePendingApprovals(kind === 'waiting' ? thread : undefined)
  const key = kind === 'unseen' ? replyKey(thread) : null
  const [loaded, setLoaded] = useState<{ key: string; lead: string | null } | null>(null)
  useEffect(() => {
    if (!key) return
    let live = true
    void fetchReplyLead(thread).then((lead = null) => {
      if (live) setLoaded((previous) => (previous?.key === key && previous.lead === lead ? previous : { key, lead }))
    })
    return () => {
      live = false
    }
  }, [key, thread])
  if (kind === 'waiting') return waitingNote(pending.verified ? (pending.list[0]?.request ?? null) : null)
  if (kind === 'failed') return { state: 'failed', text: failedReason(thread) }
  return loaded?.key === key ? finishedNote(loaded.lead) : null
}
