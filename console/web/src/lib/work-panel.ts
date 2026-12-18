import { VIEW_PARAMS_QUERY, VIEW_TAB_TITLE_LIMIT } from '@dfs/contracts'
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

export function fitName(head: string, tail: string, width: number, measure: (text: string) => number) {
  const room = width - measure(tail)
  if (measure(head) <= room + 0.5) return { head, tail }
  const lead = [...head][0]
  if (lead !== undefined && room >= measure(lead + ELLIPSIS)) return { head: fitHead(head, room, measure), tail }
  return { head: fitHead(head + tail, width, measure), tail: '' }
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

export interface RememberedWorkspace extends PanelState {
  at: number
  mode: PanelMode
  focus?: true
}

export type WorkspaceMemory = Record<string, RememberedWorkspace>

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function parseTab(value: unknown) {
  const key = isRecord(value) ? value.key : value
  if (typeof key !== 'string') return null
  return isTabId(key) ? key : null
}

function finiteAt(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function parseTabs(value: Record<string, unknown>): PanelState | null {
  if (!Array.isArray(value.tabs) || typeof value.active !== 'string') return null
  const tabs = value.tabs.map(parseTab).filter((tab): tab is string => tab !== null)
  const labels = parseLabels(value.labels, tabs)
  return keepKnownTabs(settle(tabs, value.active, labels ?? undefined), () => true)
}

function hasViewTab(state: PanelState) {
  return state.tabs.some(isViewTab)
}

function parseWorkspace(value: unknown): RememberedWorkspace | null {
  if (!isRecord(value)) return null
  const state = parseTabs(value)
  if (!state) return null
  const mode = parsePanelMode(value.mode)
  return {
    ...state,
    at: finiteAt(value.at),
    mode,
    ...(value.focus === true && mode === 'collapsed' ? { focus: true } : {}),
  }
}

function legacyWorkspace(project: unknown): RememberedWorkspace | null {
  if (!isRecord(project) || !isRecord(project.threads)) return null
  let newest: { at: number; value: Record<string, unknown> } | null = null
  for (const [threadKey, value] of Object.entries(project.threads)) {
    if (threadKey === LEGACY_DRAFT || !isRecord(value)) continue
    const at = finiteAt(value.at)
    if (!newest || at > newest.at) newest = { at, value }
  }
  const state = newest ? parseTabs(newest.value) : null
  if (!newest || !state || !hasViewTab(state)) return null
  return { ...state, at: newest.at, mode: newest.value.mode === 'maximized' ? 'maximized' : 'split' }
}

export function migrateLegacyMemory(raw: string | null): WorkspaceMemory {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw ?? 'null')
  } catch {
    return {}
  }
  if (!isRecord(parsed)) return {}
  const memory: WorkspaceMemory = {}
  for (const [projectId, project] of Object.entries(parsed)) {
    const workspace = legacyWorkspace(project)
    if (workspace) memory[projectId] = workspace
  }
  return newestFirst(Object.entries(memory), REMEMBERED_PROJECTS_LIMIT)
}

export function parseWorkspaceMemory(raw: string | null): WorkspaceMemory {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw ?? 'null')
  } catch {
    return {}
  }
  if (!isRecord(parsed)) return {}
  const memory: WorkspaceMemory = {}
  for (const [projectId, value] of Object.entries(parsed)) {
    const workspace = parseWorkspace(value)
    if (workspace) memory[projectId] = workspace
  }
  return memory
}

function newestFirst<T extends { at: number }>(entries: [string, T][], limit: number) {
  return Object.fromEntries(entries.sort((a, b) => b[1].at - a[1].at).slice(0, limit))
}

export interface OpenedPanel {
  state: PanelState
  mode: PanelMode
  focus: boolean
}

export function rememberWorkspace(
  memory: WorkspaceMemory,
  projectId: string,
  panel: OpenedPanel,
  now: number,
): WorkspaceMemory {
  const { state, mode } = panel
  const entry: RememberedWorkspace = {
    tabs: state.tabs,
    active: state.active,
    ...(state.labels ? { labels: state.labels } : {}),
    at: now,
    mode,
    ...(panel.focus && mode === 'collapsed' ? { focus: true } : {}),
  }
  return newestFirst(Object.entries({ ...memory, [projectId]: entry }), REMEMBERED_PROJECTS_LIMIT)
}

export function forgetProjects(memory: WorkspaceMemory, known: ReadonlySet<string>): WorkspaceMemory {
  const entries = Object.entries(memory)
  const kept = entries.filter(([projectId]) => known.has(projectId))
  return kept.length === entries.length ? memory : Object.fromEntries(kept)
}

export function initialPanel({
  memory,
  projectId,
  known = () => true,
  defaults = [],
}: {
  defaults?: string[]
  memory: WorkspaceMemory
  projectId: string
  known?: (key: string) => boolean
}): OpenedPanel {
  const remembered = memory[projectId]
  if (remembered) {
    const state = keepKnownTabs(
      { tabs: remembered.tabs, active: remembered.active, ...(remembered.labels ? { labels: remembered.labels } : {}) },
      known,
    )
    if (remembered.focus || hasViewTab(state) || remembered.mode === 'collapsed')
      return { state, mode: remembered.mode, focus: Boolean(remembered.focus) }
  }
  const tabs = defaults.filter(known)
  return tabs[0]
    ? { state: { tabs, active: tabs[0] }, mode: 'split', focus: false }
    : { state: NEW_TAB_PANEL, mode: DEFAULT_PANEL_MODE, focus: false }
}

export function restoreLabel(state: PanelState | null) {
  return state !== null && hasViewTab(state) ? 'restore' : 'open'
}

export function addTab(state: PanelState, key: string, label: TabLabel | null = null): PanelState {
  if (!isViewTab(key) || state.tabs.includes(key)) return withLabel(state, key, label)
  if (state.active === NEW_TAB && !hasViewTab(state)) return openTab(state, key, label)
  return withLabel({ ...state, tabs: [...state.tabs, key] }, key, label)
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

export function pinTabs(state: PanelState, pinned: readonly string[]): PanelState {
  const front = pinned.filter((tab) => state.tabs.includes(tab))
  const tabs = [...front, ...state.tabs.filter((tab) => !front.includes(tab))]
  return tabs.every((tab, index) => tab === state.tabs[index]) ? state : { ...state, tabs }
}
