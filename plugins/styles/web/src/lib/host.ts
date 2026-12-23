import {
  copyOf,
  HOST_CONTEXT_CHANGED,
  type HostResponse,
  MODAL_DISMISS,
  type ModalDismissReason,
  PAGE_ACTION,
  type PageAction,
  parseHostMessage,
  parseHostResponse,
  REF_DROPPED,
  VIEW_CLOSE,
  VIEW_COMPOSE,
  VIEW_DELEGATE,
  VIEW_MODAL_CHANGED,
  VIEW_OPEN,
  VIEW_OPEN_LINK,
  VIEW_PAGE_ACTIONS,
  VIEW_PARAMS,
  VIEW_PARAMS_CHANGED,
  VIEW_SIZE_CHANGED,
  VIEW_UPDATE_MODEL_CONTEXT,
  VIEW_VISIBILITY,
  type ViewComposeRequest,
  ViewDelegateResult,
  type ViewOpenRequest,
  type ViewParams,
  type ViewRequest,
  type ViewTheme,
} from '@dfs/contracts'
import { createModalStack } from '@dfs/ui/lib/host-modal'
import { followHostLocale } from '@dfs/ui/lib/language'
import { refDropped } from '@dfs/ui/lib/ref-drag'
import { applyViewLayout, DEFAULT_VIEW_LAYOUT, hostLayout } from '@dfs/ui/lib/view-layout'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { hostCopy } from '../copy/lib/host'

export const embedded = typeof window !== 'undefined' && window.parent !== window
export const OPEN_TIMEOUT_MS = 10_000

let hostTheme: ViewTheme | null = null
let hostVisible = true
const listeners = new Set<() => void>()
const visibilityListeners = new Set<() => void>()
const pending = new Map<string, (response: HostResponse) => void>()
const viewParamsListeners = new Set<(params: ViewParams) => void>()
let unclaimedViewParams: ViewParams | null = null
let nextRequest = 1
const pageActionListeners = new Set<(id: string) => void>()
const modals = createModalStack((open) => {
  if (embedded) window.parent.postMessage({ method: VIEW_MODAL_CHANGED, params: { open } }, window.location.origin)
})

if (embedded) applyViewLayout(document.documentElement, DEFAULT_VIEW_LAYOUT)

function onHostMessage(event: MessageEvent) {
  if (event.source !== window.parent || event.origin !== window.location.origin) return
  const response = parseHostResponse(event.data)
  if (response) {
    pending.get(String(response.id))?.(response)
    pending.delete(String(response.id))
    return
  }
  const message = parseHostMessage(event.data)
  if (message?.method === REF_DROPPED) {
    refDropped(message.params.token)
    return
  }
  if (message?.method === MODAL_DISMISS) {
    modals.dismiss(message.params.reason)
    return
  }
  if (message?.method === PAGE_ACTION) {
    for (const listener of pageActionListeners) listener(message.params.id)
    return
  }
  if (message?.method === VIEW_VISIBILITY) {
    if (hostVisible === message.params.visible) return
    hostVisible = message.params.visible
    if (!hostVisible) for (const media of document.querySelectorAll<HTMLMediaElement>('video, audio')) media.pause()
    for (const listener of visibilityListeners) listener()
    return
  }
  if (message?.method === VIEW_PARAMS) {
    unclaimedViewParams = viewParamsListeners.size ? null : message.params.params
    for (const listener of viewParamsListeners) listener(message.params.params)
    return
  }
  if (message?.method !== HOST_CONTEXT_CHANGED) return
  followHostLocale(message.params.locale)
  applyViewLayout(document.documentElement, hostLayout(message.params))
  if (message.params.theme === hostTheme) return
  hostTheme = message.params.theme
  for (const listener of listeners) listener()
}

if (embedded) window.addEventListener('message', onHostMessage)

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

export const isHostVisible = () => hostVisible && document.visibilityState !== 'hidden'

export function useShownInHost() {
  return useSyncExternalStore(subscribeVisibility, () => hostVisible)
}

export function useHostVisible() {
  return useSyncExternalStore(subscribeVisibility, isHostVisible)
}

export function onViewParams(listener: (params: ViewParams) => void) {
  viewParamsListeners.add(listener)
  if (unclaimedViewParams) {
    listener(unclaimedViewParams)
    unclaimedViewParams = null
  }
  return () => {
    viewParamsListeners.delete(listener)
  }
}

export function useHostTheme() {
  return useSyncExternalStore(subscribe, () => hostTheme)
}

const NOT_EMBEDDED = (): string => copyOf(hostCopy).needConsole

function requestHost(request: ViewRequest) {
  return new Promise<unknown>((resolve, reject) => {
    const id = String(request.id)
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(copyOf(hostCopy).noResponse))
    }, OPEN_TIMEOUT_MS)
    pending.set(id, (response) => {
      clearTimeout(timer)
      if ('error' in response) reject(new Error(response.error.message))
      else resolve(response.result)
    })
    window.parent.postMessage(request, window.location.origin)
  })
}

const nextId = () => `styles-${nextRequest++}`

export async function composeInHost(params: ViewComposeRequest['params']) {
  if (!embedded) throw new Error(copyOf(hostCopy).needPanel)
  await requestHost({ method: VIEW_COMPOSE, id: nextId(), params })
}

export async function delegateInHost(params: { title: string; text: string; stoppedNote?: string; audience?: string }) {
  if (!embedded) throw new Error(NOT_EMBEDDED())
  const parsed = ViewDelegateResult.safeParse(await requestHost({ method: VIEW_DELEGATE, id: nextId(), params }))
  if (!parsed.success) throw new Error(copyOf(hostCopy).badReply)
  return parsed.data
}

export async function openLinkInHost(url: string) {
  if (!embedded) throw new Error(NOT_EMBEDDED())
  await requestHost({ method: VIEW_OPEN_LINK, id: nextId(), params: { url } })
}

export async function openViewInHost(params: ViewOpenRequest['params']) {
  if (!embedded) throw new Error(NOT_EMBEDDED())
  await requestHost({ method: VIEW_OPEN, id: nextId(), params })
}

export async function tellHost(text: string, summary: string) {
  if (!embedded) return
  await requestHost({
    method: VIEW_UPDATE_MODEL_CONTEXT,
    id: nextId(),
    params: { content: text ? [{ type: 'text', text }] : [], summary },
  })
}

export function reportHeight(element: HTMLElement) {
  if (!embedded) return () => {}
  let last = -1
  const post = () => {
    const height = Math.ceil(element.getBoundingClientRect().height)
    if (height === last) return
    last = height
    window.parent.postMessage({ method: VIEW_SIZE_CHANGED, params: { height } }, window.location.origin)
  }
  const observer = new ResizeObserver(post)
  observer.observe(element)
  post()
  return () => observer.disconnect()
}

export function closeInHost() {
  window.parent.postMessage({ method: VIEW_CLOSE }, window.location.origin)
}

export function postViewParams(params: ViewParams) {
  if (embedded) window.parent.postMessage({ method: VIEW_PARAMS_CHANGED, params: { params } }, window.location.origin)
}

export function useHostModal(open: boolean, onDismiss: (reason: ModalDismissReason) => void) {
  const latest = useRef(onDismiss)
  latest.current = onDismiss
  useEffect(() => {
    if (!open) return
    return modals.open((reason) => latest.current(reason))
  }, [open])
}

export type PageActionInput = Omit<Partial<PageAction>, 'id' | 'label' | 'icon'> &
  Pick<PageAction, 'id' | 'label' | 'icon'>

function postPageActions(actions: unknown) {
  window.parent.postMessage({ method: VIEW_PAGE_ACTIONS, params: { actions } }, window.location.origin)
}

export function usePageActions(actions: readonly PageActionInput[] | null, onAction: (id: string) => void) {
  const latest = useRef(onAction)
  latest.current = onAction
  const key = JSON.stringify(actions ?? [])
  useEffect(() => {
    if (embedded) postPageActions(JSON.parse(key))
  }, [key])
  useEffect(() => {
    if (!embedded) return
    const listener = (id: string) => latest.current(id)
    pageActionListeners.add(listener)
    return () => {
      pageActionListeners.delete(listener)
      postPageActions([])
    }
  }, [])
}
