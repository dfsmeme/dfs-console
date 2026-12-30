import { ASSET_KINDS, type AssetPickMedia, copyOf } from '@dfs/contracts'
import { AreaLoading } from '@dfs/ui/components/area-loading'
import { Alert, AlertDescription } from '@dfs/ui/components/ui/alert'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy, useLanguage } from '@dfs/ui/lib/language'
import type { PickedFile } from '@dfs/ui/lib/pick-files'
import { useViewSpan, visibleRows } from '@dfs/ui/lib/row-window'
import { useWidth } from '@dfs/ui/lib/use-width'
import { HardDriveUpload, TriangleAlert, Unplug, Upload } from 'lucide-react'
import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { KeptTail } from '@/components/kept-tail'
import { CompactKind, KindDot } from '@/components/kind-badge'
import { fetchAsset, useStorageMoving } from '@/lib/api'
import { formatDuration } from '@/lib/format'
import { listenPickSession, PickSessions, pickable, pickedOf, sendPickCancel, sendPicked } from '@/lib/pick-session'
import { uploadClient } from '@/lib/upload-client'
import { readViewState, type ViewState } from '@/lib/view-state'
import type { AssetItem, UploadSession } from '../../../shared/api'
import { DEFAULT_ORDER } from '../../../shared/asset-sort'
import { addCopy } from '../copy/library/add'
import { assetPickerCopy } from '../copy/library/asset-picker'
import { AREA_EMPTY, AREA_EMPTY_TITLE, AreaCenter, AreaFailure, StaleListAlert } from './area-states'
import { AssetVisual, isUnavailable } from './asset-card'
import { PICK_GAP, PICK_PADDING, pickGrid } from './card-grid'
import { KindFilter, ProjectScope, SearchBox } from './filters'
import { splitTail } from './kept-tail'
import { listEmpty } from './list-count'
import { StandaloneUploads, UploadsLine, useHasUploads } from './uploads-line'
import { useAssetList } from './use-assets'

const sessions = new PickSessions()
listenPickSession(sessions)

const ACCEPT: Record<AssetPickMedia, string> = { video: 'video/*', image: 'image/*', audio: 'audio/*' }

function useSessionOpen() {
  return useSyncExternalStore(sessions.subscribe, () => sessions.open)
}

const PickTile = memo(function PickTile({ asset, onPick }: { asset: AssetItem; onPick: (asset: AssetItem) => void }) {
  useLanguage()
  const unavailable = isUnavailable(asset)
  const timed = asset.media === 'video' || asset.media === 'audio'
  return (
    <li className="min-w-0">
      <button
        type="button"
        className="group flex w-full cursor-pointer flex-col gap-1.5 rounded-lg p-1 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => onPick(asset)}
        title={asset.folderPath ?? asset.name}
        data-pick-asset={asset.id}
      >
        <span className="relative block aspect-video w-full overflow-hidden rounded-md border bg-muted">
          <AssetVisual asset={asset} small className={unavailable ? 'opacity-50' : undefined} />
          {unavailable ? (
            <Badge
              size="sm"
              className="absolute top-1 right-1 border-transparent bg-black/72 text-white"
              title={copyOf(addCopy).missing}
            >
              <Unplug aria-label={copyOf(addCopy).missing} />
            </Badge>
          ) : null}
          {timed && asset.duration ? (
            <Badge
              size="sm"
              className="absolute right-1 bottom-1 border-transparent bg-black/72 text-white tabular-nums sm:text-xs"
            >
              {formatDuration(asset.duration)}
            </Badge>
          ) : null}
        </span>
        <span className="flex w-full min-w-0 flex-col gap-0.5 px-0.5">
          <KeptTail parts={splitTail(asset.name)} title={asset.name} twoLines className="text-sm leading-5" />
          <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
            <KindDot kind={asset.kind} className="size-2" />
            <CompactKind kind={asset.kind} />
          </span>
        </span>
      </button>
    </li>
  )
})

function PickTiles({
  assets,
  busy,
  onPick,
}: {
  assets: readonly AssetItem[]
  busy: boolean
  onPick: (asset: AssetItem) => void
}) {
  const copy = useCopy(assetPickerCopy)
  const box = useRef<HTMLUListElement>(null)
  const grid = pickGrid(useWidth(box))
  const rows = Math.ceil(assets.length / grid.columns)
  const [{ from, to } = { from: 0, to: 0 }] = visibleRows(
    [{ head: PICK_PADDING, rows, rowHeight: grid.rowHeight, tail: 0 }],
    useViewSpan(box),
  )
  return (
    <ul
      ref={box}
      className="m-0 grid shrink-0 list-none content-start"
      style={{
        height: rows * grid.rowHeight + PICK_PADDING * 2,
        paddingTop: PICK_PADDING + from * grid.rowHeight,
        paddingInline: PICK_PADDING,
        columnGap: PICK_GAP,
        gridAutoRows: grid.rowHeight,
        gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`,
      }}
      aria-label={copy.assets}
      aria-busy={busy || undefined}
      data-pick-grid
    >
      {grid.imageHeight > 0
        ? assets
            .slice(from * grid.columns, to * grid.columns)
            .map((asset) => <PickTile key={asset.id} asset={asset} onPick={onPick} />)
        : null}
    </ul>
  )
}

export function AssetPicker({ media }: { media: AssetPickMedia[] }) {
  const copy = useCopy(assetPickerCopy)

  const [state, setState] = useState<ViewState>(() => readViewState(location.search))
  const update = useCallback((patch: Partial<ViewState>) => setState((current) => ({ ...current, ...patch })), [])
  const { list, error, refresh } = useAssetList(state, DEFAULT_ORDER)
  const hasUploads = useHasUploads()
  const moving = useStorageMoving()
  const open = useSessionOpen()
  const fileInput = useRef<HTMLInputElement>(null)
  const [picking, setPicking] = useState(false)

  const pick = useCallback(
    (asset: AssetItem) => {
      if (!pickable(asset, media)) {
        toastManager.add({ type: 'error', title: copyOf(assetPickerCopy).cantUseHere, description: asset.name })
        return
      }
      sendPicked(pickedOf(asset))
    },
    [media],
  )

  const pickById = useCallback(
    (id: string, quiet: boolean) => {
      setPicking(true)
      fetchAsset(id)
        .then((asset) => {
          if (!asset) throw new Error(copyOf(assetPickerCopy).gone)
          if (quiet && !pickable(asset, media)) return
          if (!quiet || sessions.open) pick(asset)
        })
        .catch((caught: Error) =>
          toastManager.add({ type: 'error', title: copyOf(assetPickerCopy).pickFailed, description: caught.message }),
        )
        .finally(() => setPicking(false))
    },
    [media, pick],
  )

  const claimDone = useCallback(
    (item: UploadSession) => {
      if (item.assetId && sessions.claims(item.id)) pickById(item.assetId, true)
    },
    [pickById],
  )

  useEffect(() => uploadClient.center.onDone(claimDone), [claimDone])

  const refreshList = useRef(refresh)
  refreshList.current = refresh
  const wasOpen = useRef(open)
  useEffect(() => {
    if (open && !wasOpen.current) refreshList.current()
    wasOpen.current = open
  }, [open])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (document.querySelector('[data-slot="select-popup"], [role="listbox"]')) return
      sendPickCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const addFiles = (files: PickedFile[]) => {
    if (!files.length) return
    const requestId = `pick-${Date.now()}`
    uploadClient
      .submit(files, { kind: 'pick', projectId: state.project, requestId })
      .then(async ({ batchId, itemIds }) => {
        sessions.track(itemIds.filter((id): id is string => id !== null))
        await uploadClient.center.loadItems(batchId)
        for (const item of uploadClient.center.snapshot().items[batchId] ?? []) {
          if (item.state === 'done') claimDone(item)
        }
      })
      .catch((caught: Error) =>
        toastManager.add({ type: 'error', title: copyOf(assetPickerCopy).uploadFailed, description: caught.message }),
      )
  }

  const kinds = media.includes('audio') || media.length === 0 ? ASSET_KINDS : ASSET_KINDS.filter((k) => k !== 'audio')
  const shown = list ? list.assets.filter((asset) => pickable(asset, media)) : []
  const empty = list ? listEmpty({ assets: shown }, state) : null
  const accept = media.map((value) => ACCEPT[value]).join(',')

  const uploadButton = (
    <Button size="sm" onClick={() => fileInput.current?.click()} data-pick-upload>
      <Upload />
      {copy.upload}
    </Button>
  )

  return (
    <div className="relative flex h-svh min-h-0 flex-col bg-background" data-asset-picker>
      <h1 className="sr-only">{copy.pickAsset}</h1>
      <input
        ref={fileInput}
        type="file"
        accept={accept || undefined}
        className="hidden"
        data-pick-upload-input
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])]
          event.currentTarget.value = ''
          addFiles(files.map((file) => ({ file, folderPath: null })))
        }}
      />
      <div className="flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-2 border-b px-4 py-2.5" data-pick-filter-bar>
        <div className="flex min-w-0 items-center gap-1.5 max-sm:basis-full sm:max-w-72 sm:flex-1 sm:basis-0">
          <div className="min-w-0 flex-1">
            <SearchBox value={state.query} onChange={(query) => update({ query })} />
          </div>
          <span className="sm:hidden">{uploadButton}</span>
        </div>
        {state.project ? <ProjectScope list={list} state={state} onChange={update} /> : null}
        <KindFilter kind={state.kind} kinds={kinds} onChange={(kind) => update({ kind })} />
        <span className="ms-auto max-sm:hidden">{uploadButton}</span>
      </div>
      <ScrollArea className="min-h-0 flex-1" fill={!list || empty === 'library' || empty === 'project'}>
        <div className="flex min-h-full flex-col">
          {moving || (error && list) || hasUploads ? (
            <div className="flex flex-col gap-3 px-4 pt-4">
              {moving ? (
                <Alert variant="warning">
                  <TriangleAlert />
                  <AlertDescription className="text-warning-foreground">{copy.movingPaused}</AlertDescription>
                </Alert>
              ) : null}
              {error && list ? <StaleListAlert error={error} onRetry={refresh} /> : null}
              <UploadsLine />
            </div>
          ) : null}
          {list === null && !error ? (
            <AreaCenter>
              <AreaLoading title={copy.loading} className={AREA_EMPTY} />
            </AreaCenter>
          ) : null}
          {list === null && error ? <AreaFailure title={copy.loadFailed} error={error} onRetry={refresh} /> : null}
          {empty === 'library' || empty === 'project' ? (
            <AreaCenter>
              <Empty className={AREA_EMPTY} data-empty={empty}>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <HardDriveUpload />
                  </EmptyMedia>
                  <EmptyTitle className={AREA_EMPTY_TITLE}>
                    {empty === 'project' ? copy.noneInProject : copy.noneInLibrary}
                  </EmptyTitle>
                </EmptyHeader>
                <EmptyContent className="flex-row flex-wrap justify-center gap-2">
                  {empty === 'project' ? (
                    <Button size="lg" variant="outline" onClick={() => update({ scope: 'all' })}>
                      {copy.viewAll}
                    </Button>
                  ) : null}
                  <Button size="lg" onClick={() => fileInput.current?.click()}>
                    <Upload />
                    {copy.upload}
                  </Button>
                </EmptyContent>
              </Empty>
            </AreaCenter>
          ) : null}
          {empty === 'filtered' ? (
            <p className="px-4 pt-4 pb-4 text-muted-foreground" data-empty="filtered">
              {copy.noMatch}
            </p>
          ) : null}
          {shown.length ? <PickTiles assets={shown} busy={picking} onPick={pick} /> : null}
          {list && list.total > list.assets.length ? (
            <p className="px-4 pb-4 text-muted-foreground text-xs" data-list-limited>
              {copyOf(assetPickerCopy).recentOnly(list.assets.length)}
            </p>
          ) : null}
        </div>
      </ScrollArea>
      <StandaloneUploads />
    </div>
  )
}
