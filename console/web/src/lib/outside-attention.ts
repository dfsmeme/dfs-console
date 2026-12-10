import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { LastReply, PendingApprovalView, ThreadState, ThreadSummary } from '../../../shared/api'
import { api } from './api'
import {
  finishedLead,
  notificationTag,
  type TabPresence,
  type ThreadChanges,
  threadChanges,
  threadStates,
  titlePrefix,
  unattended,
  waitingLead,
} from './attention'
import { notifyActive, notifyWorker, startNotifyWorker } from './notify'
import { setTitlePrefix } from './page-title'
import { navigate } from './router'
import { parseRoute, threadPath } from './routes'
import { threadsAttention } from './thread-switcher'
import { shortTitle } from './thread-title'

const PRESENCE_CHANNEL = 'dfs-console-presence'
const SENDER_LOCK = 'dfs-console-notifier'
const PRESENCE_WAIT_MS = 250
const OPEN_THREAD_MESSAGE = 'dfs-open-thread'

type PresenceMessage = { type: 'ask'; id: string } | { type: 'presence'; id: string; presence: TabPresence }

function isForeground() {
  return document.visibilityState === 'visible' && document.hasFocus()
}

function shownThread() {
  const route = parseRoute(location.pathname, location.search)
  if (route.kind === 'thread') return route.threadId
  return route.kind === 'project' ? route.threadId : null
}

function presence(): TabPresence {
  return { foreground: isForeground(), visible: document.visibilityState === 'visible', threadId: shownThread() }
}

function subscribeForeground(onChange: () => void) {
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

function useForeground() {
  return useSyncExternalStore(subscribeForeground, isForeground)
}

let sender = false
let channel: BroadcastChannel | null = null
const answers = new Map<string, TabPresence[]>()

function startPresence() {
  if (channel || typeof BroadcastChannel === 'undefined') return
  const opened = new BroadcastChannel(PRESENCE_CHANNEL)
  channel = opened
  opened.onmessage = (event: MessageEvent<PresenceMessage>) => {
    const message = event.data
    if (message?.type === 'ask') opened.postMessage({ type: 'presence', id: message.id, presence: presence() })
    else if (message?.type === 'presence') answers.get(message.id)?.push(message.presence)
  }
  navigator.locks
    ?.request(SENDER_LOCK, () => {
      sender = true
      return new Promise<never>(() => {})
    })
    .catch(() => {})
}

async function allTabs() {
  const own = presence()
  if (!channel) return [own]
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const replies: TabPresence[] = []
  answers.set(id, replies)
  channel.postMessage({ type: 'ask', id } satisfies PresenceMessage)
  await new Promise((resolve) => window.setTimeout(resolve, PRESENCE_WAIT_MS))
  answers.delete(id)
  return [own, ...replies]
}

async function waitingBody(threadId: string) {
  const pending = await api<PendingApprovalView[]>(`/api/threads/${encodeURIComponent(threadId)}/approvals`).catch(
    () => [],
  )
  return waitingLead(pending[0]?.request ?? null)
}

async function finishedBody(threadId: string) {
  const reply = await api<LastReply>(`/api/threads/${encodeURIComponent(threadId)}/last-reply`).catch(() => null)
  return finishedLead(reply?.lead ?? null)
}

async function show(thread: ThreadSummary, body: string) {
  const registration = await notifyWorker()
  await registration.showNotification(shortTitle(thread.title), {
    body,
    tag: notificationTag(thread.id),
    renotify: true,
    data: { threadId: thread.id },
  } as NotificationOptions)
}

async function notifyChanges(changes: ThreadChanges) {
  if (!sender || !notifyActive()) return
  const tabs = await allTabs()
  const jobs = [
    ...changes.waiting.map((thread) => ({ thread, body: () => waitingBody(thread.id) })),
    ...changes.finished.map((thread) => ({ thread, body: () => finishedBody(thread.id) })),
  ].filter(({ thread }) => unattended(tabs, thread.id))
  for (const job of jobs) await show(job.thread, await job.body()).catch(() => {})
}

function onWorkerMessage(event: MessageEvent<{ type?: string; threadId?: unknown }>) {
  if (event.data?.type !== OPEN_THREAD_MESSAGE || typeof event.data.threadId !== 'string') return
  const path = threadPath(event.data.threadId)
  if (location.pathname !== path) navigate(path)
}

export function useOutsideAttention(threads: ThreadSummary[] | null) {
  const foreground = useForeground()
  const previous = useRef<Map<string, ThreadState> | null>(null)
  const [done, setDone] = useState<ReadonlySet<string>>(() => new Set())

  useEffect(() => {
    startPresence()
    startNotifyWorker()
    const workers = navigator.serviceWorker
    if (!workers) return
    workers.addEventListener('message', onWorkerMessage)
    workers.startMessages()
    return () => workers.removeEventListener('message', onWorkerMessage)
  }, [])

  useEffect(() => {
    if (!threads) return
    const changes = threadChanges(previous.current, threads)
    previous.current = threadStates(threads)
    const own = [presence()]
    const unseen = changes.finished.filter((thread) => unattended(own, thread.id)).map((thread) => thread.id)
    if (unseen.length) setDone((current) => new Set([...current, ...unseen]))
    if (changes.waiting.length || changes.finished.length) void notifyChanges(changes)
  }, [threads])

  useEffect(() => {
    if (foreground) setDone(new Set())
  }, [foreground])

  const waiting = threadsAttention(threads).waiting
  useEffect(() => {
    setTitlePrefix(foreground ? '' : titlePrefix(waiting, done.size > 0))
  }, [foreground, waiting, done])
}
