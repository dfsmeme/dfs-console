import { PLUGIN_OWNER_QUERY, PLUGIN_PROJECT_QUERY } from '@dfs/contracts'
import { useEffect, useState } from 'react'

export const STYLE_TABS = ['usage', 'materials', 'originals', 'curation', 'examples', 'proposals', 'history'] as const
export type StyleTab = (typeof STYLE_TABS)[number]

export type StyleView = {
  page: 'style'
  id: string
  tab: StyleTab
  file: string | null
  version: number | null
  against: number | null
}
export const EFFECT_TABS = ['description', 'originals', 'code', 'history'] as const
export type EffectTab = (typeof EFFECT_TABS)[number]

export type EffectView = {
  page: 'effect'
  id: string
  tab: EffectTab
  file: string | null
  version: number | null
}
export const LIST_SHOWS = ['styles', 'effects', 'brand', 'favorites', 'loose', 'unused'] as const
export type ListShow = (typeof LIST_SHOWS)[number]

export interface ListState {
  show: ListShow
  collection: string | null
  query: string
  item: string | null
}

export type ListView = { page: 'list' } & ListState
export type ViewState = ListView | { page: 'new' } | StyleView | EffectView

const PICKING_PARAM = 'picking'
const KEPT = [PLUGIN_PROJECT_QUERY, PLUGIN_OWNER_QUERY, PICKING_PARAM, 'theme']
const STYLE_PARAM = 'style'
const TAB_PARAM = 'tab'
const FILE_PARAM = 'file'
const VERSION_PARAM = 'v'
const AGAINST_PARAM = 'vs'
const NEW_PARAM = 'new'
const EFFECT_PARAM = 'effect'
const LIBRARY_PARAM = 'lib'
const EFFECTS_LIBRARY = 'effects'
const SHOW_PARAM = 'show'
const COLLECTION_PARAM = 'collection'
const QUERY_PARAM = 'q'
const ITEM_PARAM = 'item'
const LIST_PARAMS = [LIBRARY_PARAM, SHOW_PARAM, COLLECTION_PARAM, QUERY_PARAM, ITEM_PARAM]
const FIRST_LIST: ListState = { show: 'styles', collection: null, query: '', item: null }

function tabOf(value: string | null, file: string | null): StyleTab {
  const known = STYLE_TABS.find((tab) => tab === value)
  return known ?? (file ? 'materials' : 'usage')
}

function versionOf(value: string | null) {
  const version = Number(value)
  return value && Number.isInteger(version) && version > 0 ? version : null
}

export function styleView(
  id: string,
  tab: StyleTab = 'usage',
  file: string | null = null,
  version: number | null = null,
  against: number | null = null,
): StyleView {
  return { page: 'style', id, tab, file, version, against }
}

export function effectView(
  id: string,
  tab: EffectTab = 'description',
  file: string | null = null,
  version: number | null = null,
): EffectView {
  return { page: 'effect', id, tab, file, version }
}

function readList(params: URLSearchParams): ListView {
  const show = LIST_SHOWS.find((each) => each === params.get(SHOW_PARAM))
  return {
    page: 'list',
    show: show ?? (params.get(LIBRARY_PARAM) === EFFECTS_LIBRARY ? 'effects' : FIRST_LIST.show),
    collection: params.get(COLLECTION_PARAM) || null,
    query: params.get(QUERY_PARAM) ?? '',
    item: params.get(ITEM_PARAM) || null,
  }
}

export function readViewState(search: string): ViewState {
  const params = new URLSearchParams(search)
  const id = params.get(STYLE_PARAM)
  const file = params.get(FILE_PARAM) || null
  const effect = params.get(EFFECT_PARAM)
  if (effect)
    return effectView(
      effect,
      EFFECT_TABS.find((tab) => tab === params.get(TAB_PARAM)) ?? 'description',
      file,
      versionOf(params.get(VERSION_PARAM)),
    )
  if (id)
    return styleView(
      id,
      tabOf(params.get(TAB_PARAM), file),
      file,
      versionOf(params.get(VERSION_PARAM)),
      versionOf(params.get(AGAINST_PARAM)),
    )
  return params.has(NEW_PARAM) ? { page: 'new' } : readList(params)
}

export function writeViewState(state: ViewState, search = '') {
  const current = new URLSearchParams(search)
  const params = new URLSearchParams()
  for (const key of KEPT) {
    const value = current.get(key)
    if (value) params.set(key, value)
  }
  if (state.page === 'style') {
    params.set(STYLE_PARAM, state.id)
    if (state.tab !== 'usage' || state.file) params.set(TAB_PARAM, state.tab)
    if (state.file) params.set(FILE_PARAM, state.file)
    if (state.version) params.set(VERSION_PARAM, String(state.version))
    if (state.against) params.set(AGAINST_PARAM, String(state.against))
  }
  if (state.page === 'new') params.set(NEW_PARAM, '1')
  if (state.page === 'list') {
    if (state.collection) params.set(COLLECTION_PARAM, state.collection)
    else if (state.show !== FIRST_LIST.show) params.set(SHOW_PARAM, state.show)
    if (state.query.trim()) params.set(QUERY_PARAM, state.query.trim())
    if (state.item) params.set(ITEM_PARAM, state.item)
  }
  if (state.page === 'effect') {
    params.set(EFFECT_PARAM, state.id)
    if (state.tab !== 'description') params.set(TAB_PARAM, state.tab)
    if (state.file) params.set(FILE_PARAM, state.file)
    if (state.version) params.set(VERSION_PARAM, String(state.version))
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

export function viewStateFromParams(params: Readonly<Record<string, string>>, current: ViewState): ViewState {
  const next = readViewState(new URLSearchParams(params).toString())
  return next.page === 'list' && !LIST_PARAMS.some((key) => params[key]) ? current : next
}

export function shownParams(state: ViewState) {
  return Object.fromEntries(new URLSearchParams(writeViewState(state)))
}

export function picksFromLibrary(search: string) {
  const params = new URLSearchParams(search)
  return params.get(PICKING_PARAM) === '1' && params.has(PLUGIN_OWNER_QUERY) && params.has(PLUGIN_PROJECT_QUERY)
}

export function opensAsPage(embedded: boolean, search: string) {
  return !embedded || !new URLSearchParams(search).has(PLUGIN_OWNER_QUERY)
}

let lastList: ListView | null = null

export function rememberedList() {
  return lastList
}

export function listAround(state: ViewState): ListView {
  if (lastList) return lastList
  if (state.page === 'style') return { page: 'list', ...FIRST_LIST, item: state.id }
  if (state.page === 'effect') return { page: 'list', ...FIRST_LIST, show: 'effects', item: state.id }
  return { page: 'list', ...FIRST_LIST }
}

export function backToList(options: { force?: boolean; gone?: boolean } = {}) {
  const list = listAround(readViewState(window.location.search))
  return navigate(options.gone ? { ...list, item: null } : list, { force: options.force ?? false })
}

export function updateList(patch: Partial<ListState>) {
  const current = readViewState(window.location.search)
  if (current.page === 'list') void navigate({ ...current, ...patch }, { replace: true, force: true })
}

type Guard = () => boolean
let leaveGuard: Guard | null = null
let pendingLeave: ((go: boolean) => void) | null = null
const listeners = new Set<() => void>()
const askListeners = new Set<(ask: boolean) => void>()

function notify() {
  for (const listener of listeners) listener()
}

export function setLeaveGuard(guard: Guard | null) {
  leaveGuard = guard
}

function confirmLeave(): Promise<boolean> {
  if (!leaveGuard?.()) return Promise.resolve(true)
  return new Promise((resolve) => {
    pendingLeave = resolve
    for (const listener of askListeners) listener(true)
  })
}

export function answerLeave(go: boolean) {
  const resolve = pendingLeave
  pendingLeave = null
  for (const listener of askListeners) listener(false)
  resolve?.(go)
}

export function useLeaveQuestion() {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    askListeners.add(setAsking)
    return () => {
      askListeners.delete(setAsking)
    }
  }, [])
  return asking
}

export async function navigate(next: ViewState, options: { replace?: boolean; force?: boolean } = {}) {
  if (!options.force && !(await confirmLeave())) return false
  const url = `${window.location.pathname}${writeViewState(next, window.location.search)}`
  if (options.replace) window.history.replaceState(null, '', url)
  else window.history.pushState(null, '', url)
  notify()
  return true
}

function readShown() {
  const state = readViewState(window.location.search)
  if (state.page === 'list') lastList = state
  return state
}

export function useViewState() {
  const [state, setState] = useState(readShown)
  useEffect(() => {
    const update = () => setState(readShown())
    listeners.add(update)
    window.addEventListener('popstate', update)
    return () => {
      listeners.delete(update)
      window.removeEventListener('popstate', update)
    }
  }, [])
  return state
}
