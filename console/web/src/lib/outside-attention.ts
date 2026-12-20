import { desktopWindow } from '@dfs/contracts/desktop'
import { useEffect, useRef } from 'react'
import type { LastReply, PendingApprovalView, ThreadState, ThreadSummary } from '../../../shared/api'
import { api } from './api'
import {
  finishedLead,
  notificationTag,
  type TabPresence,
  type ThreadChanges,
  threadChanges,
  threadStates,
  unattended,
  waitingLead,
} from './attention'
import {
  notifiesFromPage,
  notifyActive,
  notifyWorker,
  reportDelivery,
  settleNotifyPreference,
  startNotifyWorker,
} from './notify'
import { navigate } from './router'
import { parseRoute, threadPath } from './routes'
import { shortTitle } from './thread-title'

const PRESENCE_CHANNEL = 'dfs-console-presence'
const SENDER_LOCK = 'dfs-console-notifier'
const PRESENCE_WAIT_MS = 250
const SHOWN_WAIT_MS = 5000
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

function openThread(threadId: string) {
  const path = threadPath(threadId)
  if (location.pathname !== path) navigate(path)
}

const pageNotices = new Map<string, Notification>()

export function showFromPage(title: string, body: string, threadId: string) {
  pageNotices.get(threadId)?.close()
  const notice = new Notification(title, { body })
  pageNotices.set(threadId, notice)
  notice.onclose = () => {
    if (pageNotices.get(threadId) === notice) pageNotices.delete(threadId)
  }
  notice.onclick = () => {
    notice.close()
    const shell = desktopWindow()
    if (shell) void shell.show().catch(() => window.focus())
    else window.focus()
    openThread(threadId)
  }
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Not shown')), SHOWN_WAIT_MS)
    notice.onshow = () => {
      window.clearTimeout(timer)
      resolve()
    }
    notice.onerror = () => {
      window.clearTimeout(timer)
      reject(new Error('Not shown'))
    }
  })
}

async function show(thread: ThreadSummary, body: string) {
  const title = shortTitle(thread.title)
  if (notifiesFromPage()) return showFromPage(title, body, thread.id)
  const registration = await notifyWorker()
  await registration.showNotification(title, {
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
  for (const job of jobs) {
    await show(job.thread, await job.body()).then(
      () => reportDelivery(true),
      () => reportDelivery(false),
    )
  }
}

function onWorkerMessage(event: MessageEvent<{ type?: string; threadId?: unknown }>) {
  if (event.data?.type !== OPEN_THREAD_MESSAGE || typeof event.data.threadId !== 'string') return
  openThread(event.data.threadId)
}

export function useOutsideAttention(threads: ThreadSummary[] | null) {
  const previous = useRef<Map<string, ThreadState> | null>(null)

  useEffect(() => {
    startPresence()
    void settleNotifyPreference().then(startNotifyWorker)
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
    if (changes.waiting.length || changes.finished.length) void notifyChanges(changes)
  }, [threads])
}
