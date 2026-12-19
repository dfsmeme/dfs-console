import { useSyncExternalStore } from 'react'

export const KEPT_PAGES_LIMIT = 2
export const KEPT_PAGE_MS = 10 * 60 * 1000

export interface PageTarget {
  pluginId: string
  projectId: string | null
}

export interface KeptPage extends PageTarget {
  key: number
  params: string
  broken: boolean
  hiddenAt: number | null
}

export interface KeptPages {
  pages: readonly KeptPage[]
  next: number
}

export const NO_PAGES: KeptPages = { pages: [], next: 1 }

export function showPage(state: KeptPages, target: PageTarget, params: string, now: number): KeptPages {
  const found = state.pages.find((page) => page.pluginId === target.pluginId)
  const reusable =
    found?.projectId === target.projectId &&
    (found.hiddenAt === null || (now - found.hiddenAt < KEPT_PAGE_MS && (params === '' || params === found.params)))
  if (found && reusable && found.hiddenAt === null && state.pages[0] === found) return state
  const page: KeptPage =
    found && reusable
      ? { ...found, hiddenAt: null }
      : { ...target, key: state.next, params, broken: false, hiddenAt: null }
  const others = state.pages.filter((candidate) => candidate !== found)
  return {
    pages: [page, ...hidden(others, now)].slice(0, KEPT_PAGES_LIMIT),
    next: page.key === state.next ? state.next + 1 : state.next,
  }
}

function hidden(pages: readonly KeptPage[], now: number) {
  return pages
    .filter((page) => !page.broken)
    .map((page) => (page.hiddenAt === null ? { ...page, hiddenAt: now } : page))
}

export function hidePages(state: KeptPages, now: number): KeptPages {
  return state.pages.some((page) => page.hiddenAt === null) ? { ...state, pages: hidden(state.pages, now) } : state
}

export function dropPages(state: KeptPages, drop: (page: KeptPage) => boolean): KeptPages {
  const pages = state.pages.filter((page) => !drop(page))
  return pages.length === state.pages.length ? state : { ...state, pages }
}

export function expirePages(state: KeptPages, now: number): KeptPages {
  return dropPages(state, (page) => page.hiddenAt !== null && now - page.hiddenAt >= KEPT_PAGE_MS)
}

export function nextExpiry(state: KeptPages) {
  const times = state.pages.flatMap((page) => (page.hiddenAt === null ? [] : [page.hiddenAt + KEPT_PAGE_MS]))
  return times.length ? Math.min(...times) : null
}

export function noteParams(state: KeptPages, key: number, params: string): KeptPages {
  if (!state.pages.some((page) => page.key === key && page.params !== params)) return state
  return { ...state, pages: state.pages.map((page) => (page.key === key ? { ...page, params } : page)) }
}

export function noteBroken(state: KeptPages, key: number, broken: boolean): KeptPages {
  const found = state.pages.find((page) => page.key === key)
  if (!found || found.broken === broken) return state
  if (broken && found.hiddenAt !== null) return dropPages(state, (page) => page === found)
  return { ...state, pages: state.pages.map((page) => (page === found ? { ...page, broken } : page)) }
}

let current = NO_PAGES
let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

function replace(next: KeptPages) {
  if (next === current) return
  current = next
  if (timer) clearTimeout(timer)
  const expiry = nextExpiry(next)
  timer =
    expiry === null
      ? null
      : setTimeout(() => replace(expirePages(current, Date.now())), Math.max(0, expiry - Date.now()))
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useKeptPages() {
  return useSyncExternalStore(subscribe, () => current).pages
}

export const visitPage = (target: PageTarget, params: string) => replace(showPage(current, target, params, Date.now()))
export const leavePages = () => replace(hidePages(current, Date.now()))
export const dropKeptPages = (drop: (page: KeptPage) => boolean) => replace(dropPages(current, drop))
export const notePageParams = (key: number, params: string) => replace(noteParams(current, key, params))
export const notePageBroken = (key: number, broken: boolean) => replace(noteBroken(current, key, broken))
