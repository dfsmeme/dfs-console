import {
  ambientLanguage,
  BOOKMARKS_CHANGED,
  type CitationSource,
  type CiteRef,
  COMPOSE_SENT,
  copyOf,
  HOST_CONTEXT_CHANGED,
  type HostContextChanged,
  type HostMessage,
  type HostResponse,
  LOCALES,
  MODEL_CONTEXT_SENT,
  NO_SAFE_AREA_INSETS,
  ProjectId,
  parseViewRequest,
  REVIEW_CHANGED,
  type RequestId,
  type ReviewMark,
  type ReviewResult,
  VIEW_BOOKMARK,
  VIEW_COMPOSE,
  VIEW_CREATE_PROJECT,
  VIEW_DELEGATE,
  VIEW_OPEN,
  VIEW_OPEN_LINK,
  VIEW_PARAMS,
  VIEW_PICK_DIRECTORY,
  VIEW_REVIEW,
  VIEW_UPDATE_MODEL_CONTEXT,
  VIEW_VISIBILITY,
  type ViewBookmarkRequest,
  type ViewBookmarkResult,
  type ViewComposeRequest,
  type ViewComposeResult,
  type ViewDelegateRequest,
  type ViewDelegateResult,
  type ViewMessageResult,
  type ViewModelContext,
  type ViewOpenRequest,
  type ViewParams,
  type ViewPickDirectoryResult,
  type ViewReviewRequest,
  type ViewTheme,
  type ViewUserMessage,
  viewRequestId,
  windowPlugin,
} from '@dfs/contracts'
import { viewBridgeCopy } from '../copy/lib/view-bridge'
import { openDirectoryPicker } from './directory-picker'
import { createProjectForView, refreshProjectList } from './projects'
import { navigate } from './router'
import { parseRoute } from './routes'
import { tabIdOf, tabRefOf } from './work-panel'

export type ViewMessageHandler = (message: ViewUserMessage) => Promise<ViewMessageResult>
export type ViewCompose = ViewComposeRequest['params']
export type ViewComposeHandler = (compose: ViewCompose) => Promise<ViewComposeResult>
export type ViewPoster = (message: HostMessage) => void
export type ViewContextHandler = (
  context: ViewModelContext,
  source: string,
  append?: (previous: string) => string,
) => void | Promise<void>
export type OpenRequest = ViewOpenRequest['params'] & { key?: string }
export type ViewOpenHandler = (request: OpenRequest) => string | null
export type ViewDelegate = ViewDelegateRequest['params']
export type ViewDelegateHandler = (delegate: ViewDelegate) => Promise<ViewDelegateResult>

export const NOT_READY_MESSAGE = (): string => copyOf(viewBridgeCopy).notReady
export const BAD_REQUEST_MESSAGE = (): string => copyOf(viewBridgeCopy).badRequest
export const OPEN_NOT_READY_MESSAGE = (): string => copyOf(viewBridgeCopy).openNotReady
export const CITE_GONE_MESSAGE = (): string => copyOf(viewBridgeCopy).citeGone
export const LINK_REFUSED_MESSAGE = (): string => copyOf(viewBridgeCopy).linkRefused
export const PAGE_OWNER = ''

export function notifyReviews(owner: string, marks: ReviewMark[]) {
  for (const [source, poster] of postersOf(owner, true) ?? []) {
    const tab = tabRefOf(source)
    if (tab)
      poster({
        method: REVIEW_CHANGED,
        params: { marks: marks.filter((mark) => mark.plugin === windowPlugin(tab.window)) },
      })
  }
}

function ownSources(source: string, bookmarked: readonly CitationSource[]) {
  const window = tabRefOf(source)?.window
  return bookmarked.filter((candidate) => candidate.window === window)
}

export function notifyBookmarks(owner: string, bookmarked: readonly CitationSource[]) {
  for (const [source, poster] of postersOf(owner) ?? [])
    poster({ method: BOOKMARKS_CHANGED, params: { sources: ownSources(source, bookmarked) } })
}

const LIBRARY_LAYER_KEY = 'library'

export function libraryLayerSource(plugin: string) {
  return tabIdOf(plugin, LIBRARY_LAYER_KEY)
}

function layerWindow(source: string) {
  const ref = tabRefOf(source)
  return ref?.key === LIBRARY_LAYER_KEY && ref.window === windowPlugin(ref.window) ? ref.window : null
}

interface ViewHandlers {
  bookmark: (params: ViewBookmarkRequest['params']) => Promise<CitationSource[]>
  review: (params: ViewReviewRequest['params']) => Promise<ReviewResult>
  message: ViewMessageHandler
  compose: ViewComposeHandler
  context: ViewContextHandler
  open: ViewOpenHandler
  delegate: ViewDelegateHandler
}

const handlers = new Map<string, Partial<ViewHandlers>>()
const viewPosters = new Map<string, Map<string, ViewPoster>>()
const workspaceOfConversation = new Map<string, string>()
const shownConversation = new Map<string, string>()
const pendingCites = new Map<string, { workspace: string; source: string; conversation: string; until: number }>()
export const CITE_WAIT_MS = 30_000

export function workspaceOwner(projectId: string) {
  return `ws-${projectId.replace(/[^A-Za-z0-9_-]/g, '_')}`.slice(0, 64)
}

export function joinWorkspace(conversation: string, workspace: string) {
  workspaceOfConversation.set(conversation, workspace)
  return () => {
    if (workspaceOfConversation.get(conversation) === workspace) workspaceOfConversation.delete(conversation)
  }
}

export function showInWorkspace(workspace: string, conversation: string) {
  if (shownConversation.get(workspace) === conversation) return
  shownConversation.set(workspace, conversation)
  void handlers
    .get(conversation)
    ?.review?.({ kind: 'subscribe' })
    .catch(() => {})
}

export function leaveWorkspace(workspace: string) {
  shownConversation.delete(workspace)
  for (const [key, pending] of pendingCites) if (pending.workspace === workspace) pendingCites.delete(key)
}

export function viewServes(viewOwner: string, conversation: string) {
  if (viewOwner === conversation) return true
  return workspaceOfConversation.get(conversation) === viewOwner && shownConversation.get(viewOwner) === conversation
}

function citeKey({ registration, sequence }: CiteRef) {
  return `${registration}:${sequence}`
}

export function noteCite(conversation: string, source: string, cite: CiteRef, now = Date.now()) {
  for (const [key, pending] of pendingCites) if (pending.until < now) pendingCites.delete(key)
  const workspace = workspaceOfConversation.get(conversation)
  if (workspace) pendingCites.set(citeKey(cite), { workspace, source, conversation, until: now + CITE_WAIT_MS })
}

function takeCite(owner: string, source: string, cite: CiteRef, now = Date.now()) {
  const key = citeKey(cite)
  const pending = pendingCites.get(key)
  if (!pending || pending.workspace !== owner || pending.source !== source) return null
  pendingCites.delete(key)
  return pending.until >= now ? pending.conversation : null
}

function handlerOf<K extends keyof ViewHandlers>(owner: string, kind: K): ViewHandlers[K] | undefined {
  const own = handlers.get(owner)?.[kind]
  if (own) return own
  const shown = shownConversation.get(owner)
  if (shown !== undefined) return handlers.get(shown)?.[kind]
  const workspace = workspaceOfConversation.get(owner)
  return workspace === undefined ? undefined : handlers.get(workspace)?.[kind]
}

function postersOf(owner: string, onlyShown = false) {
  const own = viewPosters.get(owner)
  if (own) return own
  const workspace = workspaceOfConversation.get(owner)
  if (workspace === undefined || (onlyShown && shownConversation.get(workspace) !== owner)) return undefined
  return viewPosters.get(workspace)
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
  postersOf(owner)?.get(source)?.({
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
    a.windowBar?.left === b.windowBar?.left &&
    a.windowBar?.right === b.windowBar?.right &&
    a.windowBar?.height === b.windowBar?.height &&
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
  for (const poster of postersOf(owner)?.values() ?? []) poster({ method: COMPOSE_SENT, params: { handoff, threadId } })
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
  const message = handlerOf(owner, 'message')
  try {
    if (request.method === VIEW_UPDATE_MODEL_CONTEXT) {
      const context = handlerOf(owner, 'context')
      if (!context) return failure(id, NOT_READY_MESSAGE())
      await context(request.params, source)
      return { id, result: {} }
    }
    if (request.method === VIEW_OPEN) {
      const open = handlerOf(owner, 'open')
      if (!open) return failure(id, OPEN_NOT_READY_MESSAGE())
      const error = open(request.params)
      return error ? failure(id, error) : { id, result: { opened: true } }
    }
    if (request.method === VIEW_CREATE_PROJECT) {
      const projectId = await createProjectForView()
      if (!projectId) return { id, result: { cancelled: true } }
      const project = await refreshProjectList().then(
        (list) => list.projects.find((item) => item.id === projectId),
        () => null,
      )
      return {
        id,
        result: {
          projectId: ProjectId.parse(projectId),
          name: project?.title || project?.name || projectId,
        },
      }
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
    if (request.method === VIEW_REVIEW) {
      const review = handlerOf(owner, 'review')
      return review ? { id, result: await review(request.params) } : failure(id, NOT_READY_MESSAGE())
    }
    if (request.method === VIEW_BOOKMARK) {
      const { params } = request
      const bookmark = handlerOf(owner, 'bookmark')
      if (!bookmark) return failure(id, NOT_READY_MESSAGE())
      if (params.kind === 'set' && params.source.window !== tabRefOf(source)?.window)
        return failure(id, BAD_REQUEST_MESSAGE())
      const result: ViewBookmarkResult = { sources: ownSources(source, await bookmark(params)) }
      return { id, result }
    }
    if (request.method === VIEW_COMPOSE) {
      if (request.params.source && (!owner || (layerWindow(source) ?? source) !== request.params.source.window))
        return failure(id, BAD_REQUEST_MESSAGE())
      const { cite, ...params } = request.params
      const target = cite ? takeCite(owner, source, cite) : owner
      if (target === null) return failure(id, CITE_GONE_MESSAGE())
      const compose = handlerOf(target, 'compose')
      return compose ? { id, result: await compose(params) } : failure(id, NOT_READY_MESSAGE())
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

export function composeReady(owner: string) {
  return handlerOf(owner, 'compose') !== undefined
}

export function composeInView(owner: string, compose: ViewCompose) {
  const handler = handlerOf(owner, 'compose')
  if (!handler) return Promise.reject(new Error(NOT_READY_MESSAGE()))
  return handler(compose)
}

export function setViewContext(
  owner: string,
  source: string,
  context: ViewModelContext,
  append: (previous: string) => string,
) {
  const handler = handlerOf(owner, 'context')
  if (!handler) return false
  handler(context, source, append)
  return true
}
