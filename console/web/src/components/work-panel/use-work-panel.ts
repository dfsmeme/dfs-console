import type { LocalizedText } from '@dfs/contracts'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { LEGACY_PANEL_TABS_KEY, type PanelMode, readPref, WORKSPACES_KEY, writePref } from '@/lib/layout-prefs'
import { onFileRenamed } from '@/lib/project-files/renames'
import { rewriteUrl, useNavigations } from '@/lib/router'
import {
  addTab,
  applyPanelRequest,
  closeOtherTabs,
  closeTab,
  closeTabsRight,
  DEFAULT_PANEL_MODE,
  deliverParams,
  expandedMode,
  forgetProjects,
  initialPanel,
  isViewTab,
  type MountedViews,
  migrateLegacyMemory,
  movedPath,
  NEW_TAB_PANEL,
  type OpenedPanel,
  openNewTab,
  type PanelRequest,
  type PanelState,
  parseWorkspaceMemory,
  pinTabs,
  rememberWorkspace,
  renameKeyedTabs,
  samePanel,
  selectTab,
  syncWithUrl,
  type TabLabel,
  tabIdOf,
  tabRefOf,
  tabSearch,
  type WorkspaceMemory,
} from '@/lib/work-panel'
import type { PluginStatus } from '../../../../shared/api'
import { FILE_WINDOW } from '../../../../shared/project-files'

export interface WorkView {
  key: string
  plugin: string
  name: LocalizedText
  icon: string | null
  opensFiles: boolean
  global: boolean
  windowKey: string | null
  newTab: boolean
  viewUrl: string
  status: PluginStatus | undefined
  keyTitle?: (key: string) => string | null
}

export function viewOfTab(views: readonly WorkView[] | null, tab: string) {
  const ref = tabRefOf(tab)
  const view = ref ? views?.find((candidate) => candidate.key === ref.window) : undefined
  return view && ref && (view.windowKey === null) === (ref.key === null) ? { view, key: ref.key } : null
}

export interface WorkPanelApi {
  state: PanelState | null
  pinned: readonly string[]
  remembered: PanelState | null
  mode: PanelMode
  focus: boolean
  setMode: (mode: PanelMode) => void
  mounted: MountedViews
  open: (key: string, params: string | null, label?: TabLabel | null) => void
  add: (key: string, params: string | null, label?: TabLabel | null) => void
  openNew: () => void
  select: (key: string) => void
  close: (key: string) => void
  closeOthers: (key: string) => void
  closeRight: (key: string) => void
}

export function readWorkspaceMemory(): WorkspaceMemory {
  const raw = readPref(WORKSPACES_KEY)
  if (raw !== null) return parseWorkspaceMemory(raw)
  const migrated = migrateLegacyMemory(readPref(LEGACY_PANEL_TABS_KEY))
  writePref(WORKSPACES_KEY, JSON.stringify(migrated))
  return migrated
}

function rememberedPanel(projectId: string): OpenedPanel | null {
  const remembered = readWorkspaceMemory()[projectId]
  if (!remembered) return null
  const { tabs, active, labels, mode, focus } = remembered
  return { state: { tabs, active, ...(labels ? { labels } : {}) }, mode, focus: Boolean(focus) }
}

function writeMemory(next: WorkspaceMemory, previous: WorkspaceMemory) {
  if (next !== previous) writePref(WORKSPACES_KEY, JSON.stringify(next))
}

export function forgetRemovedProjects(projectIds: ReadonlySet<string>) {
  const memory = readWorkspaceMemory()
  writeMemory(forgetProjects(memory, projectIds), memory)
}

function writeUrl(panel: OpenedPanel) {
  rewriteUrl(location.pathname + tabSearch(location.search, panel.state, panel.mode) + location.hash)
}

export function useWorkPanel({
  projectId,
  ready,
  visible,
  views,
}: {
  projectId: string
  ready: boolean
  visible: boolean
  views: readonly WorkView[] | null
}): WorkPanelApi {
  const navigation = useNavigations()
  const [panel, setPanel] = useState<OpenedPanel | null>(null)
  const [early, setEarly] = useState(() => rememberedPanel(projectId))
  const earlyChosen = useRef(false)
  const [mounted, setMounted] = useState<MountedViews>({})
  const handled = useRef<number | null>(null)
  const pending = useRef<{ request: PanelRequest; add: boolean }[]>([])
  const untouched = useRef<OpenedPanel | null>(null)
  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const panelRef = useRef(panel)
  panelRef.current = panel

  const viewKeys = views ? views.map((view) => `${view.key}${view.windowKey ? '=' : ''}`).join(' ') : null
  const known = useCallback(
    (key: string) => {
      const ref = tabRefOf(key)
      return Boolean(ref && viewKeys?.split(' ').includes(`${ref.window}${ref.key === null ? '' : '='}`))
    },
    [viewKeys],
  )

  const deliver = useCallback((request: PanelRequest | null) => {
    if (request) setMounted((current) => deliverParams(current, request.tab, request.params))
  }, [])

  const defaults = views
    ?.filter((view) => view.key === view.plugin && view.status?.workspace?.order !== undefined)
    .sort((a, b) => (a.status?.workspace?.order ?? 0) - (b.status?.workspace?.order ?? 0))
    .map((view) => view.key)
    .join(' ')
  const pinned = useMemo(() => defaults?.split(' ').filter(Boolean) ?? [], [defaults])
  useLayoutEffect(() => {
    if (panel || !ready || viewKeys === null) return
    const memory = readWorkspaceMemory()
    let next = initialPanel({ memory, projectId, known, defaults: defaults?.split(' ').filter(Boolean) })
    if (!memory[projectId]) untouched.current = next
    if (earlyChosen.current && early) next = { ...next, mode: early.mode, focus: early.focus }
    for (const { request, add } of pending.current.splice(0)) {
      if (add) {
        if (!known(request.tab)) continue
        if (!next.state.tabs.includes(request.tab)) deliver(request)
        next = { ...next, state: addTab(next.state, request.tab, request.label ?? null) }
        continue
      }
      const outcome = applyPanelRequest(next.state, request, known)
      next = outcome.opened
        ? { state: outcome.state, mode: expandedMode(next.mode), focus: false }
        : { ...next, state: outcome.state }
      deliver(outcome.deliver)
    }
    setPanel(next)
  }, [panel, ready, viewKeys, projectId, known, deliver, defaults, early])

  useLayoutEffect(() => {
    if (!panel) return
    const state = pinTabs(panel.state, pinned)
    if (state !== panel.state) setPanel({ ...panel, state })
  }, [panel, pinned])

  useLayoutEffect(() => {
    if (!panel) return
    const outcome = syncWithUrl({
      handled: handled.current,
      navigation,
      visible,
      state: panel.state,
      mode: panel.mode,
      search: location.search,
      known,
    })
    handled.current = outcome.handled
    deliver(outcome.deliver)
    if (outcome.state !== panel.state || outcome.mode !== panel.mode)
      setPanel({ state: outcome.state, mode: outcome.mode, focus: outcome.mode === 'collapsed' && panel.focus })
    else if (outcome.search !== null) writeUrl(panel)
  }, [visible, panel, navigation, known, deliver])

  useEffect(() => {
    if (!panel) return
    if (panel !== untouched.current) {
      untouched.current = null
      const memory = readWorkspaceMemory()
      writeMemory(rememberWorkspace(memory, projectId, panel, Date.now()), memory)
    }
    if (visibleRef.current) writeUrl(panel)
  }, [panel, projectId])

  const shownTab = panel && panel.mode !== 'collapsed' && isViewTab(panel.state.active) ? panel.state.active : null
  useEffect(() => {
    if (!shownTab) return
    setMounted((current) => (current[shownTab] ? current : deliverParams(current, shownTab, null)))
  }, [shownTab])

  const change = useCallback((update: (state: PanelState) => PanelState, expand = false) => {
    setPanel((current) => {
      if (!current) return current
      const next = update(current.state)
      const mode = expand ? expandedMode(current.mode) : current.mode
      if (samePanel(next, current.state) && mode === current.mode) return current
      return { state: next, mode, focus: mode === 'collapsed' && current.focus }
    })
  }, [])

  const open = useCallback(
    (key: string, params: string | null, label: TabLabel | null = null) => {
      const request = { tab: key, params: params || null, label }
      if (!panelRef.current) {
        pending.current.push({ request, add: false })
        return
      }
      if (isViewTab(key) && !known(key)) return
      if (isViewTab(key)) deliver(request)
      change((current) => applyPanelRequest(current, request, known).state, true)
    },
    [change, deliver, known],
  )
  const add = useCallback(
    (key: string, params: string | null, label: TabLabel | null = null) => {
      const request = { tab: key, params: params || null, label }
      if (!panelRef.current) {
        pending.current.push({ request, add: true })
        return
      }
      if (!isViewTab(key) || !known(key)) return
      if (!panelRef.current.state.tabs.includes(key)) deliver(request)
      change((current) => addTab(current, key, label))
    },
    [change, deliver, known],
  )
  const setMode = useCallback((mode: PanelMode) => {
    if (!panelRef.current) {
      earlyChosen.current = true
      setEarly((current) => ({ state: current?.state ?? NEW_TAB_PANEL, mode, focus: mode === 'collapsed' }))
      return
    }
    setPanel((current) =>
      !current || current.mode === mode ? current : { ...current, mode, focus: mode === 'collapsed' },
    )
  }, [])
  useEffect(
    () =>
      onFileRenamed((rename) => {
        if (rename.projectId !== projectId) return
        const before = panelRef.current?.state
        if (!before) return
        const after = renameKeyedTabs(before, FILE_WINDOW, rename.from, rename.to)
        if (after === before) return
        change(() => after)
        setMounted((current) => {
          const entries = Object.entries(current).map(([key, value]) => {
            const ref = tabRefOf(key)
            const moved = ref?.window === FILE_WINDOW && ref.key ? movedPath(ref.key, rename.from, rename.to) : null
            return [moved === null ? key : tabIdOf(FILE_WINDOW, moved), value] as const
          })
          return Object.fromEntries(entries)
        })
      }),
    [projectId, change],
  )
  const openNew = useCallback(() => change(openNewTab), [change])
  const select = useCallback((key: string) => change((current) => selectTab(current, key)), [change])
  const closeWith = useCallback(
    (update: (state: PanelState) => PanelState) => {
      const before = panelRef.current?.state
      if (!before) return
      const kept = new Set(update(before).tabs)
      change(update)
      setMounted((current) => {
        const entries = Object.entries(current).filter(([key]) => kept.has(key) || !before.tabs.includes(key))
        return entries.length === Object.keys(current).length ? current : Object.fromEntries(entries)
      })
    },
    [change],
  )
  const close = useCallback((key: string) => closeWith((current) => closeTab(current, key)), [closeWith])
  const closeOthers = useCallback((key: string) => closeWith((current) => closeOtherTabs(current, key)), [closeWith])
  const closeRight = useCallback((key: string) => closeWith((current) => closeTabsRight(current, key)), [closeWith])

  return {
    state: panel?.state ?? null,
    pinned,
    remembered: panel?.state ?? early?.state ?? null,
    mode: panel?.mode ?? early?.mode ?? DEFAULT_PANEL_MODE,
    focus: panel?.focus ?? early?.focus ?? false,
    setMode,
    mounted,
    open,
    add,
    openNew,
    select,
    close,
    closeOthers,
    closeRight,
  }
}
