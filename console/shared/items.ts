import type { CitationSource, LocalizedText, ProjectItem } from '@dfs/contracts'

export const BOOKMARKS_LIMIT = 500
export const ITEMS_PAGE = 100

export interface ProjectItemKindInfo {
  id: string
  window: string
  kind: string
  name: LocalizedText
  icon: string | null
  total: number
  count: number
  text: string | null
}

export interface ProjectItemInfo {
  key: string
  source: CitationSource
  kind: string
  kindName: LocalizedText
  code: string | null
  name: string
  detail: string | null
  icon: string | null
  thumb: string | null
}

export interface ProjectItemsResponse {
  kinds: ProjectItemKindInfo[]
  items: ProjectItemInfo[]
  starting: LocalizedText[]
  failed: LocalizedText[]
}

export type BookmarkState = 'here' | 'missing' | 'unknown'

export interface Bookmark extends ProjectItemInfo {
  state: BookmarkState
}

export interface BookmarksResponse {
  bookmarks: Bookmark[]
}

export type SetBookmarkResponse = { ok: true; bookmarks: Bookmark[] } | { ok: false; error: string }

export type CiteItemResponse =
  | { ok: true; title: string; text: string; handoff: string | null }
  | { ok: false; error: string }

export type StoredItem = Pick<ProjectItem, 'kind' | 'name'> & { code?: string; detail?: string; icon?: string }

export function itemKindId(window: string, kind: string) {
  return `${window}/${kind}`
}

export function itemLabel(item: { code: string | null; name: string }) {
  return [item.code, item.name].filter(Boolean).join(' ')
}
