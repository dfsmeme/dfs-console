import {
  formatPageApi,
  isMaintenanceBody,
  isStalePageBody,
  MAINTENANCE_STATUS,
  PAGE_API_HEADER,
  STALE_PAGE_STATUS,
  WRITE_ID_HEADER,
} from '@dfs/contracts/page-version'

export const STALE_PAGE_MESSAGE = 'ui/stale-page'
export const MAINTENANCE_MESSAGE = 'ui/maintenance'
export const UNSAVED_READY_MESSAGE = 'ui/unsaved-ready'
export const KEEP_UNSAVED_MESSAGE = 'ui/keep-unsaved'
export const KEPT_UNSAVED_MESSAGE = 'ui/kept-unsaved'
export const KEEP_WAIT_MS = 1500

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const versions: Record<string, number> = {}
const listeners = new Set<() => void>()
const maintenanceListeners = new Set<() => void>()
const keepers = new Set<() => boolean>()
const frames = new Set<Window>()
let installed = false
let leaving = false
let nextAsk = 1

export function setPageApi(next: Readonly<Record<string, number>>) {
  for (const [name, version] of Object.entries(next)) if (!(name in versions)) versions[name] = version
}

export function pageApi(): Readonly<Record<string, number>> {
  return versions
}

export function newWriteId() {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

export function isGuardedWrite(method: string, url: URL, origin: string) {
  return !SAFE_METHODS.has(method.toUpperCase()) && url.origin === origin && url.pathname.includes('/api/')
}

export function stampHeaders(headers: HeadersInit | undefined) {
  const stamped = new Headers(headers)
  const api = formatPageApi(versions)
  if (api && !stamped.has(PAGE_API_HEADER)) stamped.set(PAGE_API_HEADER, api)
  if (!stamped.has(WRITE_ID_HEADER)) stamped.set(WRITE_ID_HEADER, newWriteId())
  return stamped
}

export function carriedHeaders(headers: Headers) {
  const out: Record<string, string> = {}
  for (const name of [PAGE_API_HEADER, WRITE_ID_HEADER]) {
    const value = headers.get(name)
    if (value) out[name] = value
  }
  return out
}

export function onStalePage(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function noticeStalePage() {
  for (const listener of listeners) listener()
  if (typeof window !== 'undefined' && window.top && window.top !== window)
    window.top.postMessage({ method: STALE_PAGE_MESSAGE }, location.origin)
}

export function onMaintenance(listener: () => void) {
  maintenanceListeners.add(listener)
  return () => {
    maintenanceListeners.delete(listener)
  }
}

export function noticeMaintenance() {
  for (const listener of maintenanceListeners) listener()
  if (typeof window !== 'undefined' && window.top && window.top !== window)
    window.top.postMessage({ method: MAINTENANCE_MESSAGE }, location.origin)
}

const watched = new WeakSet<Response>()

export function watchStale(res: Response) {
  if (watched.has(res)) return res
  watched.add(res)
  if (res.status === STALE_PAGE_STATUS)
    void res
      .clone()
      .json()
      .then((body: unknown) => {
        if (isStalePageBody(body)) noticeStalePage()
      })
      .catch(() => {})
  if (res.status === MAINTENANCE_STATUS)
    void res
      .clone()
      .json()
      .then((body: unknown) => {
        if (isMaintenanceBody(body)) noticeMaintenance()
      })
      .catch(() => {})
  return res
}

export function installPageVersion(next: Readonly<Record<string, number>>) {
  setPageApi(next)
  if (installed || typeof window === 'undefined') return
  installed = true
  trackFrames()
  if (window.parent !== window) answerParent()
  const original = window.fetch.bind(window)
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : null
    const method = init?.method ?? request?.method ?? 'GET'
    let url: URL
    try {
      url = new URL(request ? request.url : String(input), location.href)
    } catch {
      return original(input, init)
    }
    if (!isGuardedWrite(method, url, location.origin)) return original(input, init)
    const headers = stampHeaders(init?.headers ?? request?.headers)
    return original(input, { ...init, headers }).then(watchStale)
  }
}

export function registerUnsaved(keep: () => boolean) {
  keepers.add(keep)
  return () => {
    keepers.delete(keep)
  }
}

export function keepUnsavedHere() {
  let unsaved = false
  for (const keep of keepers) {
    try {
      if (keep()) unsaved = true
    } catch {
      unsaved = true
    }
  }
  return unsaved
}

function messageOf(data: unknown) {
  return data && typeof data === 'object'
    ? (data as { method?: unknown; id?: unknown; unsaved?: unknown; reloading?: unknown })
    : null
}

function answerParent() {
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || event.origin !== location.origin) return
    const message = messageOf(event.data)
    if (message?.method !== KEEP_UNSAVED_MESSAGE || typeof message.id !== 'number') return
    if (message.reloading === true) leaving = true
    window.parent.postMessage(
      { method: KEPT_UNSAVED_MESSAGE, id: message.id, unsaved: keepUnsavedHere() },
      location.origin,
    )
  })
  window.parent.postMessage({ method: UNSAVED_READY_MESSAGE }, location.origin)
}

function trackFrames() {
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || !event.source || event.source === window) return
    if (messageOf(event.data)?.method === UNSAVED_READY_MESSAGE) frames.add(event.source as Window)
  })
}

function liveFrames() {
  if (typeof document === 'undefined') return []
  const shown = new Set<Window>()
  for (const frame of document.querySelectorAll('iframe')) if (frame.contentWindow) shown.add(frame.contentWindow)
  for (const frame of frames) if (frame.closed || !shown.has(frame)) frames.delete(frame)
  return [...frames]
}

export function leavingForUpdate() {
  return leaving
}

export function keepUnsaved({ waitMs = KEEP_WAIT_MS, reloading = false } = {}): Promise<boolean> {
  const here = keepUnsavedHere()
  const asked = liveFrames()
  if (!asked.length) return Promise.resolve(here)
  const id = nextAsk++
  return new Promise((resolve) => {
    const waiting = new Set(asked)
    let unsaved = here
    const finish = () => {
      window.removeEventListener('message', onReply)
      clearTimeout(timer)
      resolve(unsaved || waiting.size > 0)
    }
    const onReply = (event: MessageEvent) => {
      const message = messageOf(event.data)
      if (event.origin !== location.origin || message?.method !== KEPT_UNSAVED_MESSAGE || message.id !== id) return
      if (!waiting.delete(event.source as Window)) return
      if (message.unsaved !== false) unsaved = true
      if (!waiting.size) finish()
    }
    const timer = setTimeout(finish, waitMs)
    window.addEventListener('message', onReply)
    for (const frame of asked) frame.postMessage({ method: KEEP_UNSAVED_MESSAGE, id, reloading }, location.origin)
  })
}
