import {
  ambientLanguage,
  COMPOSE_SENT,
  copyOf,
  HOST_CONTEXT_CHANGED,
  type HostContextChanged,
  type HostMessage,
  type HostResponse,
  LOCALES,
  MODEL_CONTEXT_SENT,
  NO_SAFE_AREA_INSETS,
  parseViewRequest,
  type RequestId,
  VIEW_COMPOSE,
  VIEW_DELEGATE,
  VIEW_OPEN,
  VIEW_OPEN_LINK,
  VIEW_PARAMS,
  VIEW_PICK_DIRECTORY,
  VIEW_UPDATE_MODEL_CONTEXT,
  VIEW_VISIBILITY,
  type ViewComposeRequest,
  type ViewComposeResult,
  type ViewDelegateRequest,
  type ViewDelegateResult,
  type ViewMessageResult,
  type ViewModelContext,
  type ViewOpenRequest,
  type ViewParams,
  type ViewPickDirectoryResult,
  type ViewTheme,
  type ViewUserMessage,
  viewRequestId,
} from '@dfs/contracts'
import { viewBridgeCopy } from '../copy/lib/view-bridge'
import { openDirectoryPicker } from './directory-picker'
import { navigate } from './router'
import { parseRoute } from './routes'

export type ViewMessageHandler = (message: ViewUserMessage) => Promise<ViewMessageResult>
export type ViewCompose = ViewComposeRequest['params']
export type ViewComposeHandler = (compose: ViewCompose) => Promise<ViewComposeResult>
export type ViewPoster = (message: HostMessage) => void
export type ViewContextHandler = (context: ViewModelContext, source: string) => void
export type OpenRequest = ViewOpenRequest['params'] & { key?: string }
export type ViewOpenHandler = (request: OpenRequest) => string | null
export type ViewDelegate = ViewDelegateRequest['params']
export type ViewDelegateHandler = (delegate: ViewDelegate) => Promise<ViewDelegateResult>

export const NOT_READY_MESSAGE = (): string => copyOf(viewBridgeCopy).notReady
export const BAD_REQUEST_MESSAGE = (): string => copyOf(viewBridgeCopy).badRequest
export const OPEN_NOT_READY_MESSAGE = (): string => copyOf(viewBridgeCopy).openNotReady
export const LINK_REFUSED_MESSAGE = (): string => copyOf(viewBridgeCopy).linkRefused
export const PAGE_OWNER = ''

interface ViewHandlers {
  message: ViewMessageHandler
  compose: ViewComposeHandler
  context: ViewContextHandler
  open: ViewOpenHandler
  delegate: ViewDelegateHandler
}

const handlers = new Map<string, Partial<ViewHandlers>>()
const viewPosters = new Map<string, Map<string, ViewPoster>>()

function handlerOf<K extends keyof ViewHandlers>(owner: string, kind: K): ViewHandlers[K] | undefined {
  return handlers.get(owner)?.[kind]
}

export function registerViewHandler<K extends keyof ViewHandlers>(owner: string, kind: K, handler: ViewHandlers[K]) {
  const entry = handlers.get(owner) ?? {}
  entry[kind] = handler
  handlers.set(owner, entry)
  return () => {
    const current = handlers.get(owner)
    if (current?.[kind] !== handler) return
    delete current[kind]
    if (!Object.keys(current).length) handlers.delete(owner)
  }
}

export function openViewRequest(owner: string, request: OpenRequest) {
  const open = handlerOf(owner, 'open')
  return open ? open(request) : OPEN_NOT_READY_MESSAGE()
}

export function notifyModelContextSent(
  owner: string,
  source: string,
  threadId: string,
  structuredContent: Record<string, unknown> | undefined,
) {
  viewPosters.get(owner)?.get(source)?.({
    method: MODEL_CONTEXT_SENT,
    params: { threadId, ...(structuredContent ? { structuredContent } : {}) },
  })
}

export function contextText(context: ViewModelContext | null) {
  return (context?.content ?? [])
    .map((block) => block.text)
    .join('\n\n')
    .trim()
}

const CONTEXT_TAG = /^\[[^\]]*\]\s*/

function contextGist(block: string) {
  const first = block.trim().split('\n')[0]?.replace(CONTEXT_TAG, '') ?? ''
  return first.split(/[\uff08\uff1a:]/)[0]?.trim() || first.trim()
}

function gistsOf(blocks: readonly string[]) {
  const shown = blocks.map((block) => block.trim()).filter(Boolean)
  const tagged = shown.filter((block) => CONTEXT_TAG.test(block))
  return (tagged.length ? tagged : shown.slice(0, 1)).map(contextGist).filter(Boolean).join('\uff1b')
}

export function contextSummary(text: string) {
  return gistsOf(text.split(/\n{2,}/))
}

export function viewContextSummary(context: ViewModelContext) {
  return context.summary?.trim() || gistsOf(context.content.map((block) => block.text))
}

export function registerViewPoster(owner: string, source: string, poster: ViewPoster) {
  const posters = viewPosters.get(owner) ?? new Map<string, ViewPoster>()
  posters.set(source, poster)
  viewPosters.set(owner, posters)
  return () => {
    const current = viewPosters.get(owner)
    if (current?.get(source) !== poster) return
    current.delete(source)
    if (!current.size) viewPosters.delete(owner)
  }
}

export function viewParamsMessage(params: ViewParams): HostMessage {
  return { method: VIEW_PARAMS, params: { params } }
}

export function visibilityMessage(visible: boolean): HostMessage {
  return { method: VIEW_VISIBILITY, params: { visible } }
}

export type HostContext = HostContextChanged['params']

export function hostContext(
  theme: ViewTheme,
  wide: boolean,
  bottomInset = 0,
  language = ambientLanguage(),
): HostContext {
  return {
    theme,
    locale: LOCALES[language],
    layout: wide ? 'desktop' : 'mobile',
    safeAreaInsets: { ...NO_SAFE_AREA_INSETS, bottom: Math.max(0, Math.round(bottomInset)) },
  }
}

function sameContext(a: HostContext, b: HostContext) {
  return (
    a.theme === b.theme &&
    a.locale === b.locale &&
    a.layout === b.layout &&
    a.safeAreaInsets?.bottom === b.safeAreaInsets?.bottom
  )
}

export function hostContextPoster(post: ViewPoster) {
  let current: HostContext | null = null
  const send = () => {
    if (current) post({ method: HOST_CONTEXT_CHANGED, params: current })
  }
  return {
    update(next: HostContext) {
      if (current && sameContext(current, next)) return
      current = next
      send()
    },
    loaded: send,
  }
}

export function notifyComposeSent(owner: string, handoff: string, threadId: string) {
  for (const poster of viewPosters.get(owner)?.values() ?? [])
    poster({ method: COMPOSE_SENT, params: { handoff, threadId } })
}

export function appendComposerText(current: string, text: string) {
  const before = current.replace(/\s+$/, '')
  return before ? `${before}\n${text}` : text
}

export function inAppLink(url: string, origin: string) {
  let parsed: URL
  try {
    parsed = new URL(url, origin)
  } catch {
    return null
  }
  if (parsed.origin !== origin) return null
  if (parseRoute(parsed.pathname, parsed.search).kind === 'notFound') return null
  return parsed.pathname + parsed.search + parsed.hash
}

function failure(id: RequestId, message: string): HostResponse {
  return { id, error: { message } }
}

export async function answerViewRequest(data: unknown, owner: string, source = ''): Promise<HostResponse | null> {
  const id = viewRequestId(data)
  if (id === null) return null
  const request = parseViewRequest(data)
  if (!request) return failure(id, BAD_REQUEST_MESSAGE())
  const compose = handlerOf(owner, 'compose')
  const message = handlerOf(owner, 'message')
  try {
    if (request.method === VIEW_UPDATE_MODEL_CONTEXT) {
      const context = handlerOf(owner, 'context')
      if (!context) return failure(id, NOT_READY_MESSAGE())
      context(request.params, source)
      return { id, result: {} }
    }
    if (request.method === VIEW_OPEN) {
      const open = handlerOf(owner, 'open')
      if (!open) return failure(id, OPEN_NOT_READY_MESSAGE())
      const error = open(request.params)
      return error ? failure(id, error) : { id, result: { opened: true } }
    }
    if (request.method === VIEW_PICK_DIRECTORY) {
      const { params } = request
      const path = await openDirectoryPicker({
        title: params.title ?? copyOf(viewBridgeCopy).pickTitle,
        purpose: params.purpose,
        confirmLabel: params.confirmLabel ?? copyOf(viewBridgeCopy).pickConfirm,
        start: params.start ?? null,
      })
      const result: ViewPickDirectoryResult = path ? { path } : { cancelled: true }
      return { id, result }
    }
    if (request.method === VIEW_OPEN_LINK) {
      const path = inAppLink(request.params.url, window.location.origin)
      if (!path) return failure(id, LINK_REFUSED_MESSAGE())
      navigate(path)
      return { id, result: { opened: true } }
    }
    if (request.method === VIEW_COMPOSE) {
      return compose ? { id, result: await compose(request.params) } : failure(id, NOT_READY_MESSAGE())
    }
    if (request.method === VIEW_DELEGATE) {
      const delegate = handlerOf(owner, 'delegate')
      return delegate ? { id, result: await delegate(request.params) } : failure(id, OPEN_NOT_READY_MESSAGE())
    }
    return message ? { id, result: await message(request.params) } : failure(id, NOT_READY_MESSAGE())
  } catch (error) {
    return failure(id, (error as Error).message || copyOf(viewBridgeCopy).sendFailed)
  }
}

export function composeInView(owner: string, compose: ViewCompose) {
  const handler = handlerOf(owner, 'compose')
  if (!handler) return Promise.reject(new Error(NOT_READY_MESSAGE()))
  return handler(compose)
}

export function setViewContext(owner: string, source: string, context: ViewModelContext) {
  const handler = handlerOf(owner, 'context')
  if (!handler) return false
  handler(context, source)
  return true
}
