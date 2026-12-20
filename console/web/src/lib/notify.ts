import { copyOf } from '@dfs/contracts'
import { desktopWindow } from '@dfs/contracts/desktop'
import { useSyncExternalStore } from 'react'
import { notifyCopy } from '../copy/lib/notify'

export const NOTIFY_KEY = 'dfs-notify'
export const NOTIFY_WORKER = '/notify-sw.js'
export const NOTIFY_SCOPE = '/notify-sw/'

export const NOTIFY_DENIED = (): string => copyOf(notifyCopy).denied

export const NOTIFY_NEEDS_PERMISSION = (): string => copyOf(notifyCopy).needsPermission

export const NOTIFY_UNDELIVERED = (): string => copyOf(notifyCopy).undelivered

export type NotifySupport = { ok: true } | { ok: false; reason: string }

export interface NotifyState {
  support: NotifySupport
  enabled: boolean
  permission: NotificationPermission | null
  undelivered: boolean
}

export type NotifyPreference = 'on' | 'off' | 'default'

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

export function notifiesFromPage(userAgent = navigator.userAgent) {
  return /\bElectron\//.test(userAgent)
}

function currentSupport() {
  return notifySupport({
    secure: window.isSecureContext,
    origin: location.origin,
    notification: 'Notification' in window,
    serviceWorker: notifiesFromPage() || 'serviceWorker' in navigator,
  })
}

function readPreference(): NotifyPreference | null {
  try {
    const value = localStorage.getItem(NOTIFY_KEY)
    return value === 'on' || value === 'off' || value === 'default' ? value : null
  } catch {
    return null
  }
}

function readEnabled() {
  const preference = readPreference()
  return preference === 'on' || preference === 'default'
}

function writePreference(preference: NotifyPreference) {
  try {
    localStorage.setItem(NOTIFY_KEY, preference)
    return true
  } catch {
    return false
  }
}

function readPermission() {
  return 'Notification' in window ? Notification.permission : null
}

let undelivered = false
let snapshot: NotifyState | null = null
const listeners = new Set<() => void>()

function refresh() {
  const next: NotifyState = {
    support: currentSupport(),
    enabled: readEnabled(),
    permission: readPermission(),
    undelivered,
  }
  if (
    snapshot &&
    snapshot.enabled === next.enabled &&
    snapshot.permission === next.permission &&
    snapshot.undelivered === next.undelivered &&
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

export async function settleNotifyPreference() {
  if (readPreference()) return
  const closedBefore = await navigator.serviceWorker?.getRegistration(NOTIFY_SCOPE).catch(() => undefined)
  if (readPreference()) return
  writePreference(closedBefore ? 'off' : 'default')
  refresh()
}

export type NotifyResult = { ok: true } | { ok: false; error: string }

export async function allowNotify(): Promise<NotifyResult> {
  if (readPermission() === 'default') await Notification.requestPermission()
  refresh()
  if (!notifyActive() || notifiesFromPage()) return { ok: true }
  try {
    await registerWorker()
    return { ok: true }
  } catch (error) {
    return { ok: false, error: copyOf(notifyCopy).swFailed((error as Error).message) }
  }
}

function askDesktop(byHand: boolean) {
  if (!readEnabled() || !currentSupport().ok) return
  void desktopWindow()
    ?.askNotify?.(byHand)
    .catch(() => {})
}

export function askNotifyAfterSend() {
  askDesktop(false)
}

export async function enableNotify(): Promise<NotifyResult> {
  if (!writePreference('on')) return { ok: false, error: copyOf(notifyCopy).saveFailed }
  refresh()
  askDesktop(true)
  return allowNotify()
}

export function disableNotify(): NotifyResult {
  const saved = writePreference('off')
  refresh()
  return saved ? { ok: true } : { ok: false, error: copyOf(notifyCopy).saveFailed }
}

export function startNotifyWorker() {
  if (notifyActive() && !notifiesFromPage()) registerWorker().catch(() => {})
}

export function reportDelivery(delivered: boolean) {
  undelivered = !delivered
  refresh()
}
