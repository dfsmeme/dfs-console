import { ASSET_KINDS, type AssetKind } from '@dfs/contracts'
import { useCallback, useSyncExternalStore } from 'react'
import {
  type AssetOrder,
  type AssetSort,
  DEFAULT_ORDER,
  defaultOrderOf,
  isAssetSort,
  isSortOrder,
} from '../../../shared/asset-sort'

export type Display = 'cards' | 'list'
export type Grouping = 'none' | 'kind'

export interface ViewPrefs extends AssetOrder {
  display: Display
  group: Grouping
  collapsed: AssetKind[]
}

export const VIEW_PREFS_KEY = 'dfs-assets-view'

export const DEFAULT_PREFS: ViewPrefs = { display: 'cards', ...DEFAULT_ORDER, group: 'kind', collapsed: [] }

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function storedRecord(text: string | null) {
  try {
    return record(text ? JSON.parse(text) : null)
  } catch {
    return {}
  }
}

export function withChosen(text: string | null, patch: Partial<ViewPrefs>) {
  return JSON.stringify({ ...storedRecord(text), ...patch })
}

export function parseViewPrefs(text: string | null): ViewPrefs {
  const raw = storedRecord(text)
  const sort = isAssetSort(raw.sort) ? raw.sort : DEFAULT_PREFS.sort
  const collapsed = Array.isArray(raw.collapsed) ? raw.collapsed : []
  return {
    display: raw.display === 'cards' || raw.display === 'list' ? raw.display : DEFAULT_PREFS.display,
    sort,
    order: isSortOrder(raw.order) ? raw.order : defaultOrderOf(sort),
    group: raw.group === 'none' || raw.group === 'kind' ? raw.group : DEFAULT_PREFS.group,
    collapsed: ASSET_KINDS.filter((kind) => collapsed.includes(kind)),
  }
}

export function sortedBy(prefs: AssetOrder, sort: AssetSort): AssetOrder {
  if (prefs.sort === sort) return { sort, order: prefs.order === 'asc' ? 'desc' : 'asc' }
  return { sort, order: defaultOrderOf(sort) }
}

export function toggledGroup(collapsed: readonly AssetKind[], kind: AssetKind) {
  return collapsed.includes(kind) ? collapsed.filter((item) => item !== kind) : [...collapsed, kind]
}

function readStored() {
  try {
    return localStorage.getItem(VIEW_PREFS_KEY)
  } catch {
    return null
  }
}

function writeStored(text: string) {
  try {
    localStorage.setItem(VIEW_PREFS_KEY, text)
    return true
  } catch {
    return false
  }
}

let memory: string | null = null
let cachedText: string | null | undefined
let cachedPrefs = DEFAULT_PREFS
const listeners = new Set<() => void>()

function currentText() {
  return readStored() ?? memory
}

function snapshot() {
  const text = currentText()
  if (text !== cachedText) {
    cachedText = text
    cachedPrefs = parseViewPrefs(text)
  }
  return cachedPrefs
}

function subscribe(onChange: () => void) {
  listeners.add(onChange)
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === VIEW_PREFS_KEY) onChange()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(onChange)
    window.removeEventListener('storage', onStorage)
  }
}

function save(patch: Partial<ViewPrefs>) {
  memory = withChosen(currentText(), patch)
  writeStored(memory)
  for (const listener of listeners) listener()
}

export function useViewPrefs() {
  const prefs = useSyncExternalStore(subscribe, snapshot)
  const update = useCallback((patch: Partial<ViewPrefs>) => save(patch), [])
  return [prefs, update] as const
}
