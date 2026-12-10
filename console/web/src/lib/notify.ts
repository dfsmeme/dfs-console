import { copyOf } from '@dfs/contracts'
import { useSyncExternalStore } from 'react'
import { notifyCopy } from '../copy/lib/notify'

export const NOTIFY_KEY = 'dfs-notify'
export const NOTIFY_WORKER = '/notify-sw.js'
export const NOTIFY_SCOPE = '/notify-sw/'

export const NOTIFY_DENIED = (): string => copyOf(notifyCopy).denied

export const NOTIFY_DISMISSED = (): string => copyOf(notifyCopy).dismissed

export type NotifySupport = { ok: true } | { ok: false; reason: string }

export interface NotifyState {
  support: NotifySupport
  enabled: boolean
  permission: NotificationPermission | null
}

export function notifySupport(env: {
  secure: boolean
  origin: string
  notification: boolean
  serviceWorker: boolean
}): NotifySupport {
  if (!env.secure)
    return {
      ok: false,
      reason: copyOf(notifyCopy).needsHttps(env.origin),
    }
  if (!env.notification || !env.serviceWorker) return { ok: false, reason: copyOf(notifyCopy).unsupported }
  return { ok: true }
}

function currentSupport() {
  return notifySupport({
    secure: window.isSecureContext,
    origin: location.origin,
    notification: 'Notification' in window,
    serviceWorker: 'serviceWorker' in navigator,
  })
}

function readEnabled() {
  try {
    return localStorage.getItem(NOTIFY_KEY) === 'on'
  } catch {
    return false
  }
}

function writeEnabled(on: boolean) {
  try {
    if (on) localStorage.setItem(NOTIFY_KEY, 'on')
    else localStorage.removeItem(NOTIFY_KEY)
    return true
  } catch {
    return false
  }
}

function readPermission() {
  return 'Notification' in window ? Notification.permission : null
}

let snapshot: NotifyState | null = null
const listeners = new Set<() => void>()

function refresh() {
  const next: NotifyState = { support: currentSupport(), enabled: readEnabled(), permission: readPermission() }
  if (
    snapshot &&
    snapshot.enabled === next.enabled &&
    snapshot.permission === next.permission &&
    snapshot.support.ok === next.support.ok
  )
    return
  snapshot = next
  for (const listener of listeners) listener()
}

function onStorage(event: StorageEvent) {
  if (event.key === NOTIFY_KEY || event.key === null) refresh()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size) return
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('focus', refresh)
    document.removeEventListener('visibilitychange', refresh)
  }
}

function getSnapshot() {
  if (!snapshot) refresh()
  return snapshot as NotifyState
}

export function useNotifyState() {
  return useSyncExternalStore(subscribe, getSnapshot)
}

export function notifyActive() {
  return readEnabled() && currentSupport().ok && readPermission() === 'granted'
}

function registerWorker() {
  return navigator.serviceWorker.register(NOTIFY_WORKER, { scope: NOTIFY_SCOPE })
}

export async function notifyWorker() {
  return (await navigator.serviceWorker.getRegistration(NOTIFY_SCOPE)) ?? registerWorker()
}

export type EnableResult = { ok: true } | { ok: false; error: string }

export async function enableNotify(): Promise<EnableResult> {
  const support = currentSupport()
  if (!support.ok) return { ok: false, error: support.reason }
  const permission =
    Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission
  refresh()
  if (permission === 'default') return { ok: false, error: NOTIFY_DISMISSED() }
  if (permission !== 'granted') return { ok: false, error: NOTIFY_DENIED() }
  try {
    await registerWorker()
  } catch (error) {
    return { ok: false, error: copyOf(notifyCopy).swFailed((error as Error).message) }
  }
  if (!writeEnabled(true)) return { ok: false, error: copyOf(notifyCopy).saveFailed }
  refresh()
  return { ok: true }
}

export function disableNotify() {
  writeEnabled(false)
  refresh()
}

export function startNotifyWorker() {
  if (notifyActive()) registerWorker().catch(() => {})
}
