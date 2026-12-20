import { desktopWindow } from '@dfs/contracts/desktop'
import { useEffect, useRef } from 'react'
import type { ThreadSummary } from '../../../shared/api'
import {
  finishedLead,
  notificationTag,
  sameActivity,
  type TabPresence,
  type ThreadActivity,
  threadChanges,
  unattended,
  waitingLead,
} from './attention'
import { fetchReplyLead } from './needs-reason'
import {
  notifiesFromPage,
  notifyActive,
  notifyWorker,
  reportDelivery,
  settleNotifyPreference,
  startNotifyWorker,
} from './notify'
import { pendingApprovals } from './pending-approvals'
import { navigate } from './router'
import { parseRoute, threadPath } from './routes'
import { shortTitle } from './thread-title'
import { listedThread } from './threads'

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

async function show(current: () => ThreadSummary | undefined) {
  const registration = notifiesFromPage() ? null : await notifyWorker()
  let thread = current()
  while (thread) {
    let body: string
    if (thread.state === 'waiting') {
      const pending = await pendingApprovals(thread)
      const latest = current()
      if (latest !== thread) {
        thread = latest
        continue
      }
      if (!pending?.length) return
      body = waitingLead(pending[0].request)
    } else {
      const lead = await fetchReplyLead(thread)
      thread = current()
      if (!thread || lead === undefined) return
      body = finishedLead(lead)
    }
    const title = shortTitle(thread.title)
    if (!registration) await showFromPage(title, body, thread.id)
    else
      await registration.showNotification(title, {
        body,
        tag: notificationTag(thread.id),
        renotify: true,
        data: { threadId: thread.id },
      } as NotificationOptions)
    reportDelivery(true)
    return
  }
}

async function notifyChanges(notices: ThreadActivity[], active: (activity: ThreadActivity) => boolean) {
  if (!sender || !notifyActive()) return
  const tabs = await allTabs()
  for (const notice of notices) {
    if (!unattended(tabs, notice.id)) continue
    const current = () => {
      if (!active(notice) || !notifyActive() || !unattended([presence()], notice.id)) return
      const thread = listedThread(notice.id)
      if (thread && sameActivity(notice, thread)) return thread
    }
    if (current()) await show(current).catch(() => reportDelivery(false))
  }
}

function onWorkerMessage(event: MessageEvent<{ type?: string; threadId?: unknown }>) {
  if (event.data?.type !== OPEN_THREAD_MESSAGE || typeof event.data.threadId !== 'string') return
  openThread(event.data.threadId)
}

export function useOutsideAttention(threads: ThreadSummary[] | null) {
  const previous = useRef<Map<string, ThreadActivity>>(new Map())

  useEffect(() => {
    startPresence()
    void settleNotifyPreference().then(startNotifyWorker)
    const workers = navigator.serviceWorker
    workers?.addEventListener('message', onWorkerMessage)
    workers?.startMessages()
    return () => {
      previous.current.clear()
      workers?.removeEventListener('message', onWorkerMessage)
    }
  }, [])

  useEffect(() => {
    const { states, notices } = threadChanges(previous.current, threads ?? [])
    previous.current = states
    if (notices.length) void notifyChanges(notices, (notice) => previous.current.get(notice.id) === notice)
  }, [threads])
}
