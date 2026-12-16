import { copyOf } from '@dfs/contracts'
import { useEffect, useState } from 'react'
import type { ApprovalRequest, LastReply, PendingApprovalView, ThreadSummary } from '../../../shared/api'
import { firstSentence } from '../../../shared/first-sentence'
import { needsYouCopy } from '../copy/lib/needs-you'
import { api } from './api'
import { clip, finishedLead, shownCommand } from './attention'
import { failureText } from './error-text'
import type { NeedsKind } from './needs-you'

export type InboxState = 'question' | 'approval' | 'waiting' | 'failed' | 'unseen'

export interface InboxNote {
  state: InboxState
  text: string
}

const cache = new Map<string, InboxNote>()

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

function reasonKey(thread: ThreadSummary, kind: NeedsKind) {
  if (kind === 'waiting') return `${thread.id}:waiting:${thread.updatedAt}`
  if (kind === 'unseen') return `${thread.id}:unseen:${thread.lastTurn?.endedAt ?? 0}`
  return null
}

async function fetchNote(threadId: string, kind: NeedsKind) {
  const id = encodeURIComponent(threadId)
  if (kind === 'waiting') {
    const pending = await api<PendingApprovalView[]>(`/api/threads/${id}/approvals`).catch(() => [])
    return waitingNote(pending[0]?.request ?? null)
  }
  const reply = await api<LastReply>(`/api/threads/${id}/last-reply`).catch(() => null)
  return finishedNote(reply?.lead ?? null)
}

export function useInboxNote(thread: ThreadSummary, kind: NeedsKind): InboxNote | null {
  const key = reasonKey(thread, kind)
  const [loaded, setLoaded] = useState<{ key: string; note: InboxNote } | null>(null)
  useEffect(() => {
    if (!key || cache.has(key)) return
    let live = true
    void fetchNote(thread.id, kind).then((note) => {
      cache.set(key, note)
      if (live) setLoaded({ key, note })
    })
    return () => {
      live = false
    }
  }, [key, thread.id, kind])
  if (kind === 'failed') return { state: 'failed', text: failedReason(thread) }
  if (!key) return null
  return cache.get(key) ?? (loaded?.key === key ? loaded.note : null)
}
