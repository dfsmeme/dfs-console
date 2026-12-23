import { ASSET_KIND_LABELS, ASSET_KINDS, type AssetKind, copyOf } from '@dfs/contracts'
import { BookmarkButton } from '@dfs/ui/components/bookmark-button'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { ErrorText } from '@dfs/ui/components/error-text'
import { IconAction } from '@dfs/ui/components/icon-action'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from '@dfs/ui/components/ui/alert-dialog'
import { Button } from '@dfs/ui/components/ui/button'
import { Card, CardHeader, CardPanel, CardTitle } from '@dfs/ui/components/ui/card'
import { Field, FieldError, FieldLabel } from '@dfs/ui/components/ui/field'
import { Input } from '@dfs/ui/components/ui/input'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { libraryShellCopy } from '@dfs/ui/copy/components/library'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import {
  ArrowLeft,
  ArrowUpRight,
  Clapperboard,
  Download,
  FileQuestion,
  Folder,
  FolderPlus,
  FolderSymlink,
  OctagonX,
  RotateCw,
  ScanEye,
  Star,
  Trash2,
  TriangleAlert,
  Unplug,
  X,
} from 'lucide-react'
import { Fragment, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { KindDot } from '@/components/kind-badge'
import { PathText } from '@/components/path-text'
import { ProgressLine } from '@/components/progress-line'
import { TITLE_BAR, TITLE_BAR_TITLE } from '@/components/title-bar'
import { assetFileUrl, deleteAsset, editAsset, fetchWaveform, retryDerived } from '@/lib/api'
import { formatBytes, formatDate, formatDuration, formatPercent, formatResolution } from '@/lib/format'
import { embedded, openProjectEditor, useHostModal } from '@/lib/host'
import type { PlaySegment } from '@/lib/view-state'
import type { AssetDetail, AssetItem, CollectionName } from '../../../shared/api'
import { projectText } from '../../../shared/project-text'
import { addCopy } from '../copy/library/add'
import { assetDetailCopy } from '../copy/library/asset-detail'
import { assetUsesCopy } from '../copy/library/asset-uses'
import { organizeCopy } from '../copy/library/organize'
import { sourcesCopy } from '../copy/library/sources'
import { folderSegments } from './add-to-project'
import { UseList, UsesLoading, useAssetUses } from './asset-uses'
import { assetSource } from './hand-off'
import { ImageView } from './image-view'
import { MediaPlayer } from './media-player'
import { defaultSource, type OriginalToggleState, originalToggle, type PlaySource } from './play-source'
import { originText, ProjectNameText, unnamedProjectTitle } from './project-name'
import { Detach, LocationStatus } from './source-actions'

function OriginalToggle({
  state,
  blurry,
  onPressed,
}: {
  state: OriginalToggleState
  blurry: boolean
  onPressed: (pressed: boolean) => void
}) {
  const toggle = (
    <Toggle
      variant="outline"
      size="sm"
      className="relative"
      pressed={state.pressed}
      disabled={!state.enabled}
      onPressedChange={onPressed}
      data-original-toggle
    >
      <ScanEye />
      {state.label}
      {blurry && state.enabled && !state.pressed ? (
        <span
          className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-info ring-2 ring-background"
          data-original-dot
        />
      ) : null}
    </Toggle>
  )
  if (!state.disabledReason) return toggle
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex" />}>{toggle}</TooltipTrigger>
      <TooltipPopup>{state.disabledReason}</TooltipPopup>
    </Tooltip>
  )
}

function PreviewNote({ asset }: { asset: AssetDetail }) {
  const copy = useCopy(assetDetailCopy)

  const { preview, previewProgress, previewError } = asset.derived
  if (asset.available === false && preview === 'pending') return null
  if (preview === 'pending' || preview === 'running') {
    return (
      <div className="flex flex-col gap-1.5" data-preview-note="making">
        <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
          <Spinner className="size-3.5" aria-hidden="true" />
          {copy.previewing}
          {previewProgress !== null ? <span className="tabular-nums">{formatPercent(previewProgress)}</span> : null}
        </p>
        {previewProgress !== null ? <ProgressLine value={previewProgress} label={copy.previewProgress} /> : null}
      </div>
    )
  }
  if (preview === 'failed') {
    return (
      <Alert variant="warning" data-preview-note="failed">
        <TriangleAlert />
        <AlertTitle>{copy.previewFailed}</AlertTitle>
        <AlertDescription>{previewError ?? copy.unknownReason}</AlertDescription>
        <AlertAction>
          <Button size="xs" variant="outline" onClick={() => void retryDerived(asset.id)}>
            <RotateCw />
            {copy.retry}
          </Button>
        </AlertAction>
      </Alert>
    )
  }
  return null
}

function usePeaks(asset: AssetDetail) {
  const [peaks, setPeaks] = useState<number[] | null>(null)
  const ready = asset.media === 'audio' && asset.derived.waveform === 'ready'
  useEffect(() => {
    if (!ready) return
    const controller = new AbortController()
    fetchWaveform(asset.id, controller.signal)
      .then((result) => setPeaks(result.peaks))
      .catch(() => {})
    return () => controller.abort()
  }, [ready, asset.id])
  return peaks
}

function Unavailable({ asset, onShowSource }: { asset: AssetDetail; onShowSource: ((source: string) => void) | null }) {
  const add = useCopy(addCopy)
  const words = useCopy(sourcesCopy)
  const location = asset.locations?.find(({ root, state }) => root && state && state !== 'online')
  return (
    <div className="flex flex-col gap-2" data-unavailable>
      {asset.derived.thumbnail === 'ready' ? (
        <img
          src={assetFileUrl(asset.id, 'thumbnail')}
          alt=""
          className="aspect-video w-full rounded-xl border bg-muted object-contain opacity-60"
        />
      ) : null}
      <Alert variant="warning">
        <Unplug />
        <AlertTitle>{add.missing}</AlertTitle>
        {location?.state ? <AlertDescription>{words[location.state]}</AlertDescription> : null}
        {location && onShowSource ? (
          <AlertAction>
            <Button size="xs" variant="outline" onClick={() => onShowSource(location.source)} data-show-source>
              {words.show}
            </Button>
          </AlertAction>
        ) : null}
      </Alert>
    </div>
  )
}

function Player({
  asset,
  segment,
  onShowSource,
}: {
  asset: AssetDetail
  segment: PlaySegment | null
  onShowSource: ((source: string) => void) | null
}) {
  const copy = useCopy(assetDetailCopy)

  const [chosen, setChosen] = useState<PlaySource | null>(null)
  const peaks = usePeaks(asset)
  const fallback = defaultSource(asset)
  const source =
    chosen && (chosen === 'file' ? asset.originalPlayable : asset.derived.preview === 'ready') ? chosen : fallback
  const src = source ? assetFileUrl(asset.id, source) : null
  const toggleState = asset.media === 'other' ? null : originalToggle(asset, source)
  const toggle = ({ blurry }: { blurry: boolean }) =>
    toggleState ? (
      <OriginalToggle
        state={toggleState}
        blurry={blurry}
        onPressed={(pressed) => setChosen(pressed ? 'file' : 'preview')}
      />
    ) : null
  const zoomedToOriginal = useRef(false)
  if (asset.available === false && asset.derived.preview !== 'ready')
    return <Unavailable asset={asset} onShowSource={onShowSource} />
  let body: ReactNode
  if (!src) {
    const other = asset.media === 'other'
    body = (
      <div
        className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border bg-muted px-4 text-center text-muted-foreground"
        data-player="none"
      >
        {other ? <FileQuestion className="size-6" aria-hidden="true" /> : <Spinner className="size-5" />}
        <p className="text-xs">{other ? copy.cantPreview : copy.originalUnsupported}</p>
      </div>
    )
  } else if (asset.media === 'video' || asset.media === 'audio') {
    body = (
      <MediaPlayer
        kind={asset.media}
        src={src}
        title={asset.name}
        source={source ?? ''}
        poster={
          asset.media === 'video' && asset.derived.thumbnail === 'ready'
            ? assetFileUrl(asset.id, 'thumbnail')
            : undefined
        }
        aspect={asset.width && asset.height ? asset.width / asset.height : null}
        knownDuration={asset.duration}
        peaks={peaks}
        segment={segment}
        originalWidth={asset.width}
        actions={toggle}
      />
    )
  } else {
    body = (
      <ImageView
        src={src}
        title={asset.name}
        source={source ?? ''}
        originalHref={assetFileUrl(asset.id, 'file')}
        originalWidth={asset.width}
        onZoom={(zoomed) => {
          if (zoomed && toggleState?.enabled && !toggleState.pressed) {
            zoomedToOriginal.current = true
            setChosen('file')
          } else if (!zoomed && zoomedToOriginal.current) {
            zoomedToOriginal.current = false
            setChosen('preview')
          }
        }}
        actions={toggle}
      />
    )
  }
  return (
    <div className="flex flex-col gap-2">
      {body}
      <PreviewNote asset={asset} />
    </div>
  )
}

function NameField({ asset, onSaved }: { asset: AssetDetail; onSaved: (next: AssetDetail) => void }) {
  const copy = useCopy(assetDetailCopy)

  const [draft, setDraft] = useState(asset.name)
  const [error, setError] = useState<string | null>(null)
  const editing = useRef(false)
  useEffect(() => {
    if (!editing.current) setDraft(asset.name)
  }, [asset.name])
  const commit = async () => {
    editing.current = false
    if (draft.trim() === asset.name) return setDraft(asset.name)
    const result = await editAsset(asset.id, { name: draft }).catch((caught: Error) => ({
      ok: false as const,
      error: caught.message,
    }))
    if (result.ok) {
      setError(null)
      onSaved(result.asset)
    } else setError(result.error)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') event.currentTarget.blur()
    if (event.key === 'Escape') {
      editing.current = false
      setDraft(asset.name)
      setError(null)
    }
  }
  return (
    <Field invalid={error !== null} className="min-w-0 flex-1 basis-52">
      <FieldLabel>{copy.name}</FieldLabel>
      <Input
        value={draft}
        aria-label={copy.name}
        onChange={(event) => {
          editing.current = true
          setDraft(event.currentTarget.value)
        }}
        onBlur={() => void commit()}
        onKeyDown={onKeyDown}
        data-name-field
      />
      {error ? (
        <FieldError match>
          <ErrorText text={error} />
        </FieldError>
      ) : null}
    </Field>
  )
}

function KindField({ asset, onSaved }: { asset: AssetDetail; onSaved: (next: AssetDetail) => void }) {
  const copy = useCopy(assetDetailCopy)

  const [error, setError] = useState<string | null>(null)
  return (
    <Field invalid={error !== null} className="w-fit min-w-36 shrink-0">
      <FieldLabel>{copy.kind}</FieldLabel>
      <Select
        value={asset.kind}
        onValueChange={(value) => {
          if (typeof value !== 'string' || value === asset.kind) return
          editAsset(asset.id, { kind: value as AssetKind })
            .then((result) => (result.ok ? onSaved(result.asset) : setError(result.error)))
            .catch((caught: Error) => setError(caught.message))
        }}
      >
        <SelectTrigger aria-label={copy.kind} className="min-w-0">
          <SelectValue>
            <span className="flex items-center gap-2">
              <KindDot kind={asset.kind} />
              {copyOf(ASSET_KIND_LABELS)[asset.kind]}
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectPopup alignItemWithTrigger={false}>
          {ASSET_KINDS.map((kind) => (
            <SelectItem key={kind} value={kind}>
              <span className="flex items-center gap-2">
                <KindDot kind={kind} />
                {copyOf(ASSET_KIND_LABELS)[kind]}
              </span>
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      {error ? (
        <FieldError match>
          <ErrorText text={error} />
        </FieldError>
      ) : null}
    </Field>
  )
}

export function DeleteAssetDialog({
  asset,
  open,
  onOpenChange,
  onDeleted,
}: {
  asset: AssetDetail
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted: () => void
}) {
  const copy = useCopy(assetDetailCopy)

  const usesCopy = useCopy(assetUsesCopy)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const words = useCopy(sourcesCopy)
  const tracked = asset.locations?.some((l) => l.state && l.state !== 'archived' && l.state !== 'previous')
  const used = asset.usedBy
  const uses = useAssetUses(asset.id, open && !used.length)
  const elsewhere = uses && (uses.uses.length || uses.unanswered.length) ? uses : null
  const blocked = used.length || tracked || elsewhere?.uses.length || (embedded && elsewhere?.unanswered.length)
  useHostModal(open, (reason) => {
    if (reason !== 'escape' || busy) return
    onOpenChange(false)
    setError(null)
  })
  const remove = () => {
    setBusy(true)
    setError(null)
    deleteAsset(asset.id)
      .then((result) => {
        if (!result.ok) return setError(result.error)
        onOpenChange(false)
        toastManager.add({ type: 'success', title: copy.deleted, description: asset.name })
        onDeleted()
      })
      .catch((caught: Error) => setError(caught.message))
      .finally(() => setBusy(false))
  }
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) setError(null)
      }}
    >
      <AlertDialogPopup data-delete-dialog={used.length ? 'used' : 'confirm'}>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7">
            {blocked ? copy.cantDelete : copy.deleteName(asset.name)}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {tracked ? words.tracked(1) : blocked ? copy.removeFirst : words.delete}
          </AlertDialogDescription>
          {used.length ? (
            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-left text-sm">
              {used.map((use) => (
                <li key={`${use.projectId}:${use.path}`} className="break-keep wrap-break-word">
                  <span className="font-medium">
                    <ProjectNameText name={use.projectName} dir={use.projectDir} namesKnown={asset.projectNamesKnown} />
                  </span>
                  <span className="text-muted-foreground">{copy.colon}</span>
                  <PathText path={use.path} className="text-muted-foreground text-xs" />
                </li>
              ))}
            </ul>
          ) : null}
          {!used.length && !uses ? (
            <div className="text-sm">
              <UsesLoading />
            </div>
          ) : null}
          {!used.length && elsewhere ? (
            <div className="flex min-w-0 flex-col gap-1.5 text-left text-sm" data-delete-uses>
              {elsewhere.uses.length ? <span className="text-muted-foreground">{usesCopy.inUse}</span> : null}
              <ScrollArea className="max-h-[min(40vh,20rem)]" overscrollContain>
                <UseList answer={elsewhere} />
              </ScrollArea>
            </div>
          ) : null}
          {error ? (
            <Alert variant="error" className="text-left">
              <OctagonX />
              <AlertDescription className="text-destructive-foreground">
                <ErrorText text={error} />
              </AlertDescription>
            </Alert>
          ) : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{blocked ? copy.close : copy.cancel}</AlertDialogClose>
          {blocked ? null : (
            <BusyButton variant="destructive" loading={busy} disabled={!uses} onClick={remove} data-confirm-delete>
              {copy.confirmDelete}
            </BusyButton>
          )}
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}

function DeleteAsset({ asset, onDeleted }: { asset: AssetDetail; onDeleted: () => void }) {
  const copy = useCopy(assetDetailCopy)

  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="destructive-outline" className="self-start" onClick={() => setOpen(true)} data-delete-asset>
        <Trash2 />
        {copy.delete}
      </Button>
      <DeleteAssetDialog asset={asset} open={open} onOpenChange={setOpen} onDeleted={onDeleted} />
    </>
  )
}

function UseLabel({ use, namesKnown }: { use: AssetDetail['usedBy'][number]; namesKnown: boolean }) {
  const copy = useCopy(assetDetailCopy)

  return (
    <span>
      <span title={unnamedProjectTitle(use.projectName, namesKnown)}>{projectText(use.projectName, namesKnown)}</span>
      {use.projectName && use.projectDir ? (
        <span className="font-normal text-muted-foreground"> · {use.projectDir}</span>
      ) : null}
      {copy.colon}
      <PathText path={use.path} />
    </span>
  )
}

function UsedBy({ asset }: { asset: AssetDetail }) {
  const copy = useCopy(assetDetailCopy)

  const [error, setError] = useState<string | null>(null)
  const uses = useAssetUses(asset.id)
  const elsewhere = uses && (uses.uses.length || uses.unanswered.length) ? uses : null
  if (!asset.usedBy.length && uses && !elsewhere) return <span className="text-muted-foreground">{copy.none}</span>
  return (
    <span className="flex flex-col items-start gap-1">
      {asset.usedBy.map((use) =>
        embedded ? (
          <button
            key={`${use.projectId}:${use.path}`}
            type="button"
            className="inline-flex cursor-pointer items-start gap-0.5 break-words rounded-sm text-left font-medium text-foreground underline decoration-foreground/30 underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              setError(null)
              openProjectEditor(use.projectId, use.path).catch((caught: Error) => setError(caught.message))
            }}
            data-used-by={use.projectId}
          >
            <UseLabel use={use} namesKnown={asset.projectNamesKnown} />
            <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 opacity-70" aria-hidden="true" />
          </button>
        ) : (
          <span key={`${use.projectId}:${use.path}`} className="break-words">
            <UseLabel use={use} namesKnown={asset.projectNamesKnown} />
          </span>
        ),
      )}
      {uses ? null : <UsesLoading />}
      {elsewhere ? <UseList answer={elsewhere} /> : null}
      {error ? (
        <span className="text-destructive-foreground">
          <ErrorText text={error} />
        </span>
      ) : null}
    </span>
  )
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-2 py-0.5 text-xs">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}

function FolderPath({ path, onShowFolder }: { path: string; onShowFolder?: ((folder: string) => void) | null }) {
  const file = path.slice(path.lastIndexOf('/') + 1)
  return (
    <span className="break-words font-mono" data-folder-path={path}>
      {folderSegments(path).map((segment) => (
        <Fragment key={segment.folder}>
          {onShowFolder ? (
            <button
              type="button"
              className="cursor-pointer rounded-sm font-medium text-foreground underline decoration-foreground/30 underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onShowFolder(segment.folder)}
              data-show-folder={segment.folder}
            >
              {segment.name}
            </button>
          ) : (
            segment.name
          )}
          /<wbr />
        </Fragment>
      ))}
      {file}
    </span>
  )
}

type ShowFolder = (folder: string, source: string) => void

function AssetInfo({ asset, onShowFolder }: { asset: AssetDetail; onShowFolder?: ShowFolder | null }) {
  const copy = useCopy(assetDetailCopy)

  const words = useCopy(sourcesCopy)
  const add = useCopy(addCopy)
  const { info } = asset
  const codecs = [info.videoCodec, info.audioCodec].filter(Boolean).join(' / ')
  const timed = asset.media === 'video' || asset.media === 'audio'
  const visual = asset.media === 'video' || asset.media === 'image'
  return (
    <Card
      className="gap-0 overflow-hidden rounded-xl shadow-none before:hidden"
      render={<section aria-label={copy.info} />}
    >
      <CardHeader className={TITLE_BAR}>
        <CardTitle className={TITLE_BAR_TITLE}>{copy.info}</CardTitle>
      </CardHeader>
      <CardPanel className="p-3">
        <dl className="flex flex-col">
          <InfoRow
            label={
              asset.preservation === 'external'
                ? words.external
                : asset.preservation === 'protected'
                  ? words.protected
                  : add.original
            }
          >
            <span className={asset.available ? 'text-success' : 'text-warning-foreground'}>
              {asset.available ? add.ready : add.missing}
            </span>
          </InfoRow>
          {timed ? <InfoRow label={copy.duration}>{formatDuration(asset.duration) ?? '—'}</InfoRow> : null}
          {visual ? (
            <InfoRow label={copy.resolution}>
              {formatResolution(asset.width, asset.height) ?? '—'}
              {info.fps && asset.media === 'video' ? (
                <span className="text-muted-foreground"> · {info.fps} fps</span>
              ) : null}
            </InfoRow>
          ) : null}
          <InfoRow label={copy.codec}>{codecs || asset.mimeType}</InfoRow>
          <InfoRow label={copy.size}>{formatBytes(asset.size)}</InfoRow>
          <InfoRow label={copy.uploadedAt}>{formatDate(asset.uploadedAt)}</InfoRow>
          {asset.projectId ? (
            <InfoRow label={copy.uploadedFrom}>
              <ProjectNameText name={asset.projectName} dir={asset.projectDir} namesKnown={asset.projectNamesKnown} />
            </InfoRow>
          ) : asset.preservation ? null : (
            <InfoRow label={copy.source}>{originText(asset, asset.projectNamesKnown)}</InfoRow>
          )}
          {asset.renders.map((render) => (
            <InfoRow key={`${render.projectId}:${render.round}`} label={copy.render}>
              <span data-render-origin>
                <ProjectNameText
                  name={render.project.name}
                  dir={render.project.dir}
                  namesKnown={asset.projectNamesKnown}
                />{' '}
                {copy.roundComposition(render.round, render.composition)}
              </span>
              <span className="block text-muted-foreground">
                {render.note ? copy.changeNote(render.note) : copy.noChangeNote} ·{' '}
                {copy.renderedAt(formatDate(render.renderedAt))}
              </span>
            </InfoRow>
          ))}
          {asset.locations?.map(({ source, root, path, state, candidate }) =>
            !root && path === asset.name ? null : (
              <InfoRow key={`${source}/${path}`} label={root ? copy.importedFrom : copy.folderPath}>
                <span title={root || path} data-source-path={root || undefined}>
                  <LocationStatus location={{ source, root, path, state, candidate }} />
                  <FolderPath
                    path={path}
                    onShowFolder={onShowFolder ? (folder) => onShowFolder(folder, source) : null}
                  />
                </span>
              </InfoRow>
            ),
          )}
          {asset.sourcePath && !asset.locations?.some(({ root }) => root && asset.sourcePath?.startsWith(root)) ? (
            <InfoRow label={copy.importedFrom}>
              <PathText path={asset.sourcePath} data-source-path />
            </InfoRow>
          ) : null}
          <InfoRow label={copy.usedBy}>
            <UsedBy asset={asset} />
          </InfoRow>
          <InfoRow label="ID">
            <code className="break-all">{asset.id}</code>
          </InfoRow>
        </dl>
      </CardPanel>
    </Card>
  )
}

export interface DetailOrganize {
  collections: readonly CollectionName[]
  onCollections: ((asset: AssetItem) => void) | null
  onOpenCollection: (id: string) => void
  onAssociate: ((asset: AssetItem) => void) | null
}

function ProjectsOf({ asset, organize }: { asset: AssetDetail; organize: DetailOrganize }) {
  const copy = useCopy(assetDetailCopy)
  const add = useCopy(addCopy)
  const others = asset.projects.filter((project) => project.id !== asset.projectId)
  const { onAssociate } = organize
  if (!others.length && !onAssociate) return null
  return (
    <section className="flex flex-col gap-2" aria-label={copy.alsoIn} data-asset-projects>
      <h3 className="m-0 font-medium text-sm">{copy.alsoIn}</h3>
      {others.map((project) => (
        <div key={project.id} className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
          <Clapperboard className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <ProjectNameText name={project.name} dir={project.dir} namesKnown={asset.projectNamesKnown} />
          {asset.associations?.includes(project.id) ? <Detach id={asset.id} projectId={project.id} /> : null}
        </div>
      ))}
      {onAssociate ? (
        <Button
          size="xs"
          variant="outline"
          className="self-start"
          onClick={() => onAssociate(asset)}
          data-associate-one
        >
          <FolderSymlink />
          {add.choose}
        </Button>
      ) : null}
    </section>
  )
}

function CollectionsOf({ asset, organize }: { asset: AssetDetail; organize: DetailOrganize }) {
  const copy = useCopy(organizeCopy)
  const shell = useCopy(libraryShellCopy)
  const inside = organize.collections.filter(({ id }) => asset.collections.includes(id))
  const { onCollections } = organize
  if (!inside.length && !onCollections) return null
  return (
    <section className="flex flex-col gap-2" aria-label={copy.collections} data-asset-collections>
      <h3 className="m-0 font-medium text-sm">{copy.collections}</h3>
      <div className="flex flex-wrap items-center gap-1.5">
        {inside.map(({ id, name }) => (
          <Button
            key={id}
            size="xs"
            variant="secondary"
            className="max-w-full"
            onClick={() => organize.onOpenCollection(id)}
            data-in-collection={id}
          >
            <Folder />
            <span className="truncate">{name}</span>
          </Button>
        ))}
        {onCollections ? (
          <Button size="xs" variant="outline" onClick={() => onCollections(asset)} data-edit-collections>
            <FolderPlus />
            {shell.addTo}
          </Button>
        ) : null}
      </div>
    </section>
  )
}

export function AssetDetailHeader({
  asset,
  compact,
  bookmarkable,
  onClose,
  onFavorite,
}: {
  asset: AssetDetail | null
  compact: boolean
  bookmarkable: boolean
  onClose: () => void
  onFavorite: (asset: AssetItem) => void
}) {
  const copy = useCopy(assetDetailCopy)
  const shell = useCopy(libraryShellCopy)

  return (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4" data-detail-bar>
      <IconAction label={compact ? copy.backToList : copy.close} className="-ms-1.5 max-sm:-ms-1.75" onClick={onClose}>
        {compact ? <ArrowLeft /> : <X />}
      </IconAction>
      <h2 className="min-w-0 flex-1 truncate font-medium text-sm leading-5" title={asset?.name}>
        {asset ? asset.name : copy.assetDetails}
      </h2>
      {asset ? (
        <IconAction
          label={asset.favorite ? shell.unfavorite : shell.favorite}
          aria-pressed={asset.favorite}
          onClick={() => onFavorite(asset)}
          data-favorite-toggle
        >
          <Star className={cn(asset.favorite && 'fill-current')} />
        </IconAction>
      ) : null}
      {asset && bookmarkable ? <BookmarkButton source={assetSource(asset.id)} /> : null}
      {asset && asset.available !== false ? (
        <IconAction
          label={copy.download}
          variant="outline"
          render={<a href={assetFileUrl(asset.id, 'file', true)} download />}
        >
          <Download />
        </IconAction>
      ) : null}
    </div>
  )
}

export function AssetDetailBody({
  asset,
  segment = null,
  onChanged,
  onDeleted,
  onShowFolder = null,
  onShowSource = null,
  organize,
  className,
}: {
  asset: AssetDetail
  organize: DetailOrganize
  segment?: PlaySegment | null
  onChanged: (next: AssetDetail) => void
  onDeleted: (() => void) | null
  onShowFolder?: ShowFolder | null
  onShowSource?: ((source: string) => void) | null
  className?: string
}) {
  return (
    <div className={cn('flex flex-col gap-5 p-4', className)} data-asset-detail={asset.id}>
      <Player key={asset.id} asset={asset} segment={segment} onShowSource={onShowSource} />
      <div className="flex flex-wrap items-start gap-3">
        <NameField key={asset.id} asset={asset} onSaved={onChanged} />
        <KindField asset={asset} onSaved={onChanged} />
      </div>
      <ProjectsOf asset={asset} organize={organize} />
      <CollectionsOf asset={asset} organize={organize} />
      <AssetInfo asset={asset} onShowFolder={onShowFolder} />
      {onDeleted ? <DeleteAsset asset={asset} onDeleted={onDeleted} /> : null}
    </div>
  )
}
