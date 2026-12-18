import { parseRemoteRef } from '@dfs/contracts'
import { useMemo, useSyncExternalStore } from 'react'
import type { ProjectSummary, ThreadState, ThreadSummary } from '../../../shared/api'
import { api } from './api'
import { subscribeConsoleEvents } from './events'
import { dropDeletedProject, projectListSnapshot, refreshProjectList, useCachedProjectList } from './projects'
import { reviewScope } from './review-store'
import { summaryTurnSeq, trimStopTargets } from './thread-stops'

function newerSummary(current: ThreadSummary | undefined, incoming: ThreadSummary) {
  if (!current) return incoming
  if (current.historyThrough !== undefined) {
    if (incoming.historyThrough === undefined || incoming.historyThrough > current.historyThrough) return current
    if (incoming.historyThrough === current.historyThrough && current.state === 'idle') return current
  }
  if (incoming.historyThrough !== undefined) return incoming
  const currentSeq = summaryTurnSeq(current)
  const incomingSeq = summaryTurnSeq(incoming)
  if (currentSeq !== incomingSeq) return currentSeq > incomingSeq ? current : incoming
  if (current.updatedAt !== incoming.updatedAt) return current.updatedAt > incoming.updatedAt ? current : incoming
  return (current.lastTurn?.endedAt ?? -1) > (incoming.lastTurn?.endedAt ?? -1) ? current : incoming
}

export function upsertThread(threads: ThreadSummary[] | null, thread: ThreadSummary) {
  const current = threads?.find((candidate) => candidate.id === thread.id)
  if (threads && newerSummary(current, thread) === current) return threads
  const rest = (threads ?? []).filter((candidate) => candidate.id !== thread.id)
  return [thread, ...rest].sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt)
}

export function threadsActivity(threads: readonly ThreadSummary[] | null, current: ThreadState = 'idle'): ThreadState {
  const states = [current, ...(threads ?? []).map((thread) => thread.state)]
  if (states.includes('waiting')) return 'waiting'
  return states.includes('running') ? 'running' : 'idle'
}

export function latestThreadOf(threads: readonly ThreadSummary[] | null, projectId: string) {
  return threads?.find((thread) => thread.projectId === projectId && !thread.archived)?.id ?? null
}

export interface ThreadsSnapshot {
  threads: ThreadSummary[] | null
  error: string | null
  gone: ReadonlySet<string>
  deletedProjects: ReadonlySet<string>
  projectGone: ReadonlyMap<string, string>
}

let snapshot: ThreadsSnapshot = {
  threads: null,
  error: null,
  gone: new Set(),
  deletedProjects: new Set(),
  projectGone: new Map(),
}
let stopEvents: (() => void) | null = null
let requested = 0
let applied = 0
const listeners = new Set<() => void>()

function set(next: ThreadsSnapshot) {
  if (next.threads !== snapshot.threads) trimStopTargets(next.threads)
  snapshot = next
  for (const listener of listeners) listener()
}

export function reloadThreads() {
  const request = ++requested
  return api<ThreadSummary[]>('/api/threads')
    .then((threads) => {
      if (request < applied) return
      applied = request
      const current = new Map(snapshot.threads?.map((thread) => [thread.id, thread]))
      const fresh = threads
        .filter((thread) => !snapshot.gone.has(thread.id))
        .map((thread) => newerSummary(current.get(thread.id), thread))
      set({ ...snapshot, threads: fresh, error: null })
    })
    .catch((error: Error) => {
      if (request >= applied) set({ ...snapshot, error: error.message })
    })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!stopEvents) {
    const refresh = () => {
      void refreshProjectList().catch(() => {})
      void reloadThreads()
    }
    stopEvents = subscribeConsoleEvents({
      onEvent: (event) => {
        if (event.type === 'remote') refresh()
        if (event.type === 'thread' && snapshot.threads) putThread(event.thread)
        if (event.type === 'thread-deleted') forgetThread(event.threadId)
        if (event.type === 'project-deleted') forgetProject(event.projectId)
      },
      onReconnect: refresh,
    })
    void reloadThreads()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size || !stopEvents) return
    stopEvents()
    stopEvents = null
  }
}

export function putThread(thread: ThreadSummary) {
  if (snapshot.gone.has(thread.id)) return
  set({ ...snapshot, threads: upsertThread(snapshot.threads, thread) })
}

export function forgetThread(threadId: string) {
  if (snapshot.gone.has(threadId) && !snapshot.threads?.some((thread) => thread.id === threadId)) return
  const project = snapshot.threads?.find((thread) => thread.id === threadId)?.projectId
  if (project)
    void reviewScope(project, threadId)
      .discard()
      .catch(() => {})
  set({
    ...snapshot,
    threads: snapshot.threads?.filter((thread) => thread.id !== threadId) ?? null,
    gone: new Set(snapshot.gone).add(threadId),
  })
}

export function forgetProject(projectId: string) {
  if (snapshot.deletedProjects.has(projectId)) return
  dropDeletedProject(projectId)
  const doomed = (snapshot.threads ?? []).filter((thread) => thread.projectId === projectId).map((thread) => thread.id)
  for (const threadId of [...doomed, null])
    void reviewScope(projectId, threadId)
      .discard()
      .catch(() => {})
  set({
    ...snapshot,
    threads: snapshot.threads?.filter((thread) => thread.projectId !== projectId) ?? null,
    gone: new Set([...snapshot.gone, ...doomed]),
    projectGone: new Map([...snapshot.projectGone, ...doomed.map((id) => [id, projectId] as const)]),
    deletedProjects: new Set(snapshot.deletedProjects).add(projectId),
  })
}

export function patchThread(threadId: string, change: Partial<ThreadSummary>) {
  if (!snapshot.threads) return
  set({
    ...snapshot,
    threads: snapshot.threads.map((thread) =>
      thread.id === threadId && thread.historyThrough === undefined ? { ...thread, ...change } : thread,
    ),
  })
}

export function currentThreads() {
  return snapshot.threads
}

export function splitHistory(
  threads: ThreadSummary[] | null,
  projects: readonly Pick<ProjectSummary, 'id' | 'remote'>[] | undefined,
) {
  const history: ThreadSummary[] = []
  if (!threads) return { threads, history }
  const listed = new Map(projects?.map((project) => [project.id, project]))
  const current = threads.filter((thread) => {
    if (thread.id.startsWith('thr_delegated_')) return false
    const ref = parseRemoteRef(thread.projectId)
    if (!ref) return true
    if (!ref.machine.startsWith('peer_')) return false
    const project = listed.get(thread.projectId)
    if (project) {
      const remote = project.remote
      return (
        thread.historyThrough !== undefined ||
        !remote ||
        (remote.status !== 'revoked' &&
          remote.status !== 'expired' &&
          remote.scopes.includes('read') &&
          !remote.closedThreads?.includes(thread.id))
      )
    }
    if (projects && thread.historyThrough !== undefined) history.push(thread)
    return false
  })
  let unchanged = current.length === threads.length
  for (const [index, thread] of current.entries()) {
    if (thread.historyThrough !== undefined && thread.state === 'waiting') {
      current[index] = { ...thread, state: 'running' }
      unchanged = false
    }
  }
  return { threads: unchanged ? threads : current, history }
}

export function listedThread(id: string) {
  const thread = snapshot.threads?.find((item) => item.id === id)
  if (thread) return splitHistory([thread], projectListSnapshot()?.projects).threads?.[0]
}

export function useThreads() {
  const state = useSyncExternalStore(subscribe, () => snapshot)
  const projects = useCachedProjectList()?.projects
  const split = useMemo(() => splitHistory(state.threads, projects), [state.threads, projects])
  return { ...state, ...split }
}
