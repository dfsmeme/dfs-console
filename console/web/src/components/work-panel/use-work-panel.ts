import type { LocalizedText } from '@dfs/contracts'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { PANEL_TABS_KEY, type PanelMode, readPref, writePref } from '@/lib/layout-prefs'
import { onFileRenamed } from '@/lib/project-files/renames'
import { rewriteUrl, useNavigations } from '@/lib/router'
import {
  applyPanelRequest,
  closeOtherTabs,
  closeTab,
  closeTabsRight,
  DEFAULT_PANEL_MODE,
  deliverParams,
  draftPanels,
  expandedMode,
  forgetProjects,
  forgetThreads,
  initialPanel,
  isViewTab,
  type MountedViews,
  movedPath,
  type OpenedPanel,
  openNewTab,
  type PanelMemory,
  type PanelRequest,
  type PanelState,
  parsePanelMemory,
  rememberPanel,
  renameKeyedTabs,
  samePanel,
  selectTab,
  syncWithUrl,
  type TabLabel,
  tabIdOf,
  tabRefOf,
  tabSearch,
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
  mode: PanelMode
  setMode: (mode: PanelMode) => void
  mounted: MountedViews
  open: (key: string, params: string | null, label?: TabLabel | null) => void
  openNew: () => void
  select: (key: string) => void
  close: (key: string) => void
  closeOthers: (key: string) => void
  closeRight: (key: string) => void
}

export function readPanelMemory(): PanelMemory {
  return parsePanelMemory(readPref(PANEL_TABS_KEY))
}

function writeMemory(next: PanelMemory, previous: PanelMemory) {
  if (next !== previous) writePref(PANEL_TABS_KEY, JSON.stringify(next))
}

export function forgetRemovedProjects(projectIds: ReadonlySet<string>) {
  const memory = readPanelMemory()
  writeMemory(forgetProjects(memory, projectIds), memory)
}

export function forgetRemovedThreads(threadIds: ReadonlySet<string>, keep: ReadonlySet<string>) {
  const memory = readPanelMemory()
  writeMemory(forgetThreads(memory, threadIds, keep), memory)
}

const drafts = draftPanels()

export function settleDraftMemory(projectId: string, owner: string, threadId: string) {
  const panel = drafts.recall(owner)
  if (!panel) return
  const memory = readPanelMemory()
  writeMemory(rememberPanel(memory, projectId, threadId, panel.state, panel.mode, Date.now(), owner), memory)
  drafts.forget(owner)
}

function writeUrl(panel: OpenedPanel) {
  rewriteUrl(location.pathname + tabSearch(location.search, panel.state, panel.mode) + location.hash)
}

export function useWorkPanel({
  projectId,
  threadId,
  owner,
  ready,
  visible,
  views,
}: {
  projectId: string
  threadId: string | null
  owner: string
  ready: boolean
  visible: boolean
  views: readonly WorkView[] | null
}): WorkPanelApi {
  const navigation = useNavigations()
  const [panel, setPanel] = useState<OpenedPanel | null>(null)
  const [mounted, setMounted] = useState<MountedViews>({})
  const handled = useRef<number | null>(null)
  const pending = useRef<PanelRequest[]>([])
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
  useLayoutEffect(() => {
    if (panel || !ready || viewKeys === null) return
    let next = initialPanel({
      memory: readPanelMemory(),
      projectId,
      threadId,
      known,
      defaults: defaults?.split(' ').filter(Boolean),
    })
    for (const request of pending.current.splice(0)) {
      const outcome = applyPanelRequest(next.state, request, known)
      next = { state: outcome.state, mode: outcome.opened ? expandedMode(next.mode) : next.mode }
      deliver(outcome.deliver)
    }
    setPanel(next)
  }, [panel, ready, viewKeys, projectId, threadId, known, deliver, defaults])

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
      setPanel({ state: outcome.state, mode: outcome.mode })
    else if (outcome.search !== null) writeUrl(panel)
  }, [visible, panel, navigation, known, deliver])

  useEffect(() => {
    if (!panel) return
    if (threadId === null) drafts.remember(owner, panel)
    else {
      const memory = readPanelMemory()
      writeMemory(rememberPanel(memory, projectId, threadId, panel.state, panel.mode, Date.now(), owner), memory)
    }
    if (visibleRef.current) writeUrl(panel)
  }, [panel, projectId, threadId, owner])

  useEffect(() => {
    if (threadId !== null) return
    return () => drafts.forget(owner)
  }, [threadId, owner])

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
      return samePanel(next, current.state) && mode === current.mode ? current : { state: next, mode }
    })
  }, [])

  const open = useCallback(
    (key: string, params: string | null, label: TabLabel | null = null) => {
      const request = { tab: key, params: params || null, label }
      if (!panelRef.current) {
        pending.current.push(request)
        return
      }
      if (isViewTab(key) && !known(key)) return
      if (isViewTab(key)) deliver(request)
      change((current) => applyPanelRequest(current, request, known).state, true)
    },
    [change, deliver, known],
  )
  const setMode = useCallback(
    (mode: PanelMode) => setPanel((current) => (!current || current.mode === mode ? current : { ...current, mode })),
    [],
  )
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
    mode: panel?.mode ?? DEFAULT_PANEL_MODE,
    setMode,
    mounted,
    open,
    openNew,
    select,
    close,
    closeOthers,
    closeRight,
  }
}
