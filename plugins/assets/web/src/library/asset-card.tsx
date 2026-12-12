import { Badge } from '@dfs/ui/components/ui/badge'
import { Card } from '@dfs/ui/components/ui/card'
import { Input } from '@dfs/ui/components/ui/input'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { FileQuestion, Image as ImageIcon, Music, TriangleAlert, Video } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { KindBadge } from '@/components/kind-badge'
import { Waveform } from '@/components/waveform'
import { assetFileUrl, editAsset, fetchWaveform, smallThumbnailUrl } from '@/lib/api'
import { formatBytes, formatDate, formatDay, formatDuration, formatPercent, formatResolution } from '@/lib/format'
import type { RefDragProps } from '@/lib/ref-drag'
import type { AssetDetail, AssetItem } from '../../../shared/api'
import { assetCardCopy } from '../copy/library/asset-card'
import { stemLength } from './name-stem'
import { originText, projectTitle } from './project-name'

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
  if (asset.media === 'audio') {
    return (
      <div className={cn('size-full bg-muted', className)}>
        <MiniWaveform asset={asset} small={small} />
      </div>
    )
  }
  const svg = asset.mimeType === 'image/svg+xml'
  if ((asset.derived.thumbnail === 'ready' || svg) && !broken) {
    return (
      <img
        src={small ? smallThumbnailUrl(asset.id) : assetFileUrl(asset.id, 'thumbnail')}
        alt=""
        loading="lazy"
        draggable={false}
        onError={() => setBroken(true)}
        className={cn(
          'size-full object-cover',
          svg && (small ? 'object-contain p-1' : 'object-contain p-3'),
          className,
        )}
      />
    )
  }
  const Icon = asset.media === 'video' ? Video : asset.media === 'image' ? ImageIcon : FileQuestion
  const making = asset.derived.thumbnail === 'pending' || asset.derived.thumbnail === 'running'
  return (
    <div className={cn('flex size-full items-center justify-center bg-muted text-muted-foreground', className)}>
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
    <Badge size="sm" className={cn('absolute border-transparent bg-black/72 text-white tabular-nums', className)}>
      {children}
    </Badge>
  )
}

function PreviewBadge({ asset }: { asset: AssetItem }) {
  const copy = useCopy(assetCardCopy)

  const { preview, previewProgress } = asset.derived
  if (preview === 'running') {
    return (
      <Overlay className="top-1.5 left-1.5">
        <Spinner className="size-3" aria-hidden="true" />
        {copy.previewing}
        {previewProgress === null ? '' : ` ${formatPercent(previewProgress)}`}
      </Overlay>
    )
  }
  if (preview === 'failed') {
    return (
      <Overlay className="top-1.5 left-1.5">
        <TriangleAlert aria-hidden="true" />
        {copy.previewFailed}
      </Overlay>
    )
  }
  return null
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

export function AssetCard({
  asset,
  selected,
  showProject,
  projectNamesKnown,
  renaming,
  onSelect,
  onRenamed,
  drag,
}: {
  asset: AssetItem
  selected: boolean
  showProject: boolean
  projectNamesKnown: boolean
  renaming: boolean
  onSelect: (id: string) => void
  onRenamed: (saved: AssetDetail | null) => void
  drag: RefDragProps | null
}) {
  const duration = formatDuration(asset.duration)
  const resolution = formatResolution(asset.width, asset.height)
  const project = originText(asset, projectNamesKnown)
  const projectHover = asset.projectId ? projectTitle(asset.projectName, asset.projectDir, projectNamesKnown) : project
  return (
    <Card
      render={renaming ? <div /> : <button type="button" />}
      data-asset={asset.id}
      {...{ [ASSET_MENU_ATTR]: asset.id }}
      {...drag}
      aria-pressed={renaming ? undefined : selected}
      data-renaming={renaming || undefined}
      onClick={renaming ? undefined : () => onSelect(asset.id)}
      className="group min-w-0 cursor-pointer data-renaming:cursor-default overflow-hidden rounded-xl text-left outline-none transition-[box-shadow,border-color] before:rounded-[calc(var(--radius-xl)-1px)] hover:border-ring/40 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary/60 aria-pressed:ring-2 aria-pressed:ring-primary/60"
    >
      <div className="relative aspect-video w-full overflow-hidden border-b bg-muted">
        <AssetVisual asset={asset} />
        <PreviewBadge asset={asset} />
        {resolution ? <Overlay className="bottom-1.5 left-1.5 font-mono">{resolution}</Overlay> : null}
        {duration ? <Overlay className="right-1.5 bottom-1.5 font-mono">{duration}</Overlay> : null}
      </div>
      <div className="flex min-w-0 flex-col gap-1.5 px-3 py-2.5">
        {renaming ? (
          <NameEditor asset={asset} onDone={onRenamed} />
        ) : (
          <span className="truncate font-medium text-sm leading-5" title={asset.name}>
            {asset.name}
          </span>
        )}
        <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
          <KindBadge kind={asset.kind} />
          <span className="ms-auto shrink-0 tabular-nums">{formatBytes(asset.size)}</span>
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground text-xs">
          <span className="shrink-0 tabular-nums" title={formatDate(asset.uploadedAt)}>
            {formatDay(asset.uploadedAt)}
          </span>
          {showProject ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="min-w-0 truncate" title={projectHover} data-card-project>
                {project}
              </span>
            </>
          ) : null}
        </span>
      </div>
    </Card>
  )
}
