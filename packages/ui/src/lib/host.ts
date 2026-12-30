import {
  CITATION_AVAILABILITY,
  CITE,
  type CiteRef,
  COMPOSE_REFS_LIMIT,
  COMPOSE_SENT,
  type ComposeRef,
  type ComposeSent,
  copyOf,
  HOST_CONTEXT_CHANGED,
  type HostContextChanged,
  type HostResponse,
  MODAL_DISMISS,
  MODEL_CONTEXT_SENT,
  type ModalDismissReason,
  type ModelContextSent,
  PAGE_ACTION,
  type PageAction,
  parseHostMessage,
  parseHostResponse,
  REF_DROPPED,
  REVIEW_CHANGED,
  type ReviewMark,
  VIEW_CLOSE,
  VIEW_COMPOSE,
  VIEW_CREATE_PROJECT,
  VIEW_DELEGATE,
  VIEW_MODAL_CHANGED,
  VIEW_OPEN,
  VIEW_OPEN_LINK,
  VIEW_PAGE_ACTIONS,
  VIEW_PARAMS,
  VIEW_PARAMS_CHANGED,
  VIEW_PICK_DIRECTORY,
  VIEW_REVIEW,
  VIEW_SELECTION,
  VIEW_SIZE_CHANGED,
  VIEW_UPDATE_MODEL_CONTEXT,
  VIEW_VISIBILITY,
  VIEW_WINDOW_BAR,
  type ViewComposeRequest,
  type ViewDelegateRequest,
  ViewDelegateResult,
  type ViewOpenRequest,
  type ViewParams,
  type ViewPickDirectoryRequest,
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

export const embedded = typeof window !== 'undefined' && window.parent !== window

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
const visibilityListeners = new Set<() => void>()
const pageActionListeners = new Set<(id: string) => void>()
let hostVisible = true
let cite: ReturnType<typeof citationReceiver> | null = null

export function useCitation(handler: ((cite: CiteRef) => void) | null) {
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
    const receive = citationReceiver(registration, (request) => current.current?.(request))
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

function onHostMessage(event: MessageEvent) {
  if (event.source !== window.parent || event.origin !== window.location.origin) return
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
  if (message?.method === PAGE_ACTION) {
    for (const listener of pageActionListeners) listener(message.params.id)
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
    if (hostVisible === message.params.visible) return
    hostVisible = message.params.visible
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
  hostContext = message.params
  for (const listener of contextListeners) listener(message.params)
  applyViewLayout(document.documentElement, hostLayout(message.params))
  applyBottomInset(document.documentElement, hostBottomInset(message.params))
  if (message.params.theme === hostTheme) return
  hostTheme = message.params.theme
  for (const listener of themeListeners) listener()
}

if (embedded) window.addEventListener('message', onHostMessage)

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

export function postViewParams(params: ViewParams) {
  if (embedded) window.parent.postMessage({ method: VIEW_PARAMS_CHANGED, params: { params } }, window.location.origin)
}

export function useSelectedRefs(refs: readonly ComposeRef[] | null) {
  const key = refs && JSON.stringify(refs.slice(0, COMPOSE_REFS_LIMIT))
  useEffect(() => {
    if (!embedded || key === null) return
    const post = (refs: ComposeRef[]) =>
      window.parent.postMessage({ method: VIEW_SELECTION, params: { refs } }, window.location.origin)
    post(JSON.parse(key) as ComposeRef[])
    return () => post([])
  }, [key])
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

function requestHost(request: ViewRequest, timeoutMs: number | null = HOST_TIMEOUT_MS) {
  return new Promise<HostResponse>((resolve, reject) => {
    const key = String(request.id)
    const timer =
      timeoutMs === null
        ? undefined
        : setTimeout(() => {
            pending.delete(key)
            reject(new Error(copyOf(hostCopy).silent))
          }, timeoutMs)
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

async function resultFromHost(request: ViewRequest, timeoutMs?: number | null) {
  if (!embedded) throw new Error(NOT_EMBEDDED_MESSAGE())
  const response = await requestHost(request, timeoutMs)
  if (!('result' in response)) throw new Error(response.error.message)
  return response.result
}

export function composeInHost(params: ComposeParams) {
  return resultFromHost({ method: VIEW_COMPOSE, id: nextId(), params })
}

export async function updateModelContext(
  text: string | null,
  structuredContent: Record<string, unknown> | undefined,
  summary: string,
) {
  if (!embedded) return
  await resultFromHost({
    method: VIEW_UPDATE_MODEL_CONTEXT,
    id: nextId(),
    params: {
      content: text ? [{ type: 'text' as const, text }] : [],
      ...(structuredContent ? { structuredContent } : {}),
      ...(summary ? { summary } : {}),
    },
  })
}

export async function openViewInHost(params: ViewOpenRequest['params']) {
  await resultFromHost({ method: VIEW_OPEN, id: nextId(), params })
}

export async function delegateInHost(params: ViewDelegateRequest['params']) {
  const parsed = ViewDelegateResult.safeParse(await resultFromHost({ method: VIEW_DELEGATE, id: nextId(), params }))
  if (!parsed.success) throw new Error(copyOf(hostCopy).badReply)
  return parsed.data
}

export async function openLinkInHost(url: string) {
  await resultFromHost({ method: VIEW_OPEN_LINK, id: nextId(), params: { url } })
}

export async function createProjectInHost() {
  const result = await resultFromHost({ method: VIEW_CREATE_PROJECT, id: nextId(), params: {} }, null)
  return 'projectId' in result ? { projectId: result.projectId, name: result.name } : null
}

export async function pickDirectoryInHost(params: ViewPickDirectoryRequest['params']) {
  const result = await resultFromHost({ method: VIEW_PICK_DIRECTORY, id: nextId(), params }, null)
  return 'path' in result ? result.path : null
}

export function closeInHost() {
  if (embedded) window.parent.postMessage({ method: VIEW_CLOSE }, window.location.origin)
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
