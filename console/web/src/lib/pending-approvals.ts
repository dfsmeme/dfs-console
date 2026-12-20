import { useEffect, useState } from 'react'
import type { PendingApprovalView, ThreadSummary } from '../../../shared/api'
import { ApiError, api } from './api'

type List = PendingApprovalView[]
type Snapshot = {
  request?: Promise<List | null>
  listeners: Set<(request: Promise<List | null>) => void>
}
const snapshots = new WeakMap<ThreadSummary, Snapshot>()

function snapshotOf(thread: ThreadSummary) {
  let snapshot = snapshots.get(thread)
  if (!snapshot) {
    snapshot = { listeners: new Set() }
    snapshots.set(thread, snapshot)
  }
  return snapshot
}

export function pendingApprovals(thread: ThreadSummary) {
  const snapshot = snapshotOf(thread)
  if (snapshot.request) return snapshot.request
  snapshot.request = api<List>(`/api/threads/${encodeURIComponent(thread.id)}/approvals`).catch((error) => {
    snapshot.request = undefined
    return error instanceof ApiError && [403, 404].includes(error.status) ? [] : null
  })
  for (const receive of snapshot.listeners) receive(snapshot.request)
  return snapshot.request
}

export function usePendingApprovals(thread?: ThreadSummary) {
  const waiting = thread?.state === 'waiting' && thread.historyThrough === undefined ? thread : null
  const [loaded, setLoaded] = useState<{ thread: ThreadSummary; list: List; failed: boolean } | null>(null)
  useEffect(() => {
    if (!waiting) {
      setLoaded(null)
      return
    }
    const snapshot = snapshotOf(waiting)
    const receive = (request: Promise<List | null>) => {
      void request.then((list) => {
        if (!snapshot.listeners.has(receive)) return
        setLoaded((last) => ({
          thread: waiting,
          list: list ?? (last?.thread.id === waiting.id ? last.list : []),
          failed: !list,
        }))
      })
    }
    receive(pendingApprovals(waiting))
    snapshot.listeners.add(receive)
    return () => {
      snapshot.listeners.delete(receive)
      if (!snapshot.listeners.size) snapshots.delete(waiting)
    }
  }, [waiting])
  const current = waiting && loaded?.thread === waiting ? loaded : null
  return {
    list: waiting && loaded?.thread.id === waiting.id ? loaded.list : [],
    verified: !!current && !current.failed,
    retry: waiting && current?.failed ? () => void pendingApprovals(waiting) : null,
  }
}
