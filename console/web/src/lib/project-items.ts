import {
  ASSETS_PLUGIN_ID,
  type CitationSource,
  copyOf,
  STORYBOARD_PLUGIN_ID,
  sourceKey,
  windowPlugin,
} from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { ConsoleEvent } from '../../../shared/api'
import {
  type Bookmark,
  type BookmarksResponse,
  type CiteItemResponse,
  ITEMS_PAGE,
  itemKindId,
  type ProjectItemInfo,
  type ProjectItemKindInfo,
  type ProjectItemsResponse,
  type SetBookmarkResponse,
} from '../../../shared/items'
import { FILES_PATH_PARAM, FILES_WINDOW } from '../../../shared/project-files'
import { projectItemsCopy } from '../copy/lib/project-items'
import { api } from './api'
import { subscribeConsoleEvents } from './events'
import { fileCards } from './project-files/api'
import { fileCardCompose } from './project-files/chat'
import { notifyBookmarks, registerViewHandler, type ViewCompose } from './view-bridge'

const REFRESH_MS = 250
const FOCUS_REFRESH_MS = 15_000

interface Wanted {
  source: CitationSource
  on: boolean
}

export interface ItemsEntry {
  bookmarks: readonly Bookmark[] | null
  kinds: readonly ProjectItemKindInfo[] | null
  pending: ReadonlyMap<string, Wanted>
}

const EMPTY: ItemsEntry = { bookmarks: null, kinds: null, pending: new Map() }

export function shownBookmarks({ bookmarks, pending }: ItemsEntry) {
  return bookmarks?.filter((entry) => pending.get(entry.key)?.on !== false) ?? null
}

export function bookmarkedSources({ bookmarks, pending }: ItemsEntry): ReadonlyMap<string, CitationSource> {
  const sources = new Map(bookmarks?.map((entry) => [entry.key, entry.source]))
  for (const [key, { source, on }] of pending) {
    if (on) sources.set(key, source)
    else sources.delete(key)
  }
  return sources
}

export function fileSource(path: string): CitationSource {
  return { window: FILES_WINDOW, params: { [FILES_PATH_PARAM]: path } }
}

export function kindTotals(kinds: readonly ProjectItemKindInfo[] | null, id: string) {
  const kind = kinds?.find((candidate) => candidate.id === id)
  return kind ? (kind.text ?? String(kind.total)) : null
}

export function shownKinds(kinds: readonly ProjectItemKindInfo[], selected: string | null) {
  return kinds.filter((kind) => kind.total > 0 || kind.id === selected)
}

export type ItemsRefresh = 'bookmarks' | 'all' | { window: string }

export function itemsToRefresh(
  event: ConsoleEvent,
  projectId: string,
  running: ReadonlySet<string>,
): ItemsRefresh | null {
  switch (event.type) {
    case 'bookmarks':
      return event.projectId === projectId ? 'bookmarks' : null
    case 'items':
      return event.projectId === null || event.projectId === projectId ? 'all' : null
    case 'plugin':
      return event.status.state === 'running' &&
        (event.status.projectId === null || event.status.projectId === projectId)
        ? { window: event.status.pluginId }
        : null
    case 'thread':
      return event.thread.projectId === projectId && event.thread.state === 'idle' && running.has(event.thread.id)
        ? 'all'
        : null
    default:
      return null
  }
}

const path = (projectId: string, rest: string) => `/api/projects/${encodeURIComponent(projectId)}/${rest}`

export function findProjectItems(
  projectId: string,
  query: string,
  kind: string | null,
  limit = ITEMS_PAGE,
  window: string | null = null,
) {
  const params = new URLSearchParams({
    q: query,
    limit: String(limit),
    ...(kind ? { kind } : {}),
    ...(window ? { window } : {}),
  })
  return api<ProjectItemsResponse>(path(projectId, `items?${params}`))
}

export interface KindsAt {
  all: number
  windows: Map<string, number>
}

export function takeKinds(
  known: readonly ProjectItemKindInfo[] | null,
  times: KindsAt,
  at: number,
  window: string | null,
  kinds: readonly ProjectItemKindInfo[],
) {
  const newer = (id: string) => at >= Math.max(times.all, times.windows.get(id) ?? 0)
  const taken = (id: string) => (window === null || window === id) && newer(id)
  const next = [...(known ?? []).filter((kind) => !taken(kind.window)), ...kinds.filter((kind) => taken(kind.window))]
  if (window === null) times.all = Math.max(times.all, at)
  else times.windows.set(window, Math.max(times.windows.get(window) ?? 0, at))
  return next
}

interface Project {
  entry: ItemsEntry
  users: number
  asked: number
  bookmarksAt: number
  kindsAt: KindsAt
  timer: ReturnType<typeof setTimeout> | null
  wantsBookmarks: boolean
  wantsKinds: boolean
  windows: Set<string>
  saving: boolean
  waiting: Map<string, ((error: string | null) => void)[]>
}

const projects = new Map<string, Project>()
const running = new Set<string>()
const listeners = new Set<() => void>()
let stopEvents: (() => void) | null = null

function projectOf(projectId: string) {
  const known = projects.get(projectId)
  if (known) return known
  const project: Project = {
    entry: EMPTY,
    users: 0,
    asked: 0,
    bookmarksAt: 0,
    kindsAt: { all: 0, windows: new Map() },
    timer: null,
    wantsBookmarks: false,
    wantsKinds: false,
    windows: new Set(),
    saving: false,
    waiting: new Map(),
  }
  projects.set(projectId, project)
  return project
}

function put(project: Project, change: Partial<ItemsEntry>) {
  project.entry = { ...project.entry, ...change }
  for (const listener of listeners) listener()
}

function takeBookmarks(project: Project, at: number, bookmarks: readonly Bookmark[]) {
  if (at < project.bookmarksAt) return
  project.bookmarksAt = at
  put(project, { bookmarks })
}

function hasBookmarkIn({ entry }: Project, window: string) {
  return entry.bookmarks?.some(({ source }) => windowPlugin(source.window) === window) ?? true
}

function refresh(projectId: string, what: ItemsRefresh) {
  const project = projectOf(projectId)
  if (what === 'all') project.wantsKinds = true
  if (typeof what === 'string') project.wantsBookmarks = true
  else {
    project.windows.add(what.window)
    project.wantsBookmarks ||= hasBookmarkIn(project, what.window)
  }
  project.timer ??= setTimeout(() => {
    const { wantsBookmarks, wantsKinds, windows } = project
    Object.assign(project, { timer: null, wantsBookmarks: false, wantsKinds: false, windows: new Set() })
    const at = ++project.asked
    if (wantsBookmarks)
      api<BookmarksResponse>(path(projectId, 'bookmarks')).then(
        (res) => takeBookmarks(project, at, res.bookmarks),
        () => {},
      )
    for (const window of wantsKinds ? [null] : windows)
      findProjectItems(projectId, '', null, 0, window).then(
        (res) => put(project, { kinds: takeKinds(project.entry.kinds, project.kindsAt, at, window, res.kinds) }),
        () => {},
      )
  }, REFRESH_MS)
}

function onEvent(event: ConsoleEvent) {
  if (event.type === 'project-deleted') projects.delete(event.projectId)
  for (const [projectId, project] of projects) {
    const what = project.users ? itemsToRefresh(event, projectId, running) : null
    if (what) refresh(projectId, what)
  }
  if (event.type !== 'thread') return
  if (event.thread.state === 'idle') running.delete(event.thread.id)
  else running.add(event.thread.id)
}

let focusedAt = 0

function onFocus() {
  if (Date.now() - focusedAt < FOCUS_REFRESH_MS) return
  focusedAt = Date.now()
  refreshUsed()
}

function refreshUsed() {
  for (const [projectId, project] of projects) if (project.users) refresh(projectId, 'all')
}

export function watchProjectItems(projectId: string) {
  const project = projectOf(projectId)
  project.users += 1
  if (!stopEvents) {
    const stop = subscribeConsoleEvents({ onEvent, onReconnect: refreshUsed })
    window.addEventListener('focus', onFocus)
    stopEvents = () => {
      stop()
      window.removeEventListener('focus', onFocus)
    }
  }
  if (project.users === 1) refresh(projectId, 'all')
  return () => {
    project.users -= 1
    if (!stopEvents || [...projects.values()].some((candidate) => candidate.users)) return
    stopEvents()
    stopEvents = null
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useProjectItems(projectId: string | null): ItemsEntry {
  useEffect(() => (projectId ? watchProjectItems(projectId) : undefined), [projectId])
  return useSyncExternalStore(subscribe, () => (projectId ? (projects.get(projectId)?.entry ?? EMPTY) : EMPTY))
}

export function useBookmarked(projectId: string | null) {
  const entry = useProjectItems(projectId)
  return useMemo(() => bookmarkedSources(entry), [entry])
}

export function useViewBookmarks(owner: string, projectId: string) {
  const bookmarked = useBookmarked(projectId)
  const latest = useRef(bookmarked)
  latest.current = bookmarked
  useEffect(
    () =>
      registerViewHandler(owner, 'bookmark', async (params) => {
        if (params.kind === 'set') await setBookmarkWithToast(projectId, params.source, params.on)
        return [...latest.current.values()]
      }),
    [owner, projectId],
  )
  useEffect(() => notifyBookmarks(owner, [...bookmarked.values()]), [owner, bookmarked])
}

async function save(projectId: string, project: Project) {
  if (project.saving) return
  project.saving = true
  try {
    for (;;) {
      const next = project.entry.pending.entries().next().value
      if (!next) return
      const [key, wanted] = next
      const result = await api<SetBookmarkResponse>(path(projectId, 'bookmarks'), {
        method: 'PUT',
        body: wanted,
      }).catch((error: Error) => ({ ok: false as const, error: error.message }))
      if (result.ok) takeBookmarks(project, ++project.asked, result.bookmarks)
      if (project.entry.pending.get(key) !== wanted) continue
      const pending = new Map(project.entry.pending)
      pending.delete(key)
      put(project, { pending })
      const waiting = project.waiting.get(key) ?? []
      project.waiting.delete(key)
      for (const done of waiting) done(result.ok ? null : result.error)
    }
  } finally {
    project.saving = false
  }
}

export function setBookmark(projectId: string, source: CitationSource, on: boolean) {
  const project = projectOf(projectId)
  const key = sourceKey(source)
  put(project, { pending: new Map(project.entry.pending).set(key, { source, on }) })
  const settled = new Promise<string | null>((resolve) => {
    project.waiting.set(key, [...(project.waiting.get(key) ?? []), resolve])
  })
  void save(projectId, project)
  return settled
}

export async function setBookmarkWithToast(projectId: string, source: CitationSource, on: boolean) {
  const error = await setBookmark(projectId, source, on)
  if (error) toastManager.add({ type: 'error', title: copyOf(projectItemsCopy).failed, description: error })
  return error
}

const PREVIEW_ICONS: Record<string, string> = {
  [itemKindId(ASSETS_PLUGIN_ID, 'asset')]: 'file',
  [itemKindId(STORYBOARD_PLUGIN_ID, 'style')]: 'palette',
}

type PreviewOf = Pick<ProjectItemInfo, 'kind' | 'icon' | 'thumb'>

export function isLibraryItem(item: Pick<ProjectItemInfo, 'kind'>) {
  return Object.hasOwn(PREVIEW_ICONS, item.kind)
}

export function itemPreview(item: PreviewOf): ViewCompose['preview'] {
  if (!isLibraryItem(item)) return undefined
  return { icon: item.icon ?? PREVIEW_ICONS[item.kind] ?? 'file', ...(item.thumb ? { thumb: item.thumb } : {}) }
}

export async function itemCompose(
  projectId: string,
  item: Pick<ProjectItemInfo, 'source'> & PreviewOf,
): Promise<ViewCompose> {
  const { source } = item
  if (source.window === FILES_WINDOW) {
    const { cards } = await fileCards(projectId, [source.params[FILES_PATH_PARAM] ?? ''])
    if (!cards[0]) throw new Error(copyOf(projectItemsCopy).gone)
    return { ...fileCardCompose(cards[0]), source }
  }
  const cited = await api<CiteItemResponse>(path(projectId, 'items/cite'), { method: 'POST', body: { source } })
  if (!cited.ok) throw new Error(cited.error)
  const preview = itemPreview(item)
  return {
    title: cited.title,
    text: cited.text,
    source,
    ...(preview ? { preview } : {}),
    ...(cited.handoff ? { handoff: cited.handoff } : {}),
  }
}
