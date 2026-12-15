import {
  CITATION_AVAILABILITY,
  CITE,
  COMPOSE_SENT,
  type ComposeSent,
  copyOf,
  HOST_CONTEXT_CHANGED,
  type HostContextChanged,
  type HostResponse,
  MODAL_DISMISS,
  MODEL_CONTEXT_SENT,
  type ModalDismissReason,
  type ModelContextSent,
  parseHostMessage,
  parseHostResponse,
  REF_DROPPED,
  REVIEW_CHANGED,
  type ReviewMark,
  VIEW_COMPOSE,
  VIEW_MODAL_CHANGED,
  VIEW_OPEN,
  VIEW_PARAMS,
  VIEW_REVIEW,
  VIEW_UPDATE_MODEL_CONTEXT,
  VIEW_VISIBILITY,
  VIEW_WINDOW_BAR,
  type ViewComposeRequest,
  type ViewOpenRequest,
  type ViewParams,
  type ViewRequest,
  type ViewReviewRequest,
  type ViewTheme,
} from '@dfs/contracts'
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { hostCopy } from '../copy/lib/host'
import { citationReceiver } from './citation'
import { createModalStack } from './host-modal'
import { followHostLocale } from './language'
import { pluginId, pluginNames } from './plugin-page'
import { refDropped } from './ref-drag'
import { applyBottomInset, applyViewLayout, DEFAULT_VIEW_LAYOUT, hostBottomInset, hostLayout } from './view-layout'

export const embedded = window.parent !== window

if (embedded) applyViewLayout(document.documentElement, DEFAULT_VIEW_LAYOUT)

export const HOST_TIMEOUT_MS = 10_000
export const NOT_EMBEDDED_MESSAGE = (): string => copyOf(hostCopy).needConsole(pluginNames().noun)

export type ComposeParams = ViewComposeRequest['params']

let hostTheme: ViewTheme | null = null
let hostContext: HostContextChanged['params'] | null = null
const contextListeners = new Set<(params: HostContextChanged['params']) => void>()
const reviewListeners = new Set<(marks: ReviewMark[]) => void>()

export function onReviewChanged(listener: (marks: ReviewMark[]) => void) {
  reviewListeners.add(listener)
  if (embedded) void reviewInHost({ kind: 'subscribe' }).catch(() => {})
  return () => {
    reviewListeners.delete(listener)
  }
}

export async function reviewInHost(params: ViewReviewRequest['params']) {
  if (!embedded) throw new Error(NOT_EMBEDDED_MESSAGE())
  const response = await requestHost({ method: VIEW_REVIEW, id: nextId(), params })
  if (!('result' in response)) throw new Error(response.error.message)
  if (!('count' in response.result)) throw new Error(copyOf(hostCopy).silent)
  return response.result
}

const themeListeners = new Set<() => void>()
const sentListeners = new Set<(params: ComposeSent['params']) => void>()
const contextSentListeners = new Set<(params: ModelContextSent['params']) => void>()
const shownListeners = new Set<() => void>()
const hiddenListeners = new Set<() => void>()
let cite: ReturnType<typeof citationReceiver> | null = null

export function useCitation(handler: (() => void) | null) {
  const current = useRef(handler)
  useLayoutEffect(() => {
    current.current = handler
  }, [handler])
  const enabled = handler !== null
  useLayoutEffect(() => {
    if (!embedded || !enabled) return
    const registration = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('')
    const notify = (enabled: boolean) =>
      window.parent.postMessage(
        { method: CITATION_AVAILABILITY, params: { registration, enabled } },
        window.location.origin,
      )
    const receive = citationReceiver(registration, () => current.current?.())
    cite = receive
    const unsubscribe = onHostContext(() => notify(true))
    return () => {
      unsubscribe()
      if (cite === receive) cite = null
      notify(false)
    }
  }, [enabled])
}

const viewParamsListeners = new Set<(params: ViewParams) => void>()
let unclaimedViewParams: ViewParams | null = null
const pending = new Map<string, (response: HostResponse) => void>()
let nextRequest = 1
const modals = createModalStack((open) => {
  if (embedded) window.parent.postMessage({ method: VIEW_MODAL_CHANGED, params: { open } }, window.location.origin)
})

window.addEventListener('message', (event) => {
  if (!embedded || event.source !== window.parent || event.origin !== window.location.origin) return
  const response = parseHostResponse(event.data)
  if (response) {
    pending.get(String(response.id))?.(response)
    pending.delete(String(response.id))
    return
  }
  const message = parseHostMessage(event.data)
  if (message?.method === CITE) {
    cite?.(message.params)
    return
  }
  if (message?.method === REVIEW_CHANGED) {
    for (const listener of reviewListeners) listener(message.params.marks)
    return
  }
  if (message?.method === REF_DROPPED) {
    refDropped(message.params.token)
    return
  }
  if (message?.method === MODAL_DISMISS) {
    modals.dismiss(message.params.reason)
    return
  }
  if (message?.method === COMPOSE_SENT) {
    for (const listener of sentListeners) listener(message.params)
    return
  }
  if (message?.method === MODEL_CONTEXT_SENT) {
    for (const listener of contextSentListeners) listener(message.params)
    return
  }
  if (message?.method === VIEW_VISIBILITY) {
    for (const listener of message.params.visible ? shownListeners : hiddenListeners) listener()
    return
  }
  if (message?.method === VIEW_PARAMS) {
    unclaimedViewParams = viewParamsListeners.size ? null : message.params.params
    for (const listener of viewParamsListeners) listener(message.params.params)
    return
  }
  if (message?.method !== HOST_CONTEXT_CHANGED) return
  followHostLocale(message.params.locale)
  hostContext = message.params
  for (const listener of contextListeners) listener(message.params)
  applyViewLayout(document.documentElement, hostLayout(message.params))
  applyBottomInset(document.documentElement, hostBottomInset(message.params))
  if (message.params.theme === hostTheme) return
  hostTheme = message.params.theme
  for (const listener of themeListeners) listener()
})

function subscribeTheme(listener: () => void) {
  themeListeners.add(listener)
  return () => {
    themeListeners.delete(listener)
  }
}

export function useHostTheme() {
  return useSyncExternalStore(subscribeTheme, () => hostTheme)
}

export function onHostContext(listener: (params: HostContextChanged['params']) => void) {
  contextListeners.add(listener)
  if (hostContext) listener(hostContext)
  return () => {
    contextListeners.delete(listener)
  }
}

function subscribeWindowBar(listener: () => void) {
  contextListeners.add(listener)
  return () => {
    contextListeners.delete(listener)
  }
}

export function useWindowBar() {
  const bar = useSyncExternalStore(subscribeWindowBar, () => hostContext?.windowBar ?? null)
  const enabled = bar !== null
  useEffect(() => {
    if (!enabled) return
    const notify = (value: boolean) =>
      window.parent.postMessage({ method: VIEW_WINDOW_BAR, params: { enabled: value } }, window.location.origin)
    notify(true)
    return () => notify(false)
  }, [enabled])
  return bar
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

export function onHostShown(listener: () => void) {
  shownListeners.add(listener)
  return () => {
    shownListeners.delete(listener)
  }
}

export function onHostHidden(listener: () => void) {
  hiddenListeners.add(listener)
  return () => {
    hiddenListeners.delete(listener)
  }
}

export function onComposeSent(listener: (params: ComposeSent['params']) => void) {
  sentListeners.add(listener)
  return () => {
    sentListeners.delete(listener)
  }
}

export function onModelContextSent(listener: (params: ModelContextSent['params']) => void) {
  contextSentListeners.add(listener)
  return () => {
    contextSentListeners.delete(listener)
  }
}

function requestHost(request: ViewRequest) {
  return new Promise<HostResponse>((resolve, reject) => {
    const key = String(request.id)
    const timer = setTimeout(() => {
      pending.delete(key)
      reject(new Error(copyOf(hostCopy).silent))
    }, HOST_TIMEOUT_MS)
    pending.set(key, (response) => {
      clearTimeout(timer)
      resolve(response)
    })
    window.parent.postMessage(request, window.location.origin)
  })
}

function nextId() {
  return `${pluginId()}-${nextRequest++}`
}

export function useHostModal(open: boolean, onDismiss: (reason: ModalDismissReason) => void) {
  const latest = useRef(onDismiss)
  latest.current = onDismiss
  useEffect(() => {
    if (!open) return
    return modals.open((reason) => latest.current(reason))
  }, [open])
}

export async function composeInHost(params: ComposeParams) {
  if (!embedded) throw new Error(NOT_EMBEDDED_MESSAGE())
  const response = await requestHost({ method: VIEW_COMPOSE, id: nextId(), params })
  if (!('result' in response)) throw new Error(response.error.message)
}

export async function updateModelContext(
  text: string | null,
  structuredContent: Record<string, unknown>,
  summary: string,
) {
  if (!embedded) return
  const response = await requestHost({
    method: VIEW_UPDATE_MODEL_CONTEXT,
    id: nextId(),
    params: {
      content: text ? [{ type: 'text' as const, text }] : [],
      structuredContent,
      ...(summary ? { summary } : {}),
    },
  })
  if (!('result' in response)) throw new Error(response.error.message)
}

export async function openViewInHost(params: ViewOpenRequest['params']) {
  if (!embedded) throw new Error(NOT_EMBEDDED_MESSAGE())
  const response = await requestHost({ method: VIEW_OPEN, id: nextId(), params })
  if (!('result' in response)) throw new Error(response.error.message)
}
