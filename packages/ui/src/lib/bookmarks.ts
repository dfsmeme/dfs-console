import {
  BOOKMARKS_CHANGED,
  type CitationSource,
  parseHostMessage,
  parseHostResponse,
  sourceKey,
  VIEW_BOOKMARK,
  type ViewBookmarkRequest,
} from '@dfs/contracts'
import { useMemo, useSyncExternalStore } from 'react'

export interface ViewBookmarks {
  has: (source: CitationSource) => boolean
  toggle: (source: CitationSource) => void
}

const REQUEST_ID = 'bookmark-'

let keys: ReadonlySet<string> | null = null
let started = false
let nextRequest = 1
const listeners = new Set<() => void>()

function take(sources: readonly CitationSource[]) {
  keys = new Set(sources.map(sourceKey))
  for (const listener of listeners) listener()
}

function ask(params: ViewBookmarkRequest['params']) {
  const request: ViewBookmarkRequest = { method: VIEW_BOOKMARK, id: `${REQUEST_ID}${nextRequest++}`, params }
  window.parent.postMessage(request, window.location.origin)
}

function onMessage(event: MessageEvent) {
  if (event.source !== window.parent || event.origin !== window.location.origin) return
  const response = parseHostResponse(event.data)
  if (response) {
    if (String(response.id).startsWith(REQUEST_ID) && 'result' in response && 'sources' in response.result)
      take(response.result.sources)
    return
  }
  const message = parseHostMessage(event.data)
  if (message?.method === BOOKMARKS_CHANGED) take(message.params.sources)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (!started && window.parent !== window) {
    started = true
    window.addEventListener('message', onMessage)
    ask({ kind: 'subscribe' })
  }
  return () => {
    listeners.delete(listener)
  }
}

export function useBookmarks(): ViewBookmarks | null {
  const current = useSyncExternalStore(subscribe, () => keys)
  return useMemo(() => {
    if (!current) return null
    const has = (source: CitationSource) => current.has(sourceKey(source))
    return { has, toggle: (source) => ask({ kind: 'set', source, on: !has(source) }) }
  }, [current])
}
