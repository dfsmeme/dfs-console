import type { AssetKind } from '@dfs/contracts'
import { copyOf, errorParts } from '@dfs/contracts'
import { AreaLoading } from '@dfs/ui/components/area-loading'
import { ErrorDetail, ErrorText } from '@dfs/ui/components/error-text'
import { Alert, AlertDescription } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { Sheet, SheetPopup } from '@dfs/ui/components/ui/sheet'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { copyText } from '@dfs/ui/lib/clipboard'
import { useCopy } from '@dfs/ui/lib/language'
import type { PickedFile } from '@dfs/ui/lib/pick-files'
import { droppedEntries, pickedFromEntries, pickedFromInput } from '@dfs/ui/lib/pick-files'
import { canPickHandles, droppedHandles, pickedFromHandles, pickWithHandles } from '@dfs/ui/lib/upload-handles'
import { useContextMenu } from '@dfs/ui/lib/use-context-menu'
import { cn } from '@dfs/ui/lib/utils'
import { FolderInput, FolderUp, HardDriveUpload, Images, RotateCw, SearchX, TriangleAlert, Upload } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { fetchAsset, fetchAssets, useImportJob, useServerEvent, useStorageMoving } from '@/lib/api'
import { composeInHost, embedded, onViewParams, type PageActionInput, usePageActions } from '@/lib/host'
import { useMediaQuery } from '@/lib/media-query'
import { refDragProps, useCanDragRefs } from '@/lib/ref-drag'
import { uploadClient } from '@/lib/upload-client'
import { useWidth } from '@/lib/use-width'
import { isMobileLayout, watchMobileLayout } from '@/lib/view-layout'
import { sortedBy, toggledGroup, useViewPrefs, type ViewPrefs } from '@/lib/view-prefs'
import {
  listQuery,
  missingAssetLines,
  opensAsPage,
  readViewState,
  segmentOf,
  type ViewState,
  writeViewState,
} from '@/lib/view-state'
import type { AssetDetail, AssetItem, AssetList } from '../../../shared/api'
import type { AssetOrder, AssetSort } from '../../../shared/asset-sort'
import { cardCopy } from '../../../shared/copy/hand-off'
import { libraryCopy } from '../copy/library/library'
import { ASSET_MENU_ATTR } from './asset-card'
import { AssetDetailBody, AssetDetailHeader, DeleteAssetDialog } from './asset-detail'
import { assetSections } from './asset-groups'
import { AssetMenu } from './asset-menu'
import { AssetCards, type AssetViewProps } from './asset-sections'
import { AssetTable } from './asset-table'
import { KindFilter, ProjectScope, SearchBox } from './filters'
import { assetHandoff, HANDED_OFF_TITLE } from './hand-off'
import { ImportDialog } from './import-dialog'
import { hasUnseenImportResult, importSummary, isImportRunning } from './import-result'
import { listCountText, listEmpty } from './list-count'
import { StandaloneUploads, UploadsLine, useHasUploads } from './uploads-line'
import { DisplaySwitch, SortMenu } from './view-options'

const WIDE_QUERY = '(min-width: 900px)'
const PAGE = opensAsPage(embedded, window.location.search)
const HOST_PAGE = embedded && PAGE
const IN_CONVERSATION = embedded && !PAGE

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
  useEffect(
    () =>
      onViewParams((params) => {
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
  useEffect(() => {
    void revision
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
  }, [query, revision])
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
  const patch = useCallback((asset: AssetItem) => {
    setList((current) =>
      current
        ? { ...current, assets: current.assets.map((item) => (item.id === asset.id ? { ...item, ...asset } : item)) }
        : current,
    )
  }, [])
  return { list, fresh: loadedQuery === query, error, refresh: () => setRevision((value) => value + 1), patch }
}

function useAssetDetail(id: string | null) {
  const [detail, setDetail] = useState<AssetDetail | null>(null)
  const [missing, setMissing] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    void revision
    if (!id) {
      setDetail(null)
      return
    }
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
  }, [id, revision])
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

function useMobileLayout() {
  return useSyncExternalStore(
    (onChange) => watchMobileLayout(document.documentElement, onChange),
    () => isMobileLayout(document.documentElement, (query) => window.matchMedia(query).matches),
  )
}

const DISPLAY_INLINE_WIDTH = 480
const SORT_LABEL_WIDTH = 640
const SORT_LABEL_WIDTH_MOBILE = 360

function revealIn(container: HTMLElement | null, id: string, kind: AssetKind | undefined) {
  if (!container) return
  const target =
    container.querySelector(`[data-asset="${CSS.escape(id)}"]`) ??
    (kind ? container.querySelector(`[data-asset-section="${kind}"]`) : null)
  if (!target) return
  const viewport = target.closest('[data-slot="scroll-area-viewport"]')
  const box = target.getBoundingClientRect()
  const view = viewport?.getBoundingClientRect()
  if (view && box.top >= view.top && box.bottom <= view.bottom) return
  target.scrollIntoView({ block: 'center' })
}

export function Library() {
  const tx = useCopy(libraryCopy)

  const [state, update, located] = useViewState()
  const detailKey = `${state.asset}:${located}`
  const wide = useMediaQuery(WIDE_QUERY)
  const [prefs, setPrefs] = useViewPrefs()
  const { list, fresh, error, refresh, patch } = useAssetList(state, prefs)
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
  const detailSheet = useRef<HTMLDivElement>(null)
  const assetMenu = useContextMenu(ASSET_MENU_ATTR)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<AssetDetail | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [revealAdd, setRevealAdd] = useState<{ id: string; at: number } | null>(null)

  const select = useCallback((id: string | null) => update({ asset: id }), [update])
  const changeView = useCallback(
    (patch: Partial<ViewPrefs>) => {
      revealing.current = true
      setPrefs(patch)
    },
    [setPrefs],
  )
  const sortBy = (sort: AssetSort) => changeView(sortedBy(prefs, sort))
  const toggleSection = (kind: AssetKind) => setPrefs({ collapsed: toggledGroup(prefs.collapsed, kind) })

  useLayoutEffect(() => {
    void prefs
    if (!revealing.current || !fresh || !list) return
    revealing.current = false
    if (state.asset) revealIn(gridRef.current, state.asset, list.assets.find((item) => item.id === state.asset)?.kind)
  }, [prefs, fresh, list, state.asset])
  const showProject = state.scope === 'all' || !state.project
  const canDrag = useCanDragRefs(IN_CONVERSATION && state.project !== null)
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

  const project = state.project
    ? { id: state.project, name: currentProject?.name ?? null, dir: currentProject?.dir ?? null }
    : null

  const empty = list ? listEmpty(list, state) : null
  const areaEmpty = empty === 'library' || empty === 'project'
  const unread = list === null ? error : null
  const loading = list === null && !error

  const viewProps: AssetViewProps | null = list
    ? {
        sections: assetSections(list.assets, prefs.group),
        collapsed: prefs.collapsed,
        onToggleSection: toggleSection,
        selected: state.asset,
        showProject,
        projectNamesKnown: list.projectNamesKnown,
        renaming,
        onSelect: select,
        dragOf: canDrag
          ? (asset) =>
              refDragProps({ kind: 'asset', id: asset.id, label: copyOf(cardCopy).cardTitle(asset.name) }, () =>
                withDetail(asset, tx.handOffFailed, handOff),
              )
          : null,
        onRenamed: (saved) => {
          setRenaming(null)
          if (!saved) return
          patch(saved)
          if (detail?.id === saved.id) setDetail(saved)
        },
      }
    : null

  const capped = prefs.display === 'list' && Boolean(list) && !areaEmpty && unread === null && !loading
  const grid = (
    <ScrollArea
      className={cn('min-w-0 flex-1', capped && 'max-w-300')}
      fill={areaEmpty || unread !== null || loading}
      data-asset-grid
    >
      <div ref={gridRef} className="flex min-h-full flex-col">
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
        {list && !areaEmpty ? (
          <>
            <p className="px-4 pt-3 text-muted-foreground text-xs tabular-nums" data-asset-count>
              {listCountText(list, state)}
            </p>
            {empty === 'filtered' ? (
              <p className="px-4 pt-2 pb-4 text-muted-foreground" data-empty="filtered">
                {tx.noMatch}
              </p>
            ) : viewProps && prefs.display === 'list' ? (
              <AssetTable {...viewProps} order={prefs} onSort={sortBy} />
            ) : viewProps ? (
              <AssetCards {...viewProps} />
            ) : null}
            {list.total > list.assets.length ? (
              <p className="px-4 pb-4 text-muted-foreground text-xs" data-list-limited>
                {copyOf(libraryCopy).firstOnly(list.assets.length)}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </ScrollArea>
  )

  const handOff = (asset: AssetDetail) => {
    if (!state.project) return
    composeInHost(assetHandoff(asset, state.project))
      .then(() => toastManager.add({ type: 'success', title: HANDED_OFF_TITLE() }))
      .catch((caught: Error) =>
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
    canHandOff: IN_CONVERSATION && state.project !== null,
    canAddToProject: state.project !== null,
    onDetail: (asset: AssetItem) => select(asset.id),
    onHandOff: (asset: AssetItem) => withDetail(asset, tx.handOffFailed, handOff),
    onAddToProject: (asset: AssetItem) => {
      select(asset.id)
      setRevealAdd({ id: asset.id, at: performance.now() })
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
  }
  const detailHeader = (
    <AssetDetailHeader
      asset={detail}
      compact={!wide}
      onClose={() => select(null)}
      onHandOff={IN_CONVERSATION && state.project ? handOff : null}
    />
  )
  const detailBody = detail ? (
    <AssetDetailBody
      asset={detail}
      segment={state.asset === detail.id ? state.segment : null}
      project={project}
      revealAdd={revealAdd?.id === detail.id ? revealAdd.at : 0}
      onShowFolder={(folder) => update({ query: `${folder}/`, scope: 'all', kind: null })}
      onChanged={setDetail}
      onDeleted={() => select(null)}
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
  usePageActions(HOST_PAGE ? hostActions : null, (id) => {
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
    </div>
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
      <ProjectScope list={list} state={state} onChange={update} />
      <KindFilter kind={state.kind} onChange={(kind) => update({ kind })} />
      {mobile ? null : viewControls}
    </div>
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
      {HOST_PAGE ? (
        <h1 className="sr-only">{tx.assets}</h1>
      ) : (
        <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4" data-view-bar>
          <Images className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <h1 className="min-w-0 flex-1 truncate font-medium text-sm leading-5">{tx.assets}</h1>
          <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
        </header>
      )}
      {filterBar}
      <div className="flex min-h-0 flex-1">
        {grid}
        {wide && state.asset ? (
          <aside className="flex w-[min(440px,45%)] shrink-0 flex-col border-s" aria-label={tx.assetDetails}>
            {detailHeader}
            <ScrollArea key={detailKey} className="min-h-0 flex-1" fill={!detail}>
              {detailBody}
            </ScrollArea>
          </aside>
        ) : null}
      </div>
      {wide ? null : (
        <Sheet
          open={Boolean(state.asset)}
          onOpenChange={(open) => {
            if (!open) select(null)
          }}
        >
          <SheetPopup
            ref={detailSheet}
            initialFocus={detailSheet}
            side="right"
            showCloseButton={false}
            className="w-full max-w-none border-s-0 outline-none"
            aria-label={tx.assetDetails}
          >
            {detailHeader}
            <ScrollArea key={detailKey} className="min-h-0 flex-1" fill={!detail} overscrollContain>
              {detailBody}
            </ScrollArea>
          </SheetPopup>
        </Sheet>
      )}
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
