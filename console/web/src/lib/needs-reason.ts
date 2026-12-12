import { copyOf } from '@dfs/contracts'
import { useEffect, useState } from 'react'
import type { LastReply, PendingApprovalView, ThreadSummary } from '../../../shared/api'
import { needsYouCopy } from '../copy/lib/needs-you'
import { api } from './api'
import { NOTICE_LIMIT, waitingLead } from './attention'
import { failureText } from './error-text'
import type { NeedsKind } from './needs-you'

const cache = new Map<string, string>()

function clip(text: string) {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > NOTICE_LIMIT ? `${line.slice(0, NOTICE_LIMIT - 1)}…` : line
}

export function failedReason(thread: Pick<ThreadSummary, 'lastTurn'>) {
  const last = thread.lastTurn
  const text = failureText(last?.error ?? '', last?.failure)
  return text.split('\n')[0] ?? text
}

export function finishedReason(lead: string | null) {
  return lead ? copyOf(needsYouCopy).doneWith(clip(lead)) : copyOf(needsYouCopy).done
}

function reasonKey(thread: ThreadSummary, kind: NeedsKind) {
  if (kind === 'waiting') return `${thread.id}:waiting:${thread.updatedAt}`
  if (kind === 'unseen') return `${thread.id}:unseen:${thread.lastTurn?.endedAt ?? 0}`
  return null
}

async function fetchReason(threadId: string, kind: NeedsKind) {
  const id = encodeURIComponent(threadId)
  if (kind === 'waiting') {
    const pending = await api<PendingApprovalView[]>(`/api/threads/${id}/approvals`).catch(() => [])
    return waitingLead(pending[0]?.request ?? null)
  }
  const reply = await api<LastReply>(`/api/threads/${id}/last-reply`).catch(() => null)
  return finishedReason(reply?.lead ?? null)
}

export function useNeedsReason(thread: ThreadSummary, kind: NeedsKind) {
  const key = reasonKey(thread, kind)
  const [loaded, setLoaded] = useState<{ key: string; text: string } | null>(null)
  useEffect(() => {
    if (!key || cache.has(key)) return
    let live = true
    void fetchReason(thread.id, kind).then((text) => {
      cache.set(key, text)
      if (live) setLoaded({ key, text })
    })
    return () => {
      live = false
    }
  }, [key, thread.id, kind])
  if (kind === 'failed') return failedReason(thread)
  if (!key) return ''
  return cache.get(key) ?? (loaded?.key === key ? loaded.text : '')
}
