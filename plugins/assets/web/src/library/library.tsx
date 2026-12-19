import type { AssetKind } from '@dfs/contracts'
import { copyOf, errorParts } from '@dfs/contracts'
import { AreaLoading } from '@dfs/ui/components/area-loading'
import { ErrorDetail, ErrorText } from '@dfs/ui/components/error-text'
import { LibraryFrame, useLibraryLayout } from '@dfs/ui/components/library-frame'
import { SelectionBar, SelectionPanel } from '@dfs/ui/components/selection-panel'
import { Alert, AlertDescription } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { libraryShellCopy } from '@dfs/ui/copy/components/library'
import { copyText } from '@dfs/ui/lib/clipboard'
import { isEditableField } from '@dfs/ui/lib/context-menu'
import { useCopy } from '@dfs/ui/lib/language'
import { useRevealed } from '@dfs/ui/lib/loading-delay'
import { allPicked, type PickKeys, useMultiSelect } from '@dfs/ui/lib/multi-select'
import type { PickedFile } from '@dfs/ui/lib/pick-files'
import { droppedEntries, pickedFromEntries, pickedFromInput } from '@dfs/ui/lib/pick-files'
import { overlayOpen, useEscapeClear } from '@dfs/ui/lib/select-all'
import { canPickHandles, droppedHandles, pickedFromHandles, pickWithHandles } from '@dfs/ui/lib/upload-handles'
import { useContextMenu } from '@dfs/ui/lib/use-context-menu'
import { useWidth } from '@dfs/ui/lib/use-width'
import { cn } from '@dfs/ui/lib/utils'
import {
  FolderInput,
  FolderUp,
  HardDriveUpload,
  Images,
  ListFilter,
  RotateCw,
  SearchX,
  SquareCheck,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  fetchAsset,
  fetchAssets,
  fetchExisting,
  fetchUnusedCount,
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
  useHostVisible,
  usePageActions,
} from '@/lib/host'
import { refDragProps, useCanDragRefs } from '@/lib/ref-drag'
import { uploadClient } from '@/lib/upload-client'
import { isMobileLayout, watchMobileLayout } from '@/lib/view-layout'
import { sortedBy, toggledGroup, useViewPrefs, type ViewPrefs } from '@/lib/view-prefs'
import {
  asksUnused,
  asLibrary,
  listQuery,
  missingAssetLines,
  opensAsPage,
  picksFromLibrary,
  readViewState,
  segmentOf,
  shownParams,
  type ViewState,
  writeViewState,
} from '@/lib/view-state'
import type { AssetDetail, AssetItem, AssetList, RemoteAssetItem, UnusedCount } from '../../../shared/api'
import type { AssetOrder, AssetSort } from '../../../shared/asset-sort'
import { cardCopy } from '../../../shared/copy/hand-off'
import { assetNavCopy } from '../copy/library/asset-nav'
import { libraryCopy } from '../copy/library/library'
import { ASSET_MENU_ATTR, AssetVisual } from './asset-card'
import { AssetDetailBody, AssetDetailHeader, DeleteAssetDialog } from './asset-detail'
import { assetSections, shownAssets } from './asset-groups'
import { AssetMenu, CollectionMenu } from './asset-menu'
import { AssetNav, COLLECTION_MENU_ATTR, placeName } from './asset-nav'
import { AssetCards, type AssetViewProps } from './asset-sections'
import { AssetTable } from './asset-table'
import { DeleteAssetsDialog } from './delete-assets-dialog'
import { KindFilter, ProjectScope, SearchBox } from './filters'
import { assetHandoff, assetPreview, assetSource, usedInProject } from './hand-off'
import { ImportDialog } from './import-dialog'
import { hasUnseenImportResult, importSummary, isImportRunning } from './import-result'
import { listCountText, listEmpty } from './list-count'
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
import { NO_REMOTE, remoteOpenGone, reopenRemote, shownMachines, shownRemote } from './remote-open'
import { StandaloneUploads, UploadsLine, useHasUploads } from './uploads-line'
import { unansweredText } from './use-groups'
import type { Reveal } from './use-list-focus'
import { allFavorite, useOrganize } from './use-organize'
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
  }, [state])
  useEffect(
    () =>
      onViewParams((params) => {
        if (params.scope === 'all' || params.scope === 'project') {
          update({
            scope: params.scope,
            filterProject: null,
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

export function useAssetList(state: ViewState, order: AssetOrder) {
  const query = listQuery(state, order)
  const [list, setList] = useState<AssetList | null>(null)
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const visible = useHostVisible()
  useEffect(() => {
    void revision
    if (!visible) return
    const controller = new AbortController()
    fetchAssets(query, controller.signal)
      .then((next) => {
        setList(next)
        setLoadedQuery(query)
        setError(null)
      })
      .catch((caught: Error) => {
        if (!controller.signal.aborted) setError(caught.message)
      })
    return () => controller.abort()
  }, [query, revision, visible])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useServerEvent('library', () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setRevision((value) => value + 1), 250)
  })
  useServerEvent('derived', (event) => {
    setList((current) =>
      current
        ? {
            ...current,
            assets: current.assets.map((asset) =>
              asset.id === event.id ? { ...asset, derived: event.derived } : asset,
            ),
          }
        : current,
    )
  })
  const patch = useCallback((items: readonly AssetItem[]) => {
    const changed = new Map(items.map((item) => [item.id, item]))
    setList((current) =>
      current
        ? {
            ...current,
            assets: current.assets.map((item) => {
              const next = changed.get(item.id)
              return next ? { ...item, ...next } : item
            }),
          }
        : current,
    )
  }, [])
  return { list, fresh: loadedQuery === query, error, refresh: () => setRevision((value) => value + 1), patch }
}

const UNUSED_REFRESH_MS = 1000

function useUnusedCount(state: ViewState) {
  const query = listQuery({ ...state, show: null, collection: null })
  const [found, setFound] = useState<{ query: string; count: UnusedCount } | null>(null)
  const [revision, setRevision] = useState(0)
  const visible = useHostVisible()
  useEffect(() => {
    void revision
    if (!visible) return
    const controller = new AbortController()
    fetchUnusedCount(query, controller.signal)
      .then((count) => setFound({ query, count }))
      .catch(() => {
        if (!controller.signal.aborted) setFound(null)
      })
    return () => controller.abort()
  }, [query, revision, visible])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useServerEvent('library', () => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setRevision((value) => value + 1), UNUSED_REFRESH_MS)
  })
  return found?.query === query ? found.count : null
}

function useAssetDetail(id: string | null) {
  const [detail, setDetail] = useState<AssetDetail | null>(null)
  const [missing, setMissing] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const visible = useHostVisible()
  useEffect(() => {
    void revision
    if (!id) {
      setDetail(null)
      return
    }
    if (!visible) return
    const controller = new AbortController()
    setMissing(false)
    setFailure(null)
    fetchAsset(id, controller.signal)
      .then((asset) => {
        setDetail(asset)
        setMissing(asset === null)
      })
      .catch((caught: Error) => {
        if (controller.signal.aborted) return
        setDetail(null)
        setFailure(caught.message)
      })
    return () => controller.abort()
  }, [id, revision, visible])
  useServerEvent('library', () => setRevision((value) => value + 1))
  useServerEvent('derived', (event) => {
    if (event.id === id) setDetail((current) => (current ? { ...current, derived: event.derived } : current))
  })
  return {
    detail: detail?.id === id ? detail : null,
    missing,
    failure,
    retry: () => setRevision((value) => value + 1),
    setDetail,
  }
}

const UNSEEN_DOT = {
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-destructive',
  info: 'bg-info',
} as const

export function AreaCenter({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-72 flex-1" data-area-center>
      <div className="absolute inset-x-0 top-[40%] flex -translate-y-1/2 justify-center">{children}</div>
    </div>
  )
}

export const AREA_EMPTY = 'gap-6 px-4 py-0 md:py-0'
export const AREA_EMPTY_TITLE = 'font-semibold text-lg leading-7'

export function AreaFailure({ title, error, onRetry }: { title: string; error: string; onRetry: () => void }) {
  const tx = useCopy(libraryCopy)

  const { message, detail } = errorParts(error)
  return (
    <AreaCenter>
      <Empty className={AREA_EMPTY} data-area-failure>
        <EmptyHeader className="max-w-lg">
          <EmptyMedia variant="icon" className="text-muted-foreground">
            <TriangleAlert />
          </EmptyMedia>
          <EmptyTitle className={AREA_EMPTY_TITLE}>{title}</EmptyTitle>
          <EmptyDescription>{message}</EmptyDescription>
          {detail ? <ErrorDetail detail={detail} className="w-full" /> : null}
        </EmptyHeader>
        <EmptyContent>
          <Button size="lg" onClick={onRetry}>
            <RotateCw />
            {tx.retry}
          </Button>
        </EmptyContent>
      </Empty>
    </AreaCenter>
  )
}

function EmptyLibrary({
  projectOnly,
  onShowAll,
  onUpload,
  onUploadFolder,
  onImport,
}: {
  projectOnly: boolean
  onShowAll: () => void
  onUpload: () => void
  onUploadFolder: () => void
  onImport: () => void
}) {
  const tx = useCopy(libraryCopy)

  return (
    <AreaCenter>
      <Empty className={AREA_EMPTY} data-empty={projectOnly ? 'project' : 'library'}>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HardDriveUpload />
          </EmptyMedia>
          <EmptyTitle className={AREA_EMPTY_TITLE}>{projectOnly ? tx.noneInProject : tx.noneInLibrary}</EmptyTitle>
        </EmptyHeader>
        <EmptyContent className="flex-row flex-wrap justify-center gap-2">
          {projectOnly ? (
            <Button size="lg" variant="outline" onClick={onShowAll}>
              {tx.viewAll}
            </Button>
          ) : (
            <Button size="lg" variant="outline" onClick={onImport}>
              <FolderInput />
              {tx.importFolder}
            </Button>
          )}
          <Button size="lg" variant="outline" onClick={onUploadFolder}>
            <FolderUp />
            {tx.uploadFolder}
          </Button>
          <Button size="lg" onClick={onUpload}>
            <Upload />
            {tx.upload}
          </Button>
        </EmptyContent>
      </Empty>
    </AreaCenter>
  )
}

function DetailState({
  id,
  missing,
  failure,
  onRetry,
  onBack,
}: {
  id: string | null
  missing: boolean
  failure: string | null
  onRetry: () => void
  onBack: () => void
}) {
  const tx = useCopy(libraryCopy)

  if (failure) {
    return (
      <div className="flex min-h-full flex-col">
        <AreaFailure title={tx.loadFailed} error={failure} onRetry={onRetry} />
      </div>
    )
  }
  return (
    <div className="flex min-h-full flex-col">
      <AreaCenter>
        {missing ? (
          <Empty className={AREA_EMPTY} data-asset-missing>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SearchX />
              </EmptyMedia>
              <EmptyTitle className={AREA_EMPTY_TITLE}>{tx.noSuchAsset}</EmptyTitle>
              <EmptyDescription>
                {missingAssetLines(id).map((line) => (
                  <span key={line} className="block">
                    {line}
                  </span>
                ))}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="lg" variant="outline" onClick={onBack}>
                {tx.backToList}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <AreaLoading title={tx.loadingAsset} className={AREA_EMPTY} />
        )}
      </AreaCenter>
    </div>
  )
}

function hasFiles(event: DragEvent) {
  return [...(event.dataTransfer?.types ?? [])].includes('Files')
}

function useFileDrop(onFiles: (files: PickedFile[]) => void) {
  const [depth, setDepth] = useState(0)
  const handler = useRef(onFiles)
  handler.current = onFiles
  useEffect(() => {
    const enter = (event: DragEvent) => {
      if (hasFiles(event)) setDepth((count) => count + 1)
    }
    const leave = (event: DragEvent) => {
      if (hasFiles(event)) setDepth((count) => Math.max(0, count - 1))
    }
    const over = (event: DragEvent) => {
      if (!hasFiles(event) || !event.dataTransfer) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
    }
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      setDepth(0)
      const handles = droppedHandles(event.dataTransfer)
      const entries = droppedEntries(event.dataTransfer)
      if (handles) {
        void handles
          .then(pickedFromHandles)
          .catch(() => (entries ? pickedFromEntries(entries) : []))
          .then((picked) => handler.current(picked))
      } else if (entries) void pickedFromEntries(entries).then((picked) => handler.current(picked))
      else handler.current(pickedFromInput([...(event.dataTransfer?.files ?? [])]))
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])
  return depth > 0
}

function Refreshing() {
  return useRevealed() ? <Spinner className="size-3" data-list-refreshing /> : null
}

function useMobileLayout() {
  return useSyncExternalStore(
    (onChange) => watchMobileLayout(document.documentElement, onChange),
    () => isMobileLayout(document.documentElement, (query) => window.matchMedia(query).matches),
  )
}

const DISPLAY_INLINE_WIDTH = 480
const SORT_LABEL_WIDTH = 640
const SORT_LABEL_WIDTH_MOBILE = 400
const PICK_LABEL_WIDTH = 700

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
  const unused = useUnusedCount(state)
  const multi = useMultiSelect<AssetItem>()
  const [reveal, setReveal] = useState<Reveal | null>(null)
  const [deletingPicked, setDeletingPicked] = useState<readonly string[]>([])
  const [deletePickedOpen, setDeletePickedOpen] = useState(false)
  const collectionMenu = useContextMenu(COLLECTION_MENU_ATTR)
  const [prefs, setPrefs] = useViewPrefs()
  const { list, fresh, error, refresh, patch } = useAssetList(state, prefs)
  const remoteListed = useRemoteAssets(PICKING ? '' : state.query, state.kind)
  const [machine, setMachine] = useState(ALL_MACHINES)
  const peerOnly = !PICKING && machine !== ALL_MACHINES && machine !== THIS_MACHINE
  const remoteShown = PICKING ? NO_REMOTE.machines : shownMachines(remoteListed)
  const mobile = useMobileLayout()
  const filterBarRef = useRef<HTMLDivElement>(null)
  const barWidth = useWidth(filterBarRef)
  const gridRef = useRef<HTMLDivElement>(null)
  const revealing = useRef(false)
  const { detail, missing, failure, retry, setDetail } = useAssetDetail(state.asset)
  const hasUploads = useHasUploads()
  const moving = useStorageMoving()
  const job = useImportJob()
  const [importing, setImporting] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const assetMenu = useContextMenu(ASSET_MENU_ATTR)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<AssetDetail | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)

  const select = useCallback((id: string | null) => update({ asset: id }), [update])
  const [remotePicked, setRemotePicked] = useState<RemoteAssetItem | null>(null)
  const remoteOpen = shownRemote(remotePicked, remoteListed)
  const remoteOnline = remoteOpen
    ? (remoteShown.find((entry) => entry.machine === remoteOpen.machine)?.online ?? false)
    : false
  useEffect(() => {
    if (state.asset) setRemotePicked(null)
  }, [state.asset])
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
    pickWithHandles(directory)
      .then(addFiles)
      .catch((caught: Error) =>
        toastManager.add({ type: 'error', title: tx.uploadFailed, description: caught.message }),
      )
  }
  const pickFiles = () => pickWith(false)
  const pickFolder = () => pickWith(true)

  const addFiles = (files: PickedFile[]) => {
    if (!files.length) return
    uploadClient
      .submit(files, { kind: 'library', projectId: state.project })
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
  const unread = list === null ? error : null
  const loading = list === null && !error

  const marked = (items: readonly AssetItem[]) => {
    patch(items)
    multi.refresh(items)
    const shown = items.find((item) => item.id === detail?.id)
    if (shown && detail) setDetail({ ...detail, favorite: shown.favorite, collections: shown.collections })
  }
  const organize = useOrganize({
    list,
    onMarked: marked,
    onCollectionGone: (id) => {
      if (state.collection === id) update({ collection: null })
    },
  })
  const collectionGone =
    fresh && list !== null && state.collection !== null && !list.collections.some(({ id }) => id === state.collection)
  useEffect(() => {
    if (collectionGone) update({ collection: null })
  }, [collectionGone, update])
  const sections = list ? assetSections(list.assets, prefs.group) : []
  const listed = shownAssets(sections, prefs.collapsed)
  const { refresh: refreshPicked, drop: dropPicked } = multi
  useEffect(() => {
    if (list) refreshPicked(list.assets)
  }, [list, refreshPicked])
  const pickedIds = useRef<readonly string[]>([])
  pickedIds.current = [...multi.picked.keys()]
  useServerEvent('library', () => {
    const ids = pickedIds.current
    if (!ids.length) return
    fetchExisting(ids)
      .then((left) => {
        const kept = new Set(left)
        dropPicked(ids.filter((id) => !kept.has(id)))
      })
      .catch(() => {})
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
  const grid = peerOnly ? (
    <ScrollArea className="min-h-0 min-w-0 flex-1" data-asset-grid>
      <div ref={gridRef} className="flex min-h-full flex-col">
        <MachineFilter machines={remoteShown} value={machine} onChange={setMachine} />
        {remoteListed.confirmed ? (
          remoteGroups
        ) : (
          <AreaCenter>
            <AreaLoading title={tx.loading} className={AREA_EMPTY} />
          </AreaCenter>
        )}
      </div>
    </ScrollArea>
  ) : (
    <ScrollArea
      className="min-h-0 min-w-0 flex-1"
      fill={(areaEmpty || unread !== null || loading || unknown !== null) && !remoteShown.length}
      data-asset-grid
    >
      <div ref={gridRef} className="flex min-h-full flex-col">
        <MachineFilter machines={remoteShown} value={machine} onChange={setMachine} />
        {moving || (error && !unread) || hasUploads ? (
          <div className="flex flex-col gap-3 px-4 pt-4">
            {moving ? (
              <Alert variant="warning" data-storage-moving>
                <TriangleAlert />
                <AlertDescription className="text-warning-foreground">{tx.movingPaused}</AlertDescription>
              </Alert>
            ) : null}
            {error && !unread ? (
              <Alert variant="error">
                <TriangleAlert />
                <AlertDescription className="text-destructive-foreground">
                  <ErrorText text={error} />
                </AlertDescription>
              </Alert>
            ) : null}
            <UploadsLine />
          </div>
        ) : null}
        {loading ? (
          <AreaCenter>
            <AreaLoading title={tx.loading} className={AREA_EMPTY} />
          </AreaCenter>
        ) : null}
        {unread ? <AreaFailure title={tx.listFailed} error={unread} onRetry={refresh} /> : null}
        {areaEmpty ? (
          <EmptyLibrary
            projectOnly={empty === 'project'}
            onShowAll={() => update({ scope: 'all' })}
            onUpload={pickFiles}
            onUploadFolder={pickFolder}
            onImport={() => setImporting(true)}
          />
        ) : null}
        {unknown ? <AreaFailure title={tx.unusedUnknown} error={unknown} onRetry={refresh} /> : null}
        {list && !areaEmpty && !unknown ? (
          <>
            <p
              className="flex items-center gap-1.5 px-4 pt-3 text-muted-foreground text-xs tabular-nums"
              data-asset-count
            >
              {listCountText(list, loaded)}
              {fresh || error ? null : <Refreshing />}
              {PICKING && projectAssets?.unanswered.length ? (
                <span data-uses-unanswered>· {unansweredText(projectAssets.unanswered)}</span>
              ) : null}
            </p>
            {empty === 'filtered' ? (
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
        {machine === THIS_MACHINE ? null : remoteGroups}
      </div>
    </ScrollArea>
  )

  const handOff = (asset: AssetDetail) => {
    if (!state.project) return
    composeInHost({
      ...assetHandoff(asset, state.project),
      source: assetSource(asset.id),
      preview: assetPreview(asset),
    }).catch((caught: Error) =>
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
      onClose={() => select(null)}
      onFavorite={(asset) => organize.favorite([asset])}
    />
  )
  const detailBody = detail ? (
    <AssetDetailBody
      asset={detail}
      segment={state.asset === detail.id ? state.segment : null}
      onShowFolder={(folder) => update({ query: `${folder}/`, scope: 'all', kind: null, show: null, collection: null })}
      organize={{
        collections: list?.collections ?? [],
        onCollections: PICKING ? null : (asset) => organize.openCollections([asset]),
        onOpenCollection: (collection) => update({ collection, show: null, scope: 'all', asset: null }),
      }}
      onChanged={setDetail}
      onDeleted={PICKING ? null : () => select(null)}
    />
  ) : (
    <DetailState id={state.asset} missing={missing} failure={failure} onRetry={retry} onBack={() => select(null)} />
  )

  const hostActions: PageActionInput[] | null =
    (list === null && !unread) || empty === 'library'
      ? null
      : [
          {
            id: 'import',
            label: tx.importFolder,
            icon: 'folder-input',
            busy: jobRunning,
            dot: unseenTone,
            note: unseenTone ? tx.unseenResults : null,
          },
          { id: 'upload-folder', label: tx.uploadFolder, icon: 'folder-up' },
          { id: 'upload', label: tx.upload, icon: 'upload', primary: true },
        ]
  usePageActions(HOST_BAR ? hostActions : null, (id) => {
    if (id === 'import') setImporting(true)
    if (id === 'upload-folder') pickFolder()
    if (id === 'upload') pickFiles()
  })

  const actions = (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setImporting(true)}
        data-open-import
        data-import-unseen={unseenTone ?? undefined}
      >
        {jobRunning ? <Spinner /> : <FolderInput />}
        {tx.importFolder}
        {unseenTone ? (
          <>
            <span className="sr-only">{tx.unseenResultsParen}</span>
            <span
              aria-hidden="true"
              className={cn(
                'absolute -end-1 -top-1 size-2.5 rounded-full ring-2 ring-background',
                UNSEEN_DOT[unseenTone],
              )}
            />
          </>
        ) : null}
      </Button>
      <Button variant="outline" size="sm" onClick={pickFolder} data-open-upload-folder>
        <FolderUp />
        {tx.uploadFolder}
      </Button>
      <Button size="sm" onClick={pickFiles} data-open-upload>
        <Upload />
        {tx.upload}
      </Button>
    </>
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
  const place = placeName(list, state, navCopy)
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
      className="flex h-12 shrink-0 items-center gap-x-1.5 gap-y-2 border-b px-4 max-sm:h-20 max-sm:flex-wrap max-sm:content-center"
      data-filter-bar
    >
      {mobile ? (
        <div className="flex min-w-0 basis-full items-center gap-1.5">
          <div className="min-w-0 flex-1">{search}</div>
          {viewControls}
        </div>
      ) : (
        <div className="min-w-0 max-w-72 flex-1 basis-0">{search}</div>
      )}
      {layout.nav ? null : (
        <>
          {navButton}
          <ProjectScope list={list} state={state} onChange={update} />
          <KindFilter kind={state.kind} onChange={(kind) => update({ kind })} />
        </>
      )}
      {mobile ? null : viewControls}
    </div>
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
          asset={detail}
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
          addFiles(files.map((file) => ({ file, folderPath: null })))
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
          addFiles(pickedFromInput(files))
        }}
      />
      {HOST_BAR ? (
        <h1 className="sr-only">{tx.assets}</h1>
      ) : (
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4" data-view-bar>
          <Images className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <h1 className="min-w-0 flex-1 truncate font-medium text-sm leading-5">{tx.assets}</h1>
          <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
        </header>
      )}
      <LibraryFrame
        frameRef={frameRef}
        layout={layout}
        nav={
          <AssetNav
            list={list}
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
        toolbar={filterBar}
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
      <ImportDialog open={importing} projectId={state.project} onOpenChange={setImporting} />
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
