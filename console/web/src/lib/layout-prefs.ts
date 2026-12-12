import { useCallback, useSyncExternalStore } from 'react'

const CHANGE_EVENT = 'dfs:layout-pref'

export const SIDEBAR_COLLAPSED_KEY = 'dfs-sidebar-collapsed'
export const PANEL_SHARE_KEY = 'dfs-work-panel-share'
export const PANEL_TABS_KEY = 'dfs-work-panel-tabs'
export const SIDEBAR_CHILDREN_OPEN_KEY = 'dfs-sidebar-children-open'
export const NEEDS_YOU_COLLAPSED_KEY = 'dfs-needs-you-collapsed'

export const SIDEBAR_WIDTH = 240
export const SIDEBAR_COLLAPSED_WIDTH = 56
export const CHAT_MIN_WIDTH = 360
export const PANEL_MIN_WIDTH = 480
export const PANEL_DEFAULT_SHARE = 0.6
export const PANEL_COMFORT_WIDTH = 640
export const PANEL_KEY_STEP = 16

export const PANEL_MODES = ['split', 'maximized', 'collapsed'] as const
export type PanelMode = (typeof PANEL_MODES)[number]

const memory = new Map<string, string | null>()

export function readPref(key: string) {
  if (memory.has(key)) return memory.get(key) ?? null
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function writePref(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
    memory.delete(key)
  } catch {
    memory.set(key, value)
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

export function subscribePrefs(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

export function parseBooleanPref(raw: string | null, fallback: boolean) {
  if (raw === '1') return true
  if (raw === '0') return false
  return fallback
}

export function parseOptionalBooleanPref(raw: string | null) {
  if (raw === '1') return true
  if (raw === '0') return false
  return null
}

export function parseShare(raw: string | null) {
  const share = Number(raw)
  return raw !== null && Number.isFinite(share) && share > 0 && share < 1 ? share : PANEL_DEFAULT_SHARE
}

export function workspaceSpace(windowWidth: number, sidebarCollapsed: boolean) {
  return windowWidth - (sidebarCollapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_WIDTH)
}

export function panelWidthLimits(space: number) {
  const max = Math.max(0, space - CHAT_MIN_WIDTH)
  return { min: Math.min(PANEL_MIN_WIDTH, max), max }
}

export function clampPanelWidth(width: number, space: number) {
  const { min, max } = panelWidthLimits(space)
  return Math.round(Math.min(Math.max(width, min), max))
}

export function panelWidth(share: number, space: number) {
  return clampPanelWidth(space * share, space)
}

export function shareOf(width: number, space: number) {
  if (space <= 0) return PANEL_DEFAULT_SHARE
  return Math.round((clampPanelWidth(width, space) / space) * 1000) / 1000
}

export function sidebarCrowded(windowWidth: number) {
  return workspaceSpace(windowWidth, false) < CHAT_MIN_WIDTH + PANEL_COMFORT_WIDTH
}

export function sidebarCollapsed(chosen: boolean | null, crowded: boolean, peeking: boolean) {
  return crowded ? !peeking : (chosen ?? false)
}

export function useOptionalBooleanPref(key: string) {
  const raw = useSyncExternalStore(subscribePrefs, () => readPref(key))
  const set = useCallback((next: boolean) => writePref(key, next ? '1' : '0'), [key])
  return [parseOptionalBooleanPref(raw), set] as const
}

export function useBooleanPref(key: string, fallback: boolean) {
  const raw = useSyncExternalStore(subscribePrefs, () => readPref(key))
  const value = parseBooleanPref(raw, fallback)
  const set = useCallback(
    (next: boolean) => writePref(key, next === fallback ? null : next ? '1' : '0'),
    [key, fallback],
  )
  return [value, set] as const
}

export function usePanelShare() {
  const raw = useSyncExternalStore(subscribePrefs, () => readPref(PANEL_SHARE_KEY))
  const set = useCallback((next: number) => writePref(PANEL_SHARE_KEY, String(next)), [])
  return [parseShare(raw), set] as const
}
