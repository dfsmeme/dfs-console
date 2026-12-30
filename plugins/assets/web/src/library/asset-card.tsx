import { FavoriteMark, PickMark } from '@dfs/ui/components/card-marks'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Input } from '@dfs/ui/components/ui/input'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import type { RefDragProps } from '@dfs/ui/lib/ref-drag'
import { cn } from '@dfs/ui/lib/utils'
import { FileQuestion, Image as ImageIcon, Music, TriangleAlert, Unplug, Video } from 'lucide-react'
import { type KeyboardEvent, type MouseEvent, memo, type ReactNode, useEffect, useRef, useState } from 'react'
import { KeptTail } from '@/components/kept-tail'
import { CompactKind, KindDot } from '@/components/kind-badge'
import { Waveform } from '@/components/waveform'
import { assetFileUrl, editAsset, fetchWaveform, requestVisual, smallThumbnailUrl } from '@/lib/api'
import { formatBytes, formatDate, formatDay, formatDuration, formatPercent, formatResolution } from '@/lib/format'
import type { AssetDetail, AssetItem } from '../../../shared/api'
import { addCopy } from '../copy/library/add'
import { assetCardCopy } from '../copy/library/asset-card'
import type { AssetMark } from './add-to-project'
import { folderWithin } from './folder-view'
import { splitLastFolder, splitTail } from './kept-tail'
import { stemLength } from './name-stem'
import { ProjectMark } from './project-bar'
import { originText, projectTitle } from './project-name'
import { thumbFit } from './thumb-fit'

export function placeOf(asset: AssetItem, within: string | null, projectNamesKnown: boolean) {
  if (asset.folderPath?.includes('/')) {
    const folder = folderWithin(asset.folderPath, within)
    if (!folder) return null
    return { folder: true, parts: splitLastFolder(folder), title: asset.folderPath }
  }
  const text = originText(asset, projectNamesKnown)
  const title = asset.projectId ? projectTitle(asset.projectName, asset.projectDir, projectNamesKnown) : text
  return { folder: false, parts: [text, ''] as [string, string], title }
}

function useVisible<T extends Element>() {
  const ref = useRef<T>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const node = ref.current
    if (!node || visible) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setVisible(true)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [visible])
  return { ref, visible }
}

function MiniWaveform({ asset, small }: { asset: AssetItem; small: boolean }) {
  const { ref, visible } = useVisible<HTMLDivElement>()
  const [peaks, setPeaks] = useState<number[] | null>(null)
  const ready = asset.derived.waveform === 'ready'
  useEffect(() => {
    if (!visible || !ready) return
    const controller = new AbortController()
    fetchWaveform(asset.id, controller.signal)
      .then((result) => setPeaks(result.peaks))
      .catch(() => {})
    return () => controller.abort()
  }, [visible, ready, asset.id])
  return (
    <div ref={ref} className={cn('flex size-full items-center', small ? 'px-1' : 'px-3')}>
      {peaks ? (
        <Waveform peaks={peaks} bars={small ? 16 : 48} className="h-3/5" />
      ) : (
        <Music className={cn('mx-auto text-kind-audio', small ? 'size-4' : 'size-6')} aria-hidden="true" />
      )}
    </div>
  )
}

export function AssetVisual({
  asset,
  small = false,
  className,
}: {
  asset: AssetItem
  small?: boolean
  className?: string
}) {
  const copy = useCopy(assetCardCopy)

  const [broken, setBroken] = useState(false)
  const { ref, visible } = useVisible<HTMLDivElement>()
  const pending = asset.media === 'audio' ? asset.derived.waveform === 'pending' : asset.derived.thumbnail === 'pending'
  useEffect(() => {
    if (visible && pending && asset.onDemand) void requestVisual(asset.id).catch(() => {})
  }, [asset.id, asset.onDemand, pending, visible])
  if (asset.media === 'audio') {
    return (
      <div ref={asset.onDemand !== undefined ? ref : undefined} className={cn('size-full bg-muted', className)}>
        <MiniWaveform asset={asset} small={small} />
      </div>
    )
  }
  const svg = asset.mimeType === 'image/svg+xml' && asset.onDemand !== false
  const fit = svg ? 'contain' : thumbFit(asset.width, asset.height)
  if ((asset.derived.thumbnail === 'ready' || svg) && !broken) {
    return (
      <img
        src={small ? smallThumbnailUrl(asset.id) : assetFileUrl(asset.id, 'thumbnail')}
        alt=""
        loading="lazy"
        draggable={false}
        onError={() => setBroken(true)}
        className={cn(
          'size-full',
          fit === 'contain' ? 'object-contain' : 'object-cover',
          fit === 'top' && 'mx-auto w-2/5 object-top',
          svg && (small ? 'p-1' : 'p-3'),
          className,
        )}
        data-thumb-fit={fit}
      />
    )
  }
  const Icon = asset.media === 'video' ? Video : asset.media === 'image' ? ImageIcon : FileQuestion
  const making =
    asset.onDemand !== false && (asset.derived.thumbnail === 'pending' || asset.derived.thumbnail === 'running')
  return (
    <div
      ref={asset.onDemand !== undefined ? ref : undefined}
      className={cn('flex size-full items-center justify-center bg-muted text-muted-foreground', className)}
    >
      {making ? (
        <Spinner className={small ? 'size-4' : 'size-5'} aria-label={copy.thumbnailing} />
      ) : (
        <Icon className={small ? 'size-4' : 'size-6'} />
      )}
    </div>
  )
}

function Overlay({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <Badge size="sm" className={cn('border-transparent bg-black/72 text-white tabular-nums sm:text-xs', className)}>
      {children}
    </Badge>
  )
}

function PreviewBadge({ asset }: { asset: AssetItem }) {
  const copy = useCopy(assetCardCopy)

  const { preview, previewProgress } = asset.derived
  if (preview === 'running') {
    return (
      <Overlay className="absolute top-1.5 left-1.5">
        <Spinner className="size-3" aria-hidden="true" />
        {copy.previewing}
        {previewProgress === null ? '' : ` ${formatPercent(previewProgress)}`}
      </Overlay>
    )
  }
  if (preview === 'failed') {
    return (
      <Overlay className="absolute top-1.5 left-1.5">
        <TriangleAlert aria-hidden="true" />
        {copy.previewFailed}
      </Overlay>
    )
  }
  return null
}

export function isUnavailable(asset: AssetItem) {
  return asset.onDemand === false
}

export const ASSET_MENU_ATTR = 'data-asset-menu'

export function NameEditor({ asset, onDone }: { asset: AssetItem; onDone: (saved: AssetDetail | null) => void }) {
  const copy = useCopy(assetCardCopy)

  const [draft, setDraft] = useState(asset.name)
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const settled = useRef(false)
  useEffect(() => {
    const field = input.current
    if (!field) return
    field.focus()
    field.setSelectionRange(0, stemLength(field.value))
  }, [])
  const finish = (saved: AssetDetail | null) => {
    settled.current = true
    onDone(saved)
  }
  const save = () => {
    if (settled.current || saving) return
    const name = draft.trim()
    if (!name || name === asset.name) return finish(null)
    setSaving(true)
    editAsset(asset.id, { name: draft })
      .then((result) => {
        if (result.ok) return finish(result.asset)
        toastManager.add({ type: 'error', title: copy.renameFailed, description: result.error })
        input.current?.focus()
      })
      .catch((caught: Error) =>
        toastManager.add({ type: 'error', title: copy.renameFailed, description: caught.message }),
      )
      .finally(() => setSaving(false))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      save()
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      finish(null)
    }
  }
  return (
    <Input
      ref={input}
      size="sm"
      value={draft}
      disabled={saving}
      aria-label={copy.name}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onKeyDown={onKeyDown}
      onBlur={save}
      data-card-name-input
    />
  )
}

export const AssetCard = memo(function AssetCard({
  asset,
  height,
  imageHeight,
  selected,
  picking,
  picked,
  showKind,
  within,
  showProject,
  projectNamesKnown,
  mark,
  renaming,
  onActivate,
  onRenamed,
  drag,
}: {
  asset: AssetItem
  height: number
  imageHeight: number
  selected: boolean
  picking: boolean
  picked: boolean
  showKind: boolean
  within: string | null
  showProject: boolean
  projectNamesKnown: boolean
  mark: AssetMark | null
  renaming: boolean
  onActivate: (asset: AssetItem, event: MouseEvent) => void
  onRenamed: (saved: AssetDetail | null) => void
  drag: RefDragProps | null
}) {
  const duration = formatDuration(asset.duration)
  const resolution = formatResolution(asset.width, asset.height)
  const copy = useCopy(addCopy)
  const unavailable = isUnavailable(asset)
  const place = placeOf(asset, within, projectNamesKnown)
  const marked = picking ? picked : selected
  const body = (
    <>
      <span
        className="relative block w-full overflow-hidden rounded-xl border bg-muted transition-[box-shadow,border-color] group-hover:border-ring/40 group-focus-visible:ring-2 group-focus-visible:ring-primary group-data-marked:border-primary/60 group-data-marked:ring-2 group-data-marked:ring-primary/60"
        style={{ height: imageHeight }}
      >
        <AssetVisual asset={asset} className={unavailable ? 'opacity-50' : undefined} />
        {picking ? (
          <PickMark picked={picked} className="absolute top-2 left-2" />
        ) : unavailable ? null : (
          <PreviewBadge asset={asset} />
        )}
        {unavailable ? (
          <Overlay className="absolute top-1.5 right-1.5">
            <Unplug aria-hidden="true" />
            {copy.missing}
          </Overlay>
        ) : null}
        <span className="absolute inset-x-1.5 bottom-1.5 flex flex-wrap items-end gap-1">
          {resolution ? <Overlay>{resolution}</Overlay> : null}
          {duration ? <Overlay className="ms-auto">{duration}</Overlay> : null}
        </span>
      </span>
      <span className="flex min-w-0 flex-col gap-0.5 px-0.5 pt-2">
        {renaming ? (
          <NameEditor asset={asset} onDone={onRenamed} />
        ) : (
          <span className="flex min-w-0 items-center gap-1.5">
            <KeptTail
              parts={splitTail(asset.name)}
              title={asset.name}
              className="flex-1 font-medium text-sm leading-5"
            />
            {asset.favorite ? <FavoriteMark /> : null}
          </span>
        )}
        <span className="flex h-4 min-w-0 items-center gap-1 text-muted-foreground text-xs">
          {showKind ? (
            <>
              <KindDot kind={asset.kind} />
              <CompactKind kind={asset.kind} />
              <span aria-hidden="true">·</span>
            </>
          ) : null}
          <span className="shrink-0 tabular-nums">{formatBytes(asset.size)}</span>
          <span className="ms-auto shrink-0 tabular-nums" title={formatDate(asset.uploadedAt)}>
            {formatDay(asset.uploadedAt)}
          </span>
        </span>
        {renaming ? null : (
          <span className="flex h-4 min-w-0 items-center gap-1 text-muted-foreground text-xs">
            {place && (showProject || place.folder) ? (
              <span className="flex min-w-0" data-card-project>
                <KeptTail parts={place.parts} title={place.title} />
              </span>
            ) : null}
            {mark ? <ProjectMark mark={mark} className="ms-auto" /> : null}
          </span>
        )}
      </span>
    </>
  )
  const shared = {
    'data-asset': asset.id,
    [ASSET_MENU_ATTR]: asset.id,
    'data-marked': marked || undefined,
    style: { height },
    className: 'group block w-full min-w-0 text-left outline-none',
  }
  if (renaming)
    return (
      <div {...shared} data-renaming>
        {body}
      </div>
    )
  return (
    <button
      type="button"
      {...shared}
      {...drag}
      aria-pressed={marked}
      onClick={(event) => onActivate(asset, event)}
      className={cn(shared.className, 'cursor-pointer', picking && 'select-none')}
    >
      {body}
    </button>
  )
})
