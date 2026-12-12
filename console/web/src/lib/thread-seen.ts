import { useEffect, useSyncExternalStore } from 'react'
import type { ThreadChangeResponse, ThreadSummary } from '../../../shared/api'
import { api } from './api'
import { putThread } from './threads'

export const SEEN_THROTTLE_MS = 5000

const lastSent = new Map<string, number>()
const heldUnseen = new Set<string>()

export function isForeground() {
  return document.visibilityState === 'visible' && document.hasFocus()
}

export function subscribeForeground(onChange: () => void) {
  const later = () => window.setTimeout(onChange, 0)
  document.addEventListener('visibilitychange', onChange)
  window.addEventListener('focus', onChange)
  window.addEventListener('blur', later)
  return () => {
    document.removeEventListener('visibilitychange', onChange)
    window.removeEventListener('focus', onChange)
    window.removeEventListener('blur', later)
  }
}

export function useForeground() {
  return useSyncExternalStore(subscribeForeground, isForeground)
}

export function needsSeen(thread: Pick<ThreadSummary, 'lastTurn' | 'seenAt'> | null) {
  const last = thread?.lastTurn
  return Boolean(last && last.outcome === 'completed' && last.endedAt > (thread?.seenAt ?? 0))
}

export async function markSeen(threadId: string, unseen = false) {
  if (unseen) heldUnseen.add(threadId)
  const result = await api<ThreadChangeResponse>(`/api/threads/${encodeURIComponent(threadId)}/seen`, {
    method: 'POST',
    body: unseen ? { unseen: true } : {},
  }).catch((error: Error) => ({ ok: false as const, error: error.message }))
  if (result.ok) putThread(result.thread)
  return result
}

export function useThreadSeen(thread: ThreadSummary | null, shown: boolean) {
  const foreground = useForeground()
  const threadId = thread?.id ?? null
  const due = shown && foreground && needsSeen(thread)
  useEffect(() => {
    if (!threadId || !due || heldUnseen.has(threadId)) return
    const wait = (lastSent.get(threadId) ?? 0) + SEEN_THROTTLE_MS - Date.now()
    const send = () => {
      lastSent.set(threadId, Date.now())
      void markSeen(threadId)
    }
    if (wait <= 0) {
      send()
      return
    }
    const timer = window.setTimeout(send, wait)
    return () => window.clearTimeout(timer)
  }, [threadId, due])
  useEffect(() => {
    if (threadId && !shown) heldUnseen.delete(threadId)
  }, [threadId, shown])
}
