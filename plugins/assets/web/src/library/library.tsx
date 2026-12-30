import type { AssetKind } from '@dfs/contracts'
import { copyOf } from '@dfs/contracts'
import { AreaLoading } from '@dfs/ui/components/area-loading'
import { LibraryFrame, useLibraryLayout } from '@dfs/ui/components/library-frame'
import { SelectionBar, SelectionPanel } from '@dfs/ui/components/selection-panel'
import { Alert, AlertDescription } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { allFavorite, useOrganize } from '@dfs/ui/components/use-organize'
import { libraryShellCopy } from '@dfs/ui/copy/components/library'
import { type DeviceSelection, deviceScan } from '@dfs/ui/lib/asset-scan'
import { copyText } from '@dfs/ui/lib/clipboard'
import { isEditableField } from '@dfs/ui/lib/context-menu'
import { useCopy } from '@dfs/ui/lib/language'
import { useRevealed } from '@dfs/ui/lib/loading-delay'
import { allPicked, type PickKeys, useMultiSelect } from '@dfs/ui/lib/multi-select'
import { pickedFromInput } from '@dfs/ui/lib/pick-files'
import { refDragProps, useCanDragRefs } from '@dfs/ui/lib/ref-drag'
import { overlayOpen, useEscapeClear } from '@dfs/ui/lib/select-all'
import { canPickHandles, pickWithHandles } from '@dfs/ui/lib/upload-handles'
import { useContextMenu } from '@dfs/ui/lib/use-context-menu'
import { useWidth } from '@dfs/ui/lib/use-width'
import { cn } from '@dfs/ui/lib/utils'
import { isMobileLayout } from '@dfs/ui/lib/view-layout'
import { FolderSymlink, Images, ListFilter, Plus, SquareCheck, TriangleAlert, Upload, X } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { BarAction } from '@/components/bar-action'
import { KeptTail } from '@/components/kept-tail'
import {
  assignCollections,
  createCollection,
  deleteCollection,
  favoriteAssets as favoriteItems,
  fetchAsset,
  fetchExisting,
  renameCollection,
  useImportJob,
  useServerEvent,
  useStorageMoving,
} from '@/lib/api'
import {
  closeInHost,
  composeInHost,
  embedded,
  onViewParams,
  type PageActionInput,
  postViewParams,
  useHostModal,
  usePageActions,
  useSelectedRefs,
} from '@/lib/host'
import { watchMobileLayout } from '@/lib/view-layout'
import { sortedBy, toggledGroup, useViewPrefs, type ViewPrefs } from '@/lib/view-prefs'
import {
  asksUnused,
  asLibrary,
  opensAsPage,
  panelParams,
  picksFromLibrary,
  readViewState,
  segmentOf,
  shownParams,
  type ViewState,
  writeViewState,
} from '@/lib/view-state'
import type { AssetDetail, AssetItem, RemoteAssetItem } from '../../../shared/api'
import type { AssetSort } from '../../../shared/asset-sort'
import { cardCopy } from '../../../shared/copy/hand-off'
import { addCopy } from '../copy/library/add'
import { assetNavCopy } from '../copy/library/asset-nav'
import { libraryCopy } from '../copy/library/library'
import { organizeCopy } from '../copy/library/organize'
import { remoteAssetsCopy } from '../copy/library/remote-assets'
import { AREA_EMPTY, AreaCenter, AreaFailure, DetailState, EmptyLibrary, StaleListAlert } from './area-states'
import { ASSET_MENU_ATTR, AssetVisual } from './asset-card'
import { AssetDetailBody, AssetDetailHeader, DeleteAssetDialog } from './asset-detail'
import { assetSections, shownAssets } from './asset-groups'
import { AssetMenu, CollectionMenu } from './asset-menu'
import { AssetNav, COLLECTION_MENU_ATTR, placeName } from './asset-nav'
import { AssetCards, type AssetViewProps } from './asset-sections'
import { AssetTable } from './asset-table'
import { DeleteAssetsDialog } from './delete-assets-dialog'
import { KindFilter, ProjectScope, SearchBox } from './filters'
import { FolderStrip } from './folder-strip'
import { childFolders, folderCount } from './folder-view'
import { handOffCard, usedInProject } from './hand-off'
import { ImportDialog } from './import-dialog'
import { hasUnseenImportResult, importSummary, isImportRunning } from './import-result'
import { splitTail } from './kept-tail'
import { listCountText, listEmpty } from './list-count'
import { LocationTrail, SourceToggle, useCrumbFocus } from './location-bar'
import { OfflineButton } from './offline'
import { ProjectBar } from './project-bar'
import {
  ALL_MACHINES,
  assetWho,
  MachineFilter,
  RemoteAssetGroups,
  RemoteAssetSide,
  THIS_MACHINE,
  useRemoteAssets,
} from './remote-assets'
import { remoteOpenGone, reopenRemote, shownMachines, shownRemote } from './remote-open'
import { SourceActions } from './source-actions'
import { StandaloneUploads, UploadsLine, useHasUploads } from './uploads-line'
import { useAssetDetail, useAssetList, useUnusedCount } from './use-assets'
import { useFileDrop } from './use-file-drop'
import { unansweredText } from './use-groups'
import type { Reveal } from './use-list-focus'
import { type CurrentProject, useProjectAssets } from './use-project-assets'
import { DisplaySwitch, SortMenu } from './view-options'

const PAGE = opensAsPage(embedded, window.location.search)
const HOST_PAGE = embedded && PAGE
const IN_CONVERSATION = embedded && !PAGE
const PICKING = IN_CONVERSATION && picksFromLibrary(window.location.search)
const HOST_BAR = HOST_PAGE || PICKING

function useViewState() {
  const [state, setState] = useState(() => readViewState(location.search))
  const [located, setLocated] = useState(0)
  const update = useCallback((patch: Partial<ViewState>) => {
    setState((current) => {
      const next = { ...current, ...patch }
      if (patch.segment === undefined && patch.asset !== undefined && patch.asset !== current.asset) next.segment = null
      history.replaceState(history.state, '', `${location.pathname}${writeViewState(next, location.search)}`)
      return next
    })
  }, [])
  useEffect(() => {
    const cleaned = writeViewState(readViewState(location.search), location.search)
    if (cleaned !== location.search) history.replaceState(history.state, '', `${location.pathname}${cleaned}`)
  }, [])
  useEffect(() => {
    if (HOST_BAR) postViewParams(shownParams(PICKING ? asLibrary(state) : state))
    else if (IN_CONVERSATION) postViewParams(panelParams(state))
  }, [state])
  useEffect(
    () =>
      onViewParams((params) => {
        if (params.scope === 'all' || params.scope === 'project') {
          update({
            scope: params.scope,
            filterProject: null,
            source: null,
            folder: null,
            asset: null,
            kind: null,
            query: '',
            show: null,
            collection: null,
          })
        }
        if (!params.asset) return
        update({ asset: params.asset, segment: segmentOf(new Map(Object.entries(params))) })
        setLocated((count) => count + 1)
      }),
    [update],
  )
  return [state, update, located] as const
}

const UNSEEN_DOT = {
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-destructive',
  info: 'bg-info',
} as const

function Refreshing() {
  return useRevealed() ? <Spinner className="size-3" data-list-refreshing /> : null
}

function useMobileLayout() {
  return useSyncExternalStore((onChange) => watchMobileLayout(document.documentElement, onChange), isMobileLayout)
}

const PICKED_CHECK_MS = 250
const STACK_FILTERS_BELOW = 600
const DISPLAY_INLINE_WIDTH = 480
const SORT_LABEL_WIDTH = 640
const SORT_LABEL_WIDTH_MOBILE = 400
const PICK_LABEL_WIDTH = 700
const TRAIL_WIDTH = 640
const BAR_LABEL_WIDTH = 860

export function Library() {
  const tx = useCopy(libraryCopy)
  const shell = useCopy(libraryShellCopy)
  const navCopy = useCopy(assetNavCopy)

  const [state, update, located] = useViewState()
  const detailKey = `${state.asset}:${located}`
  const frameRef = useRef<HTMLDivElement>(null)
  const layout = useLibraryLayout(frameRef)
  const wide = layout.side
  const [navOpen, setNavOpen] = useState(false)
  const { unused, refreshUnused } = useUnusedCount(state)
  const multi = useMultiSelect<AssetItem>()
  const [reveal, setReveal] = useState<Reveal | null>(null)
  const [deletingPicked, setDeletingPicked] = useState<readonly string[]>([])
  const [deletePickedOpen, setDeletePickedOpen] = useState(false)
  const collectionMenu = useContextMenu(COLLECTION_MENU_ATTR)
  const [prefs, setPrefs] = useViewPrefs()
  const { list, fresh, error, refresh, patch } = useAssetList(state, prefs)
  const retryList = () => {
    refresh()
    if (!unused) refreshUnused()
  }
  const scopeProject = state.scope === 'project' ? state.project : state.filterProject
  const [remoteRevision, refreshRemote] = useState(0)
  const remoteListed = useRemoteAssets(state.query, state.kind, !PICKING, scopeProject, remoteRevision)
  const [machine, setMachine] = useState(ALL_MACHINES)
  const peerOnly = !PICKING && !state.source && machine !== ALL_MACHINES && machine !== THIS_MACHINE
  const remoteShown = shownMachines(remoteListed)
  const mobile = useMobileLayout()
  const add = useCopy(addCopy)
  const sources = useCopy(remoteAssetsCopy)
  const combined = !state.source && machine === ALL_MACHINES && remoteShown.length > 0
  const filterBarRef = useRef<HTMLDivElement>(null)
  const barWidth = useWidth(filterBarRef)
  const stacked = mobile || (!layout.nav && barWidth < STACK_FILTERS_BELOW)
  const roomy = barWidth >= TRAIL_WIDTH
  const gridRef = useRef<HTMLDivElement>(null)
  const sourcePanel = useId()
  const [sourceShown, setSourceShown] = useState<{ id: string; open: boolean } | null>(null)
  const crumbFocus = useCrumbFocus(state.folder ?? null, fresh)
  const openFolder = (source: string | null, folder: string | null) => {
    crumbFocus.follow()
    update({ source, folder, asset: null })
  }
  const offlineSources = useMemo(
    () => new Set(list?.sources?.flatMap(({ id, offline }) => (offline ? [id] : []))),
    [list],
  )
  const revealing = useRef(false)
  const { detail, missing, failure, retry, setDetail } = useAssetDetail(state.asset)
  const hasUploads = useHasUploads()
  const moving = useStorageMoving()
  const job = useImportJob()
  const [importing, setImporting] = useState(false)
  const [device, setDevice] = useState<DeviceSelection | null>(null)
  const [follow, setFollow] = useState<{ source: string; folder: string }>()
  const [linkIds, setLinkIds] = useState<string[] | null>(null)
  const closeAdd = () => {
    setImporting(false)
    setDevice(null)
    setLinkIds(null)
  }
  const associate = (ids: string[], directory = false) => {
    setFollow(
      directory && loaded.source && loaded.folder ? { source: loaded.source, folder: loaded.folder } : undefined,
    )
    setLinkIds(ids)
    setImporting(true)
  }
  const addFiles = (selection: DeviceSelection) => {
    if (!selection.files.length && !selection.skipped.length) return
    setLinkIds(null)
    setDevice(selection)
    setImporting(true)
  }
  const fromInput = (files: File[]) => {
    const { scan, skipped } = deviceScan()
    addFiles({ files: pickedFromInput(files, scan), skipped })
  }
  const fileInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const assetMenu = useContextMenu(ASSET_MENU_ATTR)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<AssetDetail | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)

  const select = useCallback((id: string | null) => update({ asset: id }), [update])
  const closeDetail = () => {
    const closed = state.asset
    select(null)
    if (!closed || !wide) return
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return
      gridRef.current
        ?.querySelector<HTMLElement>(`[data-asset="${CSS.escape(closed)}"]`)
        ?.focus({ preventScroll: true })
    })
  }
  const [remotePicked, setRemotePicked] = useState<RemoteAssetItem | null>(null)
  const remoteOpen = shownRemote(remotePicked, remoteListed)
  const remoteOnline = remoteOpen
    ? (remoteShown.find((entry) => entry.machine === remoteOpen.machine)?.online ?? false)
    : false
  useEffect(() => {
    if (state.asset || state.source) setRemotePicked(null)
    if (state.source) setMachine(THIS_MACHINE)
  }, [state.asset, state.source])
  useEffect(() => {
    if (remotePicked && remoteOpenGone(remotePicked, remoteListed)) setRemotePicked(null)
  }, [remoteListed, remotePicked])
  useEffect(() => {
    if (peerOnly && remoteListed.confirmed && !remoteShown.some((entry) => entry.machine === machine))
      setMachine(ALL_MACHINES)
  }, [peerOnly, remoteListed, remoteShown, machine])
  const openRemote = useCallback(
    (asset: RemoteAssetItem) => {
      select(null)
      reopenRemote(asset.ref)
      setRemotePicked(asset)
    },
    [select],
  )
  const changeView = useCallback(
    (patch: Partial<ViewPrefs>) => {
      revealing.current = true
      setPrefs(patch)
    },
    [setPrefs],
  )
  const sortBy = (sort: AssetSort) => changeView(sortedBy(prefs, sort))
  const toggleSection = (kind: AssetKind) => setPrefs({ collapsed: toggledGroup(prefs.collapsed, kind) })

  const revealed = useRef(-1)
  useLayoutEffect(() => {
    void prefs
    if (!fresh || !list) return
    if (!revealing.current && revealed.current === located) return
    revealing.current = false
    revealed.current = located
    if (state.asset) setReveal({ id: state.asset, at: performance.now() })
  }, [prefs, fresh, list, located, state.asset])

  const placeKey = JSON.stringify([
    machine,
    state.source,
    state.folder,
    state.show,
    state.collection,
    state.kind,
    state.scope,
    state.filterProject,
    state.query,
  ])
  const lastPlace = useRef(placeKey)
  useLayoutEffect(() => {
    if (!fresh || lastPlace.current === placeKey) return
    lastPlace.current = placeKey
    const viewport = gridRef.current?.closest('[data-slot="scroll-area-viewport"]')
    if (viewport) viewport.scrollTop = 0
  }, [fresh, placeKey])
  const showProject = state.scope === 'all' || !state.project
  const canDrag = useCanDragRefs(IN_CONVERSATION && !PICKING && state.project !== null)
  const currentProject = list?.currentProject?.id === state.project ? list.currentProject : null
  const jobRunning = isImportRunning(job)
  const unseenTone = hasUnseenImportResult(job) ? importSummary(job).tone : null
  const pickWith = (directory: boolean) => {
    if (!canPickHandles()) {
      ;(directory ? folderInput : fileInput).current?.click()
      return
    }
    const { scan, skipped } = deviceScan()
    pickWithHandles(directory, scan)
      .then((files) => addFiles({ files, skipped }))
      .catch((caught: Error) =>
        toastManager.add({ type: 'error', title: tx.uploadFailed, description: caught.message }),
      )
  }
  const dragging = useFileDrop(addFiles)

  const project: CurrentProject | null = state.project
    ? {
        id: state.project,
        name: currentProject?.name ?? null,
        dir: currentProject?.dir ?? null,
        gone: currentProject !== null && currentProject.name === null && (list?.projectNamesKnown ?? false),
      }
    : null
  const projectAssets = useProjectAssets(project, PICKING)
  const reachable = project !== null && !project.gone

  const loadedState = useRef(state)
  if (fresh) loadedState.current = state
  const loaded = loadedState.current
  const empty = list ? listEmpty(list, loaded) : null
  const onlyPlace = !loaded.kind && !loaded.query.trim() && !loaded.filterProject
  const emptyText =
    onlyPlace && loaded.collection
      ? tx.emptyCollection
      : onlyPlace && loaded.show === 'favorites'
        ? tx.noFavorites
        : tx.noMatch
  const areaEmpty = empty === 'library' || empty === 'project'
  const centerEmpty = areaEmpty && !combined && !peerOnly
  const unread = list === null ? error : null
  const loading = list === null && !error

  const marked = (items: readonly AssetItem[]) => {
    patch(items)
    multi.refresh(items)
    const shown = items.find((item) => item.id === detail?.id)
    if (shown && detail) setDetail({ ...detail, favorite: shown.favorite, collections: shown.collections })
  }
  const organize = useOrganize<AssetItem>({
    api: { assignCollections, createCollection, deleteCollection, favoriteItems, renameCollection },
    copy: useCopy(organizeCopy),
    collections: list?.collections ?? [],
    onMarked: marked,
    onCollectionGone: (id) => {
      if (state.collection === id) update({ collection: null })
    },
  })
  useHostModal(organize.open, organize.close)
  const collectionGone =
    fresh && list !== null && state.collection !== null && !list.collections.some(({ id }) => id === state.collection)
  useEffect(() => {
    if (collectionGone) update({ collection: null })
  }, [collectionGone, update])
  const sections = useMemo(() => (list ? assetSections(list.assets, prefs.group) : []), [list, prefs.group])
  const listed = shownAssets(sections, prefs.collapsed)
  const { refresh: refreshPicked, drop: dropPicked } = multi
  useEffect(() => {
    if (list) refreshPicked(list.assets)
  }, [list, refreshPicked])
  useSelectedRefs(
    PICKING
      ? null
      : (multi.active ? [...multi.picked.keys()] : detail && detail.id === state.asset ? [detail.id] : []).map(
          (id) => ({ kind: 'asset', id }),
        ),
  )
  const pickedIds = useRef<readonly string[]>([])
  pickedIds.current = [...multi.picked.keys()]
  const pickedCheck = useRef<ReturnType<typeof setTimeout> | null>(null)
  useServerEvent('library', ({ probe }) => {
    if (probe || !pickedIds.current.length) return
    if (pickedCheck.current) clearTimeout(pickedCheck.current)
    pickedCheck.current = setTimeout(() => {
      const ids = pickedIds.current
      if (!ids.length) return
      fetchExisting(ids)
        .then((left) => {
          const kept = new Set(left)
          dropPicked(ids.filter((id) => !kept.has(id)))
        })
        .catch(() => {})
    }, PICKED_CHECK_MS)
  })
  useEscapeClear(multi.active || PICKING, multi.active ? multi.exit : closeInHost)
  const selectAll = () => multi.add(listed)
  const selectAllLatest = useRef(selectAll)
  selectAllLatest.current = selectAll
  useEffect(() => {
    if (!multi.active) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'a' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return
      if (overlayOpen() || isEditableField(event.target instanceof Element ? event.target : null)) return
      event.preventDefault()
      selectAllLatest.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [multi.active])
  const activate = (asset: AssetItem, keys: PickKeys) => {
    if (PICKING || !multi.gesture(asset, keys, listed)) select(asset.id)
  }
  const deletePicked = () => {
    setDeletingPicked([...multi.picked.keys()])
    setDeletePickedOpen(true)
  }

  const viewProps: AssetViewProps | null = list
    ? {
        sections,
        picking: multi.active,
        picked: multi.picked,
        reveal,
        onActivate: activate,
        collapsed: prefs.collapsed,
        onToggleSection: toggleSection,
        selected: state.asset,
        within: loaded.source ? (loaded.folder ?? null) : null,
        showProject,
        projectNamesKnown: list.projectNamesKnown,
        markOf: PICKING && projectAssets ? projectAssets.markOf : null,
        renaming,
        onSelect: select,
        dragOf:
          canDrag && !multi.active
            ? (asset) =>
                refDragProps({ kind: 'asset', id: asset.id, label: copyOf(cardCopy).cardTitle(asset.name) }, () =>
                  withDetail(asset, tx.handOffFailed, handOff),
                )
            : null,
        onRenamed: (saved) => {
          setRenaming(null)
          if (!saved) return
          patch([saved])
          if (detail?.id === saved.id) setDetail(saved)
        },
      }
    : null

  const unknown = asksUnused(loaded) && list ? unansweredText(list.unanswered) : null
  const remoteGroups = (
    <RemoteAssetGroups
      machines={remoteShown}
      only={peerOnly ? machine : null}
      canHandOff={IN_CONVERSATION}
      selected={remoteOpen?.ref ?? null}
      onOpen={openRemote}
    />
  )
  const picksUnanswered = PICKING && projectAssets?.unanswered.length ? unansweredText(projectAssets.unanswered) : null
  const counted = list && !centerEmpty && !unknown ? listCountText(list, loaded) : null
  const browsing = !loaded.show && !loaded.collection && !loaded.kind && !loaded.query.trim() && !loaded.filterProject
  const countInBar = !combined && (roomy || browsing)
  const subfolders =
    list?.folders && browsing && !scopeProject && !peerOnly && !multi.active && (loaded.folder || !layout.nav)
      ? childFolders(list.folders, loaded.source, loaded.folder)
      : []
  const linked = list?.sources?.find((s) => s.id === loaded.source)
  const sourceOpen = linked ? (sourceShown?.id === linked.id ? sourceShown.open : linked.offline) : false
  const folderAssets = loaded.folder && list ? list.assets.map((asset) => asset.id) : []
  const wholeFolder =
    !!linked &&
    !multi.active &&
    browsing &&
    !!list &&
    folderCount(list, linked.id, loaded.folder) === list.assets.length
  const archiveSource = job?.archive?.source
  const place = placeName(list, state, navCopy)
  const locationBar = (
    <>
      <div
        className={cn(
          'flex h-10 shrink-0 items-center gap-1.5 border-b px-4 max-sm:h-11',
          !roomy && remoteShown.length && 'h-auto flex-wrap py-1.5 max-sm:h-auto',
        )}
        data-location-bar
      >
        <MachineFilter
          machines={remoteShown}
          value={state.source ? THIS_MACHINE : machine}
          stacked={!roomy}
          onChange={(id) => {
            setMachine(id)
            if (id !== THIS_MACHINE) update({ source: null, folder: null })
          }}
        />
        {peerOnly ? null : (
          <LocationTrail
            folder={state.source ? (state.folder ?? null) : null}
            place={place}
            compact={!roomy}
            tight={barWidth < BAR_LABEL_WIDTH}
            current={crumbFocus.current}
            onOpen={(folder) => openFolder(folder ? (state.source ?? null) : null, folder)}
          />
        )}
        {countInBar && !peerOnly && counted ? (
          <span className="ms-1 shrink-0 text-muted-foreground text-xs tabular-nums" data-asset-count>
            {counted}
          </span>
        ) : null}
        {fresh || error || peerOnly || !list ? null : <Refreshing />}
        <div className="ms-auto flex shrink-0 items-center gap-1.5">
          {linked && !PICKING && !peerOnly ? (
            <SourceToggle
              source={linked}
              open={sourceOpen}
              labelled={barWidth >= BAR_LABEL_WIDTH}
              panel={sourcePanel}
              onToggle={() => setSourceShown({ id: linked.id, open: !sourceOpen })}
            />
          ) : null}
          {embedded && fresh && !PICKING && !peerOnly && (multi.active ? multi.picked.size : folderAssets.length) ? (
            <BarAction
              icon={<FolderSymlink />}
              label={multi.active ? add.associate : add.project}
              labelled={roomy}
              onClick={() => associate(multi.active ? [...multi.picked.keys()] : folderAssets, wholeFolder)}
              data-associate
            />
          ) : null}
          {embedded ? (
            <OfflineButton
              labelled={barWidth >= BAR_LABEL_WIDTH}
              project={scopeProject ?? state.project}
              onClose={() => refreshRemote((n) => n + 1)}
              onOpen={(id) => {
                setMachine(THIS_MACHINE)
                update({
                  asset: id,
                  scope: 'all',
                  source: null,
                  folder: null,
                  filterProject: null,
                  query: '',
                  kind: null,
                })
              }}
            />
          ) : null}
        </div>
      </div>
      {linked && !PICKING && !peerOnly && sourceOpen ? (
        <SourceActions
          key={linked.id}
          panel={sourcePanel}
          source={linked}
          projects={list?.projects ?? []}
          onJob={() => {
            setSourceShown({ id: linked.id, open: true })
            setImporting(true)
          }}
          onRemove={() => openFolder(null, null)}
        />
      ) : null}
    </>
  )
  const local = (
    <>
      {moving || (error && !unread) || hasUploads ? (
        <div className="flex flex-col gap-3 px-4 pt-4">
          {moving ? (
            <Alert variant="warning" data-storage-moving>
              <TriangleAlert />
              <AlertDescription className="text-warning-foreground">{tx.movingPaused}</AlertDescription>
            </Alert>
          ) : null}
          {error && !unread ? <StaleListAlert error={error} onRetry={retryList} /> : null}
          <UploadsLine />
        </div>
      ) : null}
      {loading ? (
        <AreaCenter>
          <AreaLoading title={tx.loading} className={AREA_EMPTY} />
        </AreaCenter>
      ) : null}
      {unread ? <AreaFailure title={tx.listFailed} error={unread} onRetry={retryList} /> : null}
      {centerEmpty ? (
        <EmptyLibrary
          projectOnly={empty === 'project'}
          onShowAll={() => update({ scope: 'all' })}
          onImport={() => setImporting(true)}
        />
      ) : null}
      {unknown ? <AreaFailure title={tx.unusedUnknown} error={unknown} onRetry={refresh} /> : null}
      {list && !centerEmpty && !unknown ? (
        <>
          {!countInBar || picksUnanswered ? (
            <p
              className="flex flex-wrap items-center gap-1.5 px-4 pt-3 text-muted-foreground text-xs tabular-nums"
              data-asset-count={countInBar ? undefined : ''}
            >
              {combined ? <span className="font-medium text-foreground text-sm">{sources.thisMachine}</span> : null}
              {countInBar ? null : counted}
              {combined && empty === 'project' ? (
                <Button size="xs" variant="ghost" onClick={() => update({ scope: 'all' })}>
                  {tx.viewAll}
                </Button>
              ) : null}
              {picksUnanswered ? <span data-uses-unanswered>{picksUnanswered}</span> : null}
            </p>
          ) : null}
          {subfolders.length ? (
            <FolderStrip
              key={`${loaded.source}/${loaded.folder}`}
              folders={subfolders}
              offline={offlineSources}
              onOpen={openFolder}
            />
          ) : null}
          {areaEmpty ? null : empty === 'filtered' ? (
            <p className="px-4 pt-2 pb-4 text-muted-foreground" data-empty="filtered">
              {emptyText}
            </p>
          ) : viewProps && prefs.display === 'list' ? (
            <AssetTable {...viewProps} order={prefs} onSort={sortBy} />
          ) : viewProps ? (
            <AssetCards {...viewProps} opensAside={wide && state.asset !== null} />
          ) : null}
          {list.total > list.assets.length ? (
            <p className="px-4 pb-4 text-muted-foreground text-xs" data-list-limited>
              {copyOf(libraryCopy).firstOnly(list.assets.length)}
            </p>
          ) : null}
        </>
      ) : null}
    </>
  )
  const grid = (
    <ScrollArea
      className="min-h-0 min-w-0 flex-1"
      fill={(areaEmpty || unread !== null || loading || unknown !== null) && !remoteShown.length}
      data-asset-grid
    >
      <div ref={gridRef} className="flex min-h-full flex-col">
        {peerOnly ? null : local}
        {peerOnly && !remoteListed.confirmed ? (
          <AreaCenter>
            <AreaLoading title={tx.loading} className={AREA_EMPTY} />
          </AreaCenter>
        ) : machine === THIS_MACHINE || state.source ? null : (
          remoteGroups
        )}
      </div>
    </ScrollArea>
  )

  const handOff = (asset: AssetDetail) => {
    if (!state.project) return
    composeInHost(handOffCard(asset, state.project)).catch((caught: Error) =>
      toastManager.add({ type: 'error', title: tx.handOffFailed, description: caught.message }),
    )
  }
  const withDetail = (asset: AssetItem, failed: string, then: (detail: AssetDetail) => void) => {
    fetchAsset(asset.id)
      .then((found) => (found ? then(found) : toastManager.add({ type: 'error', title: failed, description: tx.gone })))
      .catch((caught: Error) => toastManager.add({ type: 'error', title: failed, description: caught.message }))
  }
  const menuDeps = {
    assets: list?.assets ?? [],
    canHandOff: IN_CONVERSATION && reachable,
    bookmarkable: state.project !== null && state.scope === 'project',
    canAddToProject: (asset: AssetItem) => reachable && projectAssets?.pathsOf(asset.id)?.length === 0,
    organizes: !PICKING,
    onDetail: (asset: AssetItem) => select(asset.id),
    onHandOff: (asset: AssetItem) => withDetail(asset, tx.handOffFailed, handOff),
    onAddToProject: (asset: AssetItem) => {
      select(asset.id)
      projectAssets?.add(asset)
    },
    onCopyId: (asset: AssetItem) =>
      void copyText(asset.id).then((copied) =>
        toastManager.add(
          copied
            ? { type: 'success', title: tx.copiedId, description: asset.id }
            : { type: 'error', title: tx.copyFailed, description: asset.id },
        ),
      ),
    onRename: (asset: AssetItem) => setRenaming(asset.id),
    onDelete: (asset: AssetItem) =>
      withDetail(asset, tx.deleteFailed, (found) => {
        setDeleting(found)
        setDeleteOpen(true)
      }),
    picked: multi.active ? multi.picked : null,
    collection: state.collection,
    onFavorite: organize.favorite,
    onCollections: organize.openCollections,
    onTakeOut: organize.takeOut,
    onDeletePicked: deletePicked,
  }
  const detailHeader = (
    <AssetDetailHeader
      asset={detail}
      compact={!wide}
      bookmarkable={detail !== null && usedInProject(detail, state.project)}
      onClose={closeDetail}
      onFavorite={(asset) => organize.favorite([asset])}
    />
  )
  const showFolder = (folder: string | null, source: string) =>
    update({
      folder,
      source,
      query: '',
      scope: 'all',
      filterProject: null,
      kind: null,
      show: null,
      collection: null,
    })
  const sourceRoot = (source: string) =>
    list?.folders?.find((entry) => entry.source === source && !entry.path.includes('/'))?.path ?? null
  const detailBody = detail ? (
    <AssetDetailBody
      asset={detail}
      segment={state.asset === detail.id ? state.segment : null}
      onShowFolder={showFolder}
      onShowSource={
        PICKING
          ? null
          : (source) => {
              setSourceShown({ id: source, open: true })
              if (!wide) select(null)
              showFolder(sourceRoot(source), source)
            }
      }
      organize={{
        collections: list?.collections ?? [],
        onCollections: PICKING ? null : (asset) => organize.openCollections([asset]),
        onAssociate: embedded && !PICKING ? (asset) => associate([asset.id]) : null,
        onOpenCollection: (collection) => update({ collection, show: null, scope: 'all', asset: null }),
      }}
      onChanged={setDetail}
      onDeleted={PICKING ? null : () => select(null)}
    />
  ) : (
    <DetailState id={state.asset} missing={missing} failure={failure} onRetry={retry} onBack={() => select(null)} />
  )

  const hostActions: PageActionInput[] | null =
    loading || (centerEmpty && empty === 'library' && !jobRunning && !unseenTone)
      ? null
      : [
          {
            id: 'add',
            label: add.add,
            icon: 'plus',
            primary: true,
            dot: unseenTone,
            note: unseenTone ? tx.unseenResults : null,
          },
        ]
  usePageActions(HOST_BAR ? hostActions : null, (id) => {
    if (id === 'add') setImporting(true)
  })

  const importStatus = unseenTone ? (
    <>
      <span className="sr-only">{tx.unseenResultsParen}</span>
      <span
        aria-hidden="true"
        className={cn('absolute -end-1 -top-1 size-2.5 rounded-full ring-2 ring-background', UNSEEN_DOT[unseenTone])}
      />
    </>
  ) : null
  const actions = (
    <Button size="sm" onClick={() => setImporting(true)} data-open-add>
      {jobRunning ? <Spinner /> : <Plus />}
      {add.add}
      {importStatus}
    </Button>
  )

  const search = <SearchBox value={state.query} onChange={(query) => update({ query })} />
  const pickToggle = (
    <Button
      variant="outline"
      size={barWidth >= PICK_LABEL_WIDTH ? 'sm' : 'icon-sm'}
      aria-label={multi.active ? shell.exitSelect : shell.multiSelect}
      title={multi.active ? shell.exitSelect : shell.multiSelect}
      aria-pressed={multi.active}
      onClick={multi.active ? multi.exit : multi.enter}
      data-multi-select
    >
      {multi.active ? <X /> : <SquareCheck />}
      {barWidth >= PICK_LABEL_WIDTH ? (multi.active ? shell.exitSelect : shell.multiSelect) : null}
    </Button>
  )
  const viewControls = (
    <div className="ms-auto flex shrink-0 items-center gap-1.5">
      {mobile || barWidth >= DISPLAY_INLINE_WIDTH ? (
        <DisplaySwitch display={prefs.display} onChange={(display) => changeView({ display })} />
      ) : null}
      <SortMenu
        prefs={prefs}
        labelled={barWidth >= (mobile ? SORT_LABEL_WIDTH_MOBILE : SORT_LABEL_WIDTH)}
        withDisplay={!mobile && barWidth < DISPLAY_INLINE_WIDTH}
        onChange={changeView}
      />
      {PICKING ? null : pickToggle}
    </div>
  )
  const navButton = (
    <Button
      variant="outline"
      size="sm"
      className="min-w-0 flex-1 basis-0 justify-start max-sm:max-w-none sm:max-w-44"
      aria-label={`${shell.filters}: ${place}`}
      onClick={() => setNavOpen(true)}
      data-open-nav
    >
      <ListFilter />
      <span className="truncate">{place}</span>
    </Button>
  )
  const filterBar = (
    <div
      ref={filterBarRef}
      className={cn(
        'flex shrink-0 items-center gap-x-1.5 gap-y-2 border-b px-4',
        stacked ? 'h-20 flex-wrap content-center' : 'h-12',
      )}
      data-filter-bar
    >
      <div className={cn('flex min-w-0 items-center gap-1.5', stacked ? 'basis-full' : 'max-w-72 flex-1 basis-0')}>
        <div className="min-w-0 flex-1">{search}</div>
        {stacked ? viewControls : null}
      </div>
      {layout.nav ? null : (
        <>
          {navButton}
          <ProjectScope list={list} state={state} onChange={update} />
        </>
      )}
      <KindFilter kind={state.kind} counts={list?.facets.kinds} onChange={(kind) => update({ kind })} />
      {stacked ? null : viewControls}
    </div>
  )

  const selectedLocation = detail?.locations?.find(
    (location) => location.source === loaded.source && loaded.folder && location.path.startsWith(`${loaded.folder}/`),
  )
  const detailSide = (
    <>
      {detailHeader}
      <ScrollArea key={detailKey} className="min-h-0 flex-1" fill={!detail} overscrollContain>
        {detailBody}
      </ScrollArea>
      {detail && project && projectAssets ? (
        <ProjectBar
          key={detail.id}
          asset={
            selectedLocation ? { ...detail, folderPath: selectedLocation.path, locations: [selectedLocation] } : detail
          }
          project={project}
          assets={projectAssets}
          onHandOff={IN_CONVERSATION ? handOff : null}
        />
      ) : null}
    </>
  )
  const remoteSide = remoteOpen ? (
    <RemoteAssetSide
      key={remoteOpen.ref}
      asset={remoteOpen}
      who={assetWho(remoteOpen, remoteShown)}
      online={remoteOnline}
      compact={!wide}
      canHandOff={IN_CONVERSATION}
      onClose={() => setRemotePicked(null)}
    />
  ) : null
  const pickedItems = [...multi.picked.values()]
  const { collection } = state
  const selectionActions = {
    allFavorite: allFavorite(pickedItems),
    busy: organize.busy,
    onFavorite: () => organize.favorite(pickedItems),
    onAddTo: () => organize.openCollections(pickedItems),
    onTakeOut:
      collection && pickedItems.some((asset) => asset.collections.includes(collection))
        ? () => organize.takeOut(pickedItems, collection)
        : null,
    onDelete: deletePicked,
  }
  const allListed = allPicked(multi.picked, listed)
  const selectionPanel = (
    <SelectionPanel
      items={pickedItems}
      nameOf={(asset) => asset.name}
      renderName={(asset) => <KeptTail parts={splitTail(asset.name)} title={asset.name} />}
      thumb={(asset) => <AssetVisual asset={asset} small />}
      onRemove={multi.toggle}
      all={allListed}
      onSelectAll={selectAll}
      onClear={multi.clear}
      onExit={multi.exit}
      actions={selectionActions}
    />
  )
  const selectionBar = (
    <SelectionBar
      count={multi.picked.size}
      all={allListed}
      onSelectAll={selectAll}
      onExit={multi.exit}
      actions={selectionActions}
    />
  )

  return (
    <div className="relative flex h-svh min-h-0 flex-col bg-background">
      <input
        ref={fileInput}
        type="file"
        multiple
        className="hidden"
        data-upload-input
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])]
          event.currentTarget.value = ''
          fromInput(files)
        }}
      />
      <input
        ref={folderInput}
        type="file"
        multiple
        className="hidden"
        data-upload-folder-input
        {...{ webkitdirectory: '' }}
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])]
          event.currentTarget.value = ''
          fromInput(files)
        }}
      />
      {HOST_BAR ? (
        <h1 className="sr-only">{tx.assets}</h1>
      ) : (
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4 max-sm:h-12" data-view-bar>
          <Images className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <h1 className="min-w-0 flex-1 truncate font-medium text-sm leading-5">{tx.assets}</h1>
          {hostActions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
        </header>
      )}
      <LibraryFrame
        frameRef={frameRef}
        layout={layout}
        nav={
          <AssetNav
            list={list}
            offline={offlineSources}
            state={state}
            unused={unknown && list ? { count: 0, unanswered: list.unanswered } : unused}
            onChange={(patch) => {
              update(patch)
              setNavOpen(false)
            }}
            onNewCollection={PICKING ? null : organize.newCollection}
          />
        }
        navOpen={navOpen}
        onNavOpenChange={setNavOpen}
        toolbar={
          <>
            {filterBar}
            {locationBar}
          </>
        }
        bar={multi.active && !wide ? selectionBar : null}
        side={multi.active ? (wide ? selectionPanel : null) : remoteOpen ? remoteSide : state.asset ? detailSide : null}
        sideLabel={multi.active ? shell.selected(multi.picked.size) : tx.assetDetails}
        onSideClose={() => (remoteOpen ? setRemotePicked(null) : select(null))}
      >
        {grid}
      </LibraryFrame>
      {dragging ? (
        <div className="pointer-events-none fixed inset-2 z-50 flex items-center justify-center rounded-2xl border-2 border-foreground/24 border-dashed bg-background/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3 text-center">
            <span className="flex size-10 items-center justify-center rounded-lg border bg-card shadow-xs/5">
              <Upload className="size-5" />
            </span>
            <p className="font-semibold text-base">{tx.uploadToLibrary}</p>
          </div>
        </div>
      ) : null}
      {importing ? (
        <ImportDialog
          key={device ? 'device' : linkIds ? 'link' : 'add'}
          open
          onSource={
            archiveSource && list?.sources?.some((s) => s.id === archiveSource)
              ? () =>
                  update({
                    source: archiveSource,
                    folder: sourceRoot(archiveSource),
                    asset: null,
                    scope: 'all',
                    filterProject: null,
                    show: null,
                    collection: null,
                    kind: null,
                    query: '',
                  })
              : undefined
          }
          options={{
            device,
            ids: linkIds,
            follow,
            projectId: state.project,
            machines: remoteShown,
            onPick: pickWith,
            onRemote: (id) => {
              setMachine(id)
              update({ asset: null, source: null, folder: null })
              closeAdd()
            },
            onClose: closeAdd,
          }}
          onOpenChange={(open) => {
            if (!open) closeAdd()
          }}
        />
      ) : null}
      <AssetMenu menu={assetMenu} deps={menuDeps} />
      {PICKING ? null : (
        <CollectionMenu
          menu={collectionMenu}
          nameOf={(id) => list?.collections.find((each) => each.id === id)?.name ?? null}
          onRename={organize.rename}
          onDelete={organize.drop}
        />
      )}
      {organize.dialogs}
      <DeleteAssetsDialog
        ids={deletingPicked}
        open={deletePickedOpen}
        onOpenChange={setDeletePickedOpen}
        onDeleted={(ids) => {
          multi.drop(ids)
          if (state.asset && ids.includes(state.asset)) select(null)
          refresh()
        }}
      />
      {deleting ? (
        <DeleteAssetDialog
          asset={deleting}
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          onDeleted={() => {
            if (state.asset === deleting.id) select(null)
            refresh()
          }}
        />
      ) : null}
      <StandaloneUploads />
    </div>
  )
}
