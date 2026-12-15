import { useSyncExternalStore } from 'react'
import type { ThreadState, ThreadSummary } from '../../../shared/api'
import { api } from './api'
import { subscribeConsoleEvents } from './events'
import { dropDeletedProject } from './projects'
import { reviewScope } from './review-store'

function newerSummary(current: ThreadSummary | undefined, incoming: ThreadSummary) {
  if (!current) return incoming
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
const listeners = new Set<() => void>()

function set(next: ThreadsSnapshot) {
  snapshot = next
  for (const listener of listeners) listener()
}

export function reloadThreads() {
  return api<ThreadSummary[]>('/api/threads')
    .then((threads) => {
      const current = new Map(snapshot.threads?.map((thread) => [thread.id, thread]))
      const fresh = threads
        .filter((thread) => !snapshot.gone.has(thread.id))
        .map((thread) => newerSummary(current.get(thread.id), thread))
      set({ ...snapshot, threads: fresh, error: null })
    })
    .catch((error: Error) => set({ ...snapshot, error: error.message }))
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!stopEvents) {
    stopEvents = subscribeConsoleEvents({
      onEvent: (event) => {
        if (event.type === 'thread' && snapshot.threads) putThread(event.thread)
        if (event.type === 'thread-deleted') forgetThread(event.threadId)
        if (event.type === 'project-deleted') forgetProject(event.projectId)
      },
      onReconnect: () => void reloadThreads(),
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
    threads: snapshot.threads.map((thread) => (thread.id === threadId ? { ...thread, ...change } : thread)),
  })
}

export function currentThreads() {
  return snapshot.threads
}

export function useThreads() {
  return useSyncExternalStore(subscribe, () => snapshot)
}
