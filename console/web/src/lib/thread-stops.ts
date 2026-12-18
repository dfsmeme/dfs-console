import type { ThreadStopTarget, ThreadSummary } from '../../../shared/api'
import { sameStopTarget } from '../../../shared/thread-actions'

interface StopRequest {
  projectId: string
  target: ThreadStopTarget
}

interface ObservedTurn {
  projectId: string
  seq: number
  target?: ThreadStopTarget
}

const observed = new Map<string, ObservedTurn>()
const latestRequests = new Map<string, StopRequest>()
const inFlight = new Set<string>()

export function summaryTurnSeq(thread: Pick<ThreadSummary, 'stopTarget' | 'lastTurn'>) {
  return thread.stopTarget?.seq ?? thread.lastTurn?.seq ?? 0
}

export function observedTurn(thread: Pick<ThreadSummary, 'id' | 'projectId'>) {
  const turn = observed.get(thread.id)
  return turn?.projectId === thread.projectId ? turn : undefined
}

export function rememberTurn(thread: ThreadSummary, seq: number, target?: ThreadStopTarget) {
  const summarySeq = summaryTurnSeq(thread)
  if (thread.historyThrough !== undefined || !summarySeq || seq <= summarySeq) return
  if (seq <= (observedTurn(thread)?.seq ?? 0)) return
  observed.set(thread.id, { projectId: thread.projectId, seq, target })
  const request = latestRequests.get(thread.id)
  if (request && request.target.seq < seq) latestRequests.delete(thread.id)
}

export function historyStopTarget(thread: Pick<ThreadSummary, 'state' | 'historyThrough' | 'stopTarget'>) {
  const target = thread.stopTarget
  if (thread.state !== 'idle' && target && target.seq <= (thread.historyThrough ?? 0)) return target
}

export function trimStopTargets(threads: ThreadSummary[] | null) {
  if (!latestRequests.size && !observed.size) return
  const removed = new Set([...observed.keys(), ...latestRequests.keys()])
  for (const thread of threads ?? []) {
    const { id } = thread
    if (!removed.delete(id)) continue
    const turn = observed.get(id)
    if (
      turn &&
      (thread.projectId !== turn.projectId || thread.historyThrough !== undefined || summaryTurnSeq(thread) >= turn.seq)
    )
      observed.delete(id)
    const request = latestRequests.get(id)
    if (!request) continue
    if (thread.projectId !== request.projectId) latestRequests.delete(id)
    else if (thread.historyThrough !== undefined) {
      if (!sameStopTarget(historyStopTarget(thread), request.target)) latestRequests.delete(id)
    } else if (summaryTurnSeq(thread) > request.target.seq) latestRequests.delete(id)
  }
  for (const id of removed) {
    observed.delete(id)
    latestRequests.delete(id)
  }
}

export function beginStop(thread: ThreadSummary, target: ThreadStopTarget) {
  const key = JSON.stringify([thread.projectId, thread.id, target.seq])
  if (inFlight.has(key)) return null
  const previous = latestRequests.get(thread.id)
  if (previous?.projectId === thread.projectId && previous.target.seq >= target.seq) return null
  const request = { projectId: thread.projectId, target }
  inFlight.add(key)
  latestRequests.set(thread.id, request)
  return (accepted: boolean) => {
    inFlight.delete(key)
    if (latestRequests.get(thread.id) !== request) return false
    if (!accepted || !target.waiting) latestRequests.delete(thread.id)
    return true
  }
}
