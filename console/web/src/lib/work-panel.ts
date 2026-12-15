import { isViewOwner, VIEW_PARAMS_QUERY, VIEW_TAB_TITLE_LIMIT } from '@dfs/contracts'
import { mediaFileIcon } from './file-links'
import { PANEL_MODES, type PanelMode } from './layout-prefs'
import { panelSearch, TAB_KEY_QUERY, TAB_QUERY } from './routes'
import { textWidth } from './text-width'

export const NEW_TAB = '_new'
const LEGACY_DRAFT = '_draft'
export const REMEMBERED_PROJECTS_LIMIT = 30
export const REMEMBERED_THREADS_LIMIT = 100
export const TAB_KEY_SEPARATOR = '|'
export const TAB_KEY_LIMIT = 1000

const WINDOW_ID = /^[a-z][a-z0-9-]{0,31}(?:\.[a-z][a-z0-9-]{0,31})?$/
const ICON_NAME = /^[a-z][a-z0-9-]{0,39}$/

export interface TabLabel {
  title?: string
  icon?: string
}

export type TabLabels = Readonly<Record<string, TabLabel>>

export interface PanelState {
  tabs: string[]
  active: string
  labels?: TabLabels
}

export const NEW_TAB_PANEL: PanelState = { tabs: [NEW_TAB], active: NEW_TAB }

export function isViewTab(key: string) {
  return key !== NEW_TAB
}

export interface TabRef {
  window: string
  key: string | null
}

function validKey(key: string) {
  return key.length > 0 && key.length <= TAB_KEY_LIMIT
}

export function tabIdOf(window: string, key: string | null = null) {
  return key === null ? window : `${window}${TAB_KEY_SEPARATOR}${key}`
}

export function tabRefOf(id: string): TabRef | null {
  const index = id.indexOf(TAB_KEY_SEPARATOR)
  const window = index < 0 ? id : id.slice(0, index)
  const key = index < 0 ? null : id.slice(index + 1)
  if (!WINDOW_ID.test(window) || (key !== null && !validKey(key))) return null
  return { window, key }
}

function isTabId(id: string) {
  return id === NEW_TAB || tabRefOf(id) !== null
}

export function tabKeyTitle(key: string) {
  const parts = key.split('/').filter(Boolean)
  return parts[parts.length - 1] ?? key
}

export interface TabWindow {
  icon: string | null
  opensFiles: boolean
}

export function tabIcon(tab: string, state: PanelState | null, window: TabWindow | undefined) {
  const given = state?.labels?.[tab]?.icon
  if (given) return given
  const key = tabRefOf(tab)?.key
  return (key && window?.opensFiles ? mediaFileIcon(key) : null) ?? window?.icon ?? null
}

const FILE_EXTENSION = /\.[A-Za-z0-9]{1,8}$/
export const TAB_NAME_TAIL_WIDTH = 4

export function tabNameParts(label: string): { head: string; tail: string } | null {
  const extension = FILE_EXTENSION.exec(label)?.[0]
  if (!extension) return null
  const stem = [...label.slice(0, -extension.length)]
  let kept = 0
  let width = 0
  while (kept < stem.length && width < TAB_NAME_TAIL_WIDTH) {
    kept++
    width += textWidth(stem[stem.length - kept] ?? '')
  }
  if (kept >= stem.length) return null
  return { head: stem.slice(0, -kept).join(''), tail: stem.slice(-kept).join('') + extension }
}

export const ELLIPSIS = '…'

export function fitHead(head: string, width: number, measure: (text: string) => number) {
  if (measure(head) <= width + 0.5) return head
  const chars = [...head]
  let low = 0
  let high = chars.length
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (measure(chars.slice(0, mid).join('') + ELLIPSIS) <= width + 0.5) low = mid
    else high = mid - 1
  }
  return chars.slice(0, low).join('') + ELLIPSIS
}

export function tabDetail(tab: string, label: string) {
  const key = tabRefOf(tab)?.key
  return key && key !== label ? key : null
}

function withoutLabels(state: PanelState, keep: (tab: string) => boolean): PanelState {
  if (!state.labels) return state
  const entries = Object.entries(state.labels).filter(([tab]) => keep(tab))
  if (entries.length === Object.keys(state.labels).length) return state
  const { labels: _dropped, ...rest } = state
  return entries.length ? { ...rest, labels: Object.fromEntries(entries) } : rest
}

function withLabel(state: PanelState, tab: string, label: TabLabel | null | undefined): PanelState {
  if (!label || (!label.title && !label.icon)) return state
  const current = state.labels?.[tab]
  if (current?.title === label.title && current?.icon === label.icon) return state
  return { ...state, labels: { ...state.labels, [tab]: label } }
}

export function activeTab(state: PanelState) {
  return state.tabs.includes(state.active) ? state.active : (state.tabs[0] ?? NEW_TAB)
}

function settle(tabs: string[], active: string, labels?: TabLabels): PanelState {
  const first = tabs[0]
  if (!first) return NEW_TAB_PANEL
  const state: PanelState = { tabs, active: tabs.includes(active) ? active : first }
  return labels ? withoutLabels({ ...state, labels }, (tab) => tabs.includes(tab)) : state
}

export function openNewTab(state: PanelState): PanelState {
  if (state.tabs.includes(NEW_TAB)) return state.active === NEW_TAB ? state : { ...state, active: NEW_TAB }
  return { ...state, tabs: [...state.tabs, NEW_TAB], active: NEW_TAB }
}

export function openTab(state: PanelState, key: string, label: TabLabel | null = null): PanelState {
  if (!isViewTab(key)) return openNewTab(state)
  if (state.tabs.includes(key)) {
    const labeled = withLabel(state, key, label)
    if (state.active === key) return labeled
    const tabs = state.active === NEW_TAB ? state.tabs.filter((tab) => tab !== NEW_TAB) : state.tabs
    return settle(tabs, key, labeled.labels)
  }
  const tabs = state.active === NEW_TAB ? state.tabs.map((tab) => (tab === NEW_TAB ? key : tab)) : [...state.tabs, key]
  return withLabel(settle(tabs, key, state.labels), key, label)
}

export function selectTab(state: PanelState, key: string): PanelState {
  if (state.active === key || !state.tabs.includes(key)) return state
  return { ...state, active: key }
}

export function canCloseTab(state: PanelState, key: string) {
  return !(key === NEW_TAB && state.tabs.length === 1)
}

export function closeTab(state: PanelState, key: string): PanelState {
  const index = state.tabs.indexOf(key)
  if (index < 0 || !canCloseTab(state, key)) return state
  const tabs = state.tabs.filter((tab) => tab !== key)
  if (state.active !== key) return settle(tabs, state.active, state.labels)
  return settle(tabs, tabs[Math.min(index, tabs.length - 1)] ?? NEW_TAB, state.labels)
}

function keepTabs(state: PanelState, tabs: string[], focus: string): PanelState {
  if (tabs.length === state.tabs.length) return state
  return settle(tabs, tabs.includes(state.active) ? state.active : focus, state.labels)
}

export function closeOtherTabs(state: PanelState, key: string): PanelState {
  return state.tabs.includes(key) ? keepTabs(state, [key], key) : state
}

export function closeTabsRight(state: PanelState, key: string): PanelState {
  const index = state.tabs.indexOf(key)
  return index < 0 ? state : keepTabs(state, state.tabs.slice(0, index + 1), key)
}

export function keepKnownTabs(state: PanelState, known: (key: string) => boolean): PanelState {
  const tabs = state.tabs.filter((tab, index) => state.tabs.indexOf(tab) === index && (!isViewTab(tab) || known(tab)))
  return tabs.length === state.tabs.length ? state : settle(tabs, state.active, state.labels)
}

function sameLabels(a: TabLabels | undefined, b: TabLabels | undefined) {
  const left = Object.entries(a ?? {})
  if (left.length !== Object.keys(b ?? {}).length) return false
  return left.every(([tab, label]) => b?.[tab]?.title === label.title && b?.[tab]?.icon === label.icon)
}

export function samePanel(a: PanelState | null, b: PanelState | null) {
  if (a === b) return true
  if (!a || !b || a.active !== b.active || a.tabs.length !== b.tabs.length) return false
  return a.tabs.every((tab, index) => tab === b.tabs[index]) && sameLabels(a.labels, b.labels)
}

export const DEFAULT_PANEL_MODE: PanelMode = 'collapsed'

export function parsePanelMode(value: unknown): PanelMode {
  return (PANEL_MODES as readonly unknown[]).includes(value) ? (value as PanelMode) : DEFAULT_PANEL_MODE
}

export function expandedMode(mode: PanelMode): PanelMode {
  return mode === 'collapsed' ? 'split' : mode
}

export interface PanelRequest {
  tab: string
  params: string | null
  label?: TabLabel | null
}

export function panelRequestOf(search: string): PanelRequest | null {
  const query = new URLSearchParams(search)
  const window = query.get(TAB_QUERY)
  if (!window) return null
  if (!isViewTab(window)) return { tab: NEW_TAB, params: null }
  const tab = tabIdOf(window, query.get(TAB_KEY_QUERY) || null)
  if (!tabRefOf(tab)) return null
  const params = query.get(VIEW_PARAMS_QUERY)
  return { tab, params: params || null }
}

export function tabSearch(search: string, state: PanelState, mode: PanelMode) {
  if (mode === 'collapsed') return panelSearch(search, { tab: null, key: null, view: null })
  const active = activeTab(state)
  const ref = isViewTab(active) ? tabRefOf(active) : null
  return panelSearch(search, { tab: ref?.window ?? active, key: ref?.key ?? null, view: null })
}

export function windowParams(params: string, name: string | null, key: string | null) {
  if (!name || key === null) return params
  const query = new URLSearchParams(params)
  query.set(name, key)
  return query.toString()
}

export interface ViewDelivery {
  params: string
  nonce: number
}

export type MountedViews = Readonly<Record<string, ViewDelivery>>

export function deliverParams(mounted: MountedViews, key: string, params: string | null): MountedViews {
  const view = mounted[key]
  if (!view) return { ...mounted, [key]: { params: params ?? '', nonce: 0 } }
  if (params === null) return mounted
  return { ...mounted, [key]: { params, nonce: view.nonce + 1 } }
}

export interface RequestOutcome {
  state: PanelState
  deliver: PanelRequest | null
  opened: boolean
}

export function applyPanelRequest(
  state: PanelState,
  request: PanelRequest,
  known: (key: string) => boolean,
): RequestOutcome {
  if (!isViewTab(request.tab)) return { state: openNewTab(state), deliver: null, opened: true }
  if (!known(request.tab)) return { state, deliver: null, opened: false }
  return { state: openTab(state, request.tab, request.label ?? null), deliver: request, opened: true }
}

export interface UrlSyncOutcome {
  handled: number | null
  state: PanelState
  mode: PanelMode
  deliver: PanelRequest | null
  search: string | null
}

export function syncWithUrl({
  handled,
  navigation,
  visible,
  state,
  mode,
  search,
  known,
}: {
  handled: number | null
  navigation: number
  visible: boolean
  state: PanelState
  mode: PanelMode
  search: string
  known: (key: string) => boolean
}): UrlSyncOutcome {
  if (!visible) return { handled: null, state, mode, deliver: null, search: null }
  if (handled === navigation) return { handled, state, mode, deliver: null, search: null }
  const request = panelRequestOf(search)
  const outcome = request ? applyPanelRequest(state, request, known) : { state, deliver: null, opened: false }
  const next = samePanel(outcome.state, state) ? state : outcome.state
  const nextMode = outcome.opened ? expandedMode(mode) : mode
  const written = tabSearch(search, next, nextMode)
  return {
    handled: navigation,
    state: next,
    mode: nextMode,
    deliver: outcome.deliver,
    search: written === search ? null : written,
  }
}

export interface RememberedPanel extends PanelState {
  at: number
  owner?: string
  mode?: PanelMode
}

function parseLabel(value: unknown): TabLabel | null {
  if (!isRecord(value)) return null
  const title =
    typeof value.title === 'string' && value.title.trim() && value.title.length <= VIEW_TAB_TITLE_LIMIT
      ? { title: value.title }
      : {}
  const icon = typeof value.icon === 'string' && ICON_NAME.test(value.icon) ? { icon: value.icon } : {}
  const label = { ...title, ...icon }
  return Object.keys(label).length ? label : null
}

function parseLabels(value: unknown, tabs: readonly string[]): TabLabels | null {
  if (!isRecord(value)) return null
  const entries = Object.entries(value).flatMap(([tab, raw]) => {
    const label = tabs.includes(tab) ? parseLabel(raw) : null
    return label ? [[tab, label] as const] : []
  })
  return entries.length ? Object.fromEntries(entries) : null
}

export interface RememberedProject {
  at: number
  threads: Record<string, RememberedPanel>
}

export type PanelMemory = Record<string, RememberedProject>

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function parseTab(value: unknown) {
  const key = isRecord(value) ? value.key : value
  if (typeof key !== 'string') return null
  return isTabId(key) ? key : null
}

function parseRemembered(value: unknown): RememberedPanel | null {
  if (!isRecord(value) || !Array.isArray(value.tabs) || typeof value.active !== 'string') return null
  const tabs = value.tabs.map(parseTab).filter((tab): tab is string => tab !== null)
  const at = typeof value.at === 'number' && Number.isFinite(value.at) ? value.at : 0
  const owner = isViewOwner(value.owner) ? { owner: value.owner } : {}
  const mode = value.mode === undefined ? {} : { mode: parsePanelMode(value.mode) }
  const labels = parseLabels(value.labels, tabs)
  return { ...keepKnownTabs(settle(tabs, value.active, labels ?? undefined), () => true), at, ...owner, ...mode }
}

export function parsePanelMemory(raw: string | null): PanelMemory {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw ?? 'null')
  } catch {
    return {}
  }
  if (!isRecord(parsed)) return {}
  const memory: PanelMemory = {}
  for (const [projectId, project] of Object.entries(parsed)) {
    if (!isRecord(project) || !isRecord(project.threads)) continue
    const threads: Record<string, RememberedPanel> = {}
    for (const [threadKey, remembered] of Object.entries(project.threads)) {
      if (threadKey === LEGACY_DRAFT) continue
      const panel = parseRemembered(remembered)
      if (panel) threads[threadKey] = panel
    }
    const at = typeof project.at === 'number' && Number.isFinite(project.at) ? project.at : 0
    memory[projectId] = { at, threads }
  }
  return memory
}

function newestFirst<T extends { at: number }>(entries: [string, T][], limit: number) {
  return Object.fromEntries(entries.sort((a, b) => b[1].at - a[1].at).slice(0, limit))
}

export function recallPanel(memory: PanelMemory, projectId: string, threadKey: string): PanelState | null {
  const remembered = memory[projectId]?.threads[threadKey]
  if (!remembered) return null
  return {
    tabs: remembered.tabs,
    active: remembered.active,
    ...(remembered.labels ? { labels: remembered.labels } : {}),
  }
}

export function recallMode(memory: PanelMemory, projectId: string, threadId: string): PanelMode {
  return memory[projectId]?.threads[threadId]?.mode ?? DEFAULT_PANEL_MODE
}

export function recallOwner(memory: PanelMemory, projectId: string, threadKey: string) {
  return memory[projectId]?.threads[threadKey]?.owner ?? null
}

export function rememberPanel(
  memory: PanelMemory,
  projectId: string,
  threadKey: string,
  state: PanelState,
  mode: PanelMode,
  now: number,
  owner: string | null = null,
): PanelMemory {
  const project = memory[projectId]
  const kept = owner ?? project?.threads[threadKey]?.owner
  const entry: RememberedPanel = {
    tabs: state.tabs,
    active: state.active,
    ...(state.labels ? { labels: state.labels } : {}),
    at: now,
    ...(kept ? { owner: kept } : {}),
    mode,
  }
  const threads = newestFirst(Object.entries({ ...project?.threads, [threadKey]: entry }), REMEMBERED_THREADS_LIMIT)
  return newestFirst(Object.entries({ ...memory, [projectId]: { at: now, threads } }), REMEMBERED_PROJECTS_LIMIT)
}

export function forgetThreads(memory: PanelMemory, known: ReadonlySet<string>, keep: ReadonlySet<string>): PanelMemory {
  let changed = false
  const next: PanelMemory = {}
  for (const [projectId, project] of Object.entries(memory)) {
    const entries = Object.entries(project.threads)
    const kept = entries.filter(([key]) => keep.has(key) || known.has(key))
    changed ||= kept.length !== entries.length
    next[projectId] = kept.length === entries.length ? project : { ...project, threads: Object.fromEntries(kept) }
  }
  return changed ? next : memory
}

export function forgetProjects(memory: PanelMemory, known: ReadonlySet<string>): PanelMemory {
  const entries = Object.entries(memory)
  const kept = entries.filter(([projectId]) => known.has(projectId))
  return kept.length === entries.length ? memory : Object.fromEntries(kept)
}

export interface OpenedPanel {
  state: PanelState
  mode: PanelMode
}

export function initialPanel({
  memory,
  projectId,
  threadId,
  known = () => true,
  defaults = [],
}: {
  defaults?: string[]
  memory: PanelMemory
  projectId: string
  threadId: string | null
  known?: (key: string) => boolean
}): OpenedPanel {
  if (threadId !== null) {
    const state = recallPanel(memory, projectId, threadId)
    if (state) return { state: keepKnownTabs(state, known), mode: recallMode(memory, projectId, threadId) }
  }
  const tabs = defaults.filter(known)
  return tabs[0]
    ? { state: { tabs, active: tabs[0] }, mode: 'split' }
    : { state: NEW_TAB_PANEL, mode: DEFAULT_PANEL_MODE }
}

export interface DraftPanels {
  remember: (owner: string, panel: OpenedPanel) => void
  recall: (owner: string) => OpenedPanel | null
  forget: (owner: string) => void
}

export function draftPanels(): DraftPanels {
  const panels = new Map<string, OpenedPanel>()
  return {
    remember: (owner, panel) => {
      panels.set(owner, panel)
    },
    recall: (owner) => panels.get(owner) ?? null,
    forget: (owner) => {
      panels.delete(owner)
    },
  }
}

export function movedPath(path: string, from: string, to: string) {
  if (path === from) return to
  return path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : null
}

export function renameKeyedTabs(state: PanelState, window: string, from: string, to: string): PanelState {
  const renamed = new Map<string, string>()
  for (const tab of state.tabs) {
    const ref = tabRefOf(tab)
    if (ref?.window !== window || ref.key === null) continue
    const next = movedPath(ref.key, from, to)
    if (next !== null && validKey(next)) renamed.set(tab, tabIdOf(window, next))
  }
  if (!renamed.size) return state
  const tabs = state.tabs.map((tab) => renamed.get(tab) ?? tab).filter((tab, index, all) => all.indexOf(tab) === index)
  const labels: Record<string, TabLabel> = {}
  for (const [tab, label] of Object.entries(state.labels ?? {})) {
    const next = renamed.get(tab)
    if (!next) labels[tab] = label
    else {
      const key = tabRefOf(next)?.key ?? ''
      labels[next] = { ...label, title: key.slice(key.lastIndexOf('/') + 1) }
    }
  }
  return settle(tabs, renamed.get(state.active) ?? state.active, Object.keys(labels).length ? labels : undefined)
}
