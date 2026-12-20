import {
  copyOf,
  HOST_CONTEXT_CHANGED,
  type HostResponse,
  MODAL_DISMISS,
  type ModalDismissReason,
  parseHostMessage,
  parseHostResponse,
  VIEW_COMPOSE,
  VIEW_MODAL_CHANGED,
  VIEW_OPEN,
  VIEW_PARAMS,
  VIEW_VISIBILITY,
  type ViewComposeRequest,
  type ViewOpenRequest,
  type ViewParams,
  type ViewRequest,
  type ViewTheme,
} from '@dfs/contracts'
import { useWindowBar } from '@dfs/ui/lib/host'
import { createModalStack } from '@dfs/ui/lib/host-modal'
import { followHostLocale } from '@dfs/ui/lib/language'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { hostCopy } from '../copy/lib/host'
import { applyBottomInset, applyViewLayout, DEFAULT_VIEW_LAYOUT, hostBottomInset, hostLayout } from './view-layout'

export const embedded = window.parent !== window

if (embedded) applyViewLayout(document.documentElement, DEFAULT_VIEW_LAYOUT)

export const COMPOSE_TIMEOUT_MS = 10_000
export const NOT_EMBEDDED_MESSAGE = (): string => copyOf(hostCopy).needConsole

export type ComposeParams = ViewComposeRequest['params']

let hostTheme: ViewTheme | null = null
const listeners = new Set<() => void>()
const viewParamsListeners = new Set<(params: ViewParams) => void>()
const viewParamsObservers = new Set<(params: ViewParams) => void>()
let unclaimedViewParams: ViewParams | null = null
let hostVisible = true
const visibilityListeners = new Set<() => void>()
const pending = new Map<string, { resolve: (response: HostResponse) => void }>()
let nextRequest = 1
const modals = createModalStack((open) => {
  if (embedded) window.parent.postMessage({ method: VIEW_MODAL_CHANGED, params: { open } }, window.location.origin)
})

function emit() {
  for (const listener of listeners) listener()
}

window.addEventListener('message', (event) => {
  if (!embedded || event.source !== window.parent || event.origin !== window.location.origin) return
  const response = parseHostResponse(event.data)
  if (response) {
    const key = String(response.id)
    pending.get(key)?.resolve(response)
    pending.delete(key)
    return
  }
  const message = parseHostMessage(event.data)
  if (message?.method === MODAL_DISMISS) {
    modals.dismiss(message.params.reason)
    return
  }
  if (message?.method === VIEW_VISIBILITY) {
    if (hostVisible === message.params.visible) return
    hostVisible = message.params.visible
    for (const listener of visibilityListeners) listener()
    return
  }
  if (message?.method === VIEW_PARAMS) {
    unclaimedViewParams = viewParamsListeners.size ? null : message.params.params
    for (const observer of viewParamsObservers) observer(message.params.params)
    for (const listener of viewParamsListeners) listener(message.params.params)
    return
  }
  if (message?.method !== HOST_CONTEXT_CHANGED) return
  followHostLocale(message.params.locale)
  applyViewLayout(document.documentElement, hostLayout(message.params))
  applyBottomInset(document.documentElement, hostBottomInset(message.params))
  if (message.params.theme === hostTheme) return
  hostTheme = message.params.theme
  emit()
})

export function onViewParams(listener: (params: ViewParams) => void) {
  viewParamsListeners.add(listener)
  if (unclaimedViewParams) {
    const params = unclaimedViewParams
    listener(params)
    setTimeout(() => {
      if (unclaimedViewParams === params) unclaimedViewParams = null
    })
  }
  return () => {
    viewParamsListeners.delete(listener)
  }
}

export function observeViewParams(observer: (params: ViewParams) => void) {
  viewParamsObservers.add(observer)
  return () => {
    viewParamsObservers.delete(observer)
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function subscribeVisibility(listener: () => void) {
  visibilityListeners.add(listener)
  document.addEventListener('visibilitychange', listener)
  return () => {
    visibilityListeners.delete(listener)
    document.removeEventListener('visibilitychange', listener)
  }
}

export function useWindowBarStyle() {
  const bar = useWindowBar()
  return bar ? { height: bar.height, paddingInlineStart: bar.left, paddingInlineEnd: bar.right } : undefined
}

export function useHostVisible() {
  return useSyncExternalStore(subscribeVisibility, () => hostVisible && document.visibilityState !== 'hidden')
}

export function useHostTheme() {
  return useSyncExternalStore(subscribe, () => hostTheme)
}

function requestHost(request: ViewRequest, timeoutMs: number, timeoutMessage: string) {
  return new Promise<HostResponse>((resolve, reject) => {
    const key = String(request.id)
    const timer = setTimeout(() => {
      pending.delete(key)
      reject(new Error(timeoutMessage))
    }, timeoutMs)
    pending.set(key, {
      resolve: (response) => {
        clearTimeout(timer)
        resolve(response)
      },
    })
    window.parent.postMessage(request, window.location.origin)
  })
}

let composeContext: string | null = null
let effectKey: string | undefined
export function reviewContext() {
  return { composeContext, effectKey }
}

export function setComposeContext(text: string | null, key?: string) {
  effectKey = key
  composeContext = text
}

export async function composeInHost(params: ComposeParams, timeoutMs = COMPOSE_TIMEOUT_MS) {
  if (!embedded) throw new Error(NOT_EMBEDDED_MESSAGE())
  const id = `editor-view-${nextRequest++}`
  const text = composeContext ? `${composeContext}\n${params.text}` : params.text
  const request: ViewComposeRequest = { method: VIEW_COMPOSE, id, params: { ...params, text } }
  const response = await requestHost(request, timeoutMs, copyOf(hostCopy).silent)
  if (!('result' in response)) throw new Error(response.error.message)
  if (!('composed' in response.result)) throw new Error(copyOf(hostCopy).badReply)
}

export async function openViewInHost(params: ViewOpenRequest['params']) {
  if (!embedded) throw new Error(copyOf(hostCopy).jumpNeedConsole)
  const id = `editor-view-${nextRequest++}`
  const request: ViewOpenRequest = { method: VIEW_OPEN, id, params }
  const response = await requestHost(request, COMPOSE_TIMEOUT_MS, copyOf(hostCopy).silent)
  if (!('result' in response)) throw new Error(response.error.message)
}

export function useHostModal(open: boolean, onDismiss: (reason: ModalDismissReason) => void) {
  const latest = useRef(onDismiss)
  latest.current = onDismiss
  useEffect(() => {
    if (!open) return
    return modals.open((reason) => latest.current(reason))
  }, [open])
}
