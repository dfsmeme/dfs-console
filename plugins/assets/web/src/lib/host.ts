import {
  copyOf,
  EDITOR_PLUGIN_ID,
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
  VIEW_CREATE_PROJECT,
  VIEW_MODAL_CHANGED,
  VIEW_OPEN,
  VIEW_PAGE_ACTIONS,
  VIEW_PARAMS,
  VIEW_PARAMS_CHANGED,
  VIEW_PICK_DIRECTORY,
  VIEW_VISIBILITY,
  type ViewComposeRequest,
  type ViewOpenRequest,
  type ViewParams,
  type ViewPickDirectoryRequest,
  type ViewTheme,
} from '@dfs/contracts'
import { createModalStack } from '@dfs/ui/lib/host-modal'
import { followHostLocale } from '@dfs/ui/lib/language'
import { refDropped } from '@dfs/ui/lib/ref-drag'
import { applyViewLayout, DEFAULT_VIEW_LAYOUT, hostLayout } from '@dfs/ui/lib/view-layout'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { hostCopy } from '../copy/lib/host'

export const embedded = window.parent !== window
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

window.addEventListener('message', (event) => {
  if (!embedded || event.source !== window.parent || event.origin !== window.location.origin) return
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
})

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

export function useShownInHost() {
  return useSyncExternalStore(subscribeVisibility, () => hostVisible)
}

export function useHostVisible() {
  return useSyncExternalStore(subscribeVisibility, () => hostVisible && document.visibilityState !== 'hidden')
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

function requestHost(request: ViewOpenRequest | ViewComposeRequest) {
  return new Promise<void>((resolve, reject) => {
    const id = String(request.id)
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(copyOf(hostCopy).noResponse))
    }, OPEN_TIMEOUT_MS)
    pending.set(id, (response) => {
      clearTimeout(timer)
      if ('error' in response) reject(new Error(response.error.message))
      else resolve()
    })
    window.parent.postMessage(request, window.location.origin)
  })
}

export function createProjectInHost(): Promise<{ id: string; name: string; dir: null } | null> {
  const id = `assets-${nextRequest++}`
  return new Promise((resolve, reject) => {
    pending.set(id, (response) => {
      if ('error' in response) reject(new Error(response.error.message))
      else if ('projectId' in response.result && 'name' in response.result)
        resolve({ id: response.result.projectId, name: response.result.name, dir: null })
      else resolve(null)
    })
    window.parent.postMessage({ method: VIEW_CREATE_PROJECT, id, params: {} }, window.location.origin)
  })
}

export function pickDirectoryInHost(params: ViewPickDirectoryRequest['params']): Promise<string | null> {
  if (!embedded) return Promise.reject(new Error(copyOf(hostCopy).needHostForProject))
  const request: ViewPickDirectoryRequest = { method: VIEW_PICK_DIRECTORY, id: `assets-${nextRequest++}`, params }
  return new Promise((resolve, reject) => {
    pending.set(String(request.id), (response) => {
      if ('error' in response) reject(new Error(response.error.message))
      else resolve('path' in response.result && typeof response.result.path === 'string' ? response.result.path : null)
    })
    window.parent.postMessage(request, window.location.origin)
  })
}

export function openInHost(params: ViewOpenRequest['params']) {
  if (!embedded) return Promise.reject(new Error(copyOf(hostCopy).needHostForProject))
  return requestHost({ method: VIEW_OPEN, id: `assets-${nextRequest++}`, params })
}

export function composeInHost(params: ViewComposeRequest['params']) {
  if (!embedded) return Promise.reject(new Error(copyOf(hostCopy).needPanelForHandoff))
  return requestHost({ method: VIEW_COMPOSE, id: `assets-${nextRequest++}`, params })
}

export function openProjectEditor(projectId: string, path: string) {
  return openInHost({ plugin: EDITOR_PLUGIN_ID, project: projectId, params: { file: path } })
}

export function postViewParams(params: ViewParams) {
  window.parent.postMessage({ method: VIEW_PARAMS_CHANGED, params: { params } }, window.location.origin)
}

export function closeInHost() {
  window.parent.postMessage({ method: VIEW_CLOSE }, window.location.origin)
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
