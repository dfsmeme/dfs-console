import { segmentText } from '@dfs/contracts'
import { BoardDialog } from '@dfs/ui/components/board-dialog'
import { FullscreenButton } from '@dfs/ui/components/fullscreen-button'
import { Hint } from '@dfs/ui/components/hint'
import { materialRefOf, RefPicker } from '@dfs/ui/components/ref-picker'
import { Button } from '@dfs/ui/components/ui/button'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import { isEditableField } from '@dfs/ui/lib/context-menu'
import {
  FULLSCREEN_BAR,
  FULLSCREEN_IDLE,
  FULLSCREEN_ROOT,
  type Fullscreen,
  useFullscreen,
  useFullscreenKey,
  useIdle,
  useStageClick,
} from '@dfs/ui/lib/fullscreen'
import { useCopy } from '@dfs/ui/lib/language'
import { fileThumbnailUrl } from '@dfs/ui/lib/plugin-api'
import { cn } from '@dfs/ui/lib/utils'
import {
  ChevronLeft,
  ChevronRight,
  Expand,
  ExternalLink,
  FileQuestion,
  Link2,
  Shrink,
  TriangleAlert,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { assetMediaUrl, assetThumbnailUrl } from '@/lib/api'
import type { PanelView } from '../../../shared/api'
import { materialDialogCopy } from '../copy/board/material-dialog'
import { materialName, panelCode } from './format'
import { MediaPlayer, type PlayerHandle } from './media-player'
import { playMaterial } from './play-material'
import { playRequest } from './play-request'
import { stepThrough } from './player-time'
import type { BoardWrite } from './use-board'

type Material = PanelView['materials'][number]

const bare = ({ id, what, ref, segment, doubt, make }: Material) => ({ id, what, ref, segment, doubt, make })

function mediaKind(material: Material): 'video' | 'audio' | 'image' {
  const mime = material.media?.mimeType ?? ''
  if (mime.startsWith('audio/')) return 'audio'
  if (mime.startsWith('image/')) return 'image'
  return 'video'
}

function ImageFrame({
  src,
  alt,
  fullscreen,
  testId,
}: {
  src: string
  alt: string
  fullscreen: Fullscreen
  testId?: string
}) {
  const copy = useCopy(materialDialogCopy)

  const [zoomed, setZoomed] = useState(false)
  const idle = useIdle(fullscreen)
  const stageClick = useStageClick(() => {}, fullscreen)
  const { active } = fullscreen
  if (!active && zoomed) setZoomed(false)
  return (
    <div className={cn('flex flex-col gap-2', active && 'relative size-full', idle && FULLSCREEN_IDLE)}>
      <div className={cn('relative', active && 'absolute inset-0', active && zoomed && 'grid overflow-auto')}>
        <img
          src={src}
          alt={alt}
          className={cn(
            active
              ? zoomed
                ? 'm-auto block max-w-none'
                : 'absolute inset-0 size-full object-contain'
              : 'mx-auto max-h-[calc(100dvh-16rem)] max-w-full rounded-xl bg-muted object-contain',
          )}
          data-testid={testId}
        />
        {zoomed ? null : (
          <button
            type="button"
            className="absolute inset-0 cursor-default outline-none"
            aria-label={alt}
            tabIndex={-1}
            onClick={stageClick}
            data-testid="material-image-stage"
          />
        )}
      </div>
      {fullscreen.supported ? (
        <div
          className={cn('flex flex-col gap-2', active && FULLSCREEN_BAR, idle && 'pointer-events-none opacity-0')}
          data-fullscreen-bar={active || undefined}
        >
          <div className="flex items-center gap-1.5">
            {active ? (
              <Toggle variant="outline" size="sm" pressed={zoomed} onPressedChange={setZoomed}>
                {zoomed ? <Shrink /> : <Expand />}
                {zoomed ? copy.fit : copy.originalSize}
              </Toggle>
            ) : null}
            <span className="ms-auto">
              <FullscreenButton fullscreen={fullscreen} />
            </span>
          </div>
        </div>
      ) : null}
    </div>
  )
}

function Viewer({
  material,
  player,
  fullscreen,
}: {
  material: Material
  player: React.RefObject<PlayerHandle | null>
  fullscreen: Fullscreen
}) {
  const copy = useCopy(materialDialogCopy)

  const name = materialName(material)
  if (!material.ref)
    return (
      <div
        className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-4 text-center text-muted-foreground text-sm"
        data-testid="material-none"
      >
        <FileQuestion className="size-6" aria-hidden="true" />
        {copy.notYet}
        {material.what ? copy.colonWhat(material.what) : ''}
      </div>
    )
  if (material.state?.missing)
    return (
      <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl bg-muted p-4 text-center text-sm text-warning-foreground">
        <TriangleAlert className="size-6" aria-hidden="true" />
        {material.state.missing}
      </div>
    )
  if (material.ref.kind === 'file')
    return <ImageFrame src={fileThumbnailUrl(material.ref.path)} alt={name} fullscreen={fullscreen} />
  const kind = mediaKind(material)
  const { assetId } = material.ref
  if (kind === 'image')
    return <ImageFrame src={assetMediaUrl(assetId)} alt={name} fullscreen={fullscreen} testId="material-image" />
  const { width, height, duration } = material.media ?? { width: null, height: null, duration: null }
  return (
    <MediaPlayer
      key={material.id}
      kind={kind}
      src={assetMediaUrl(assetId)}
      title={name}
      poster={assetThumbnailUrl(assetId)}
      aspect={width && height ? width / height : null}
      knownDuration={duration}
      segment={material.segment}
      handle={player}
      fullscreen={fullscreen}
    />
  )
}

export function MaterialDialog({
  panel,
  at,
  material: id,
  disabled,
  write,
  onMaterial,
  onClose,
}: {
  panel: PanelView
  at: number
  material: string
  disabled: boolean
  write: BoardWrite
  onMaterial: (id: string) => void
  onClose: () => void
}) {
  const copy = useCopy(materialDialogCopy)

  const list = panel.materials
  const index = Math.max(
    0,
    list.findIndex((item) => item.id === id),
  )
  const material = list[index]
  const player = useRef<PlayerHandle>(null)
  const go = (step: 1 | -1) => {
    const next = list[stepThrough(list, index, step)]
    if (next) onMaterial(next.id)
  }
  const latest = useRef(go)
  latest.current = go
  const fullscreen = useFullscreen()
  const root = useRef(fullscreen.element)
  root.current = fullscreen.element
  const viewable = Boolean(
    material?.ref && !material.state?.missing && (material.ref.kind === 'file' || material.media),
  )
  useFullscreenKey(fullscreen, viewable)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (isEditableField(target) || target?.closest('[role="slider"],[data-slot="popover-popup"]')) return
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        latest.current(event.key === 'ArrowLeft' ? -1 : 1)
      } else if (event.key === ',' || event.key === '.') {
        event.preventDefault()
        player.current?.step(event.key === ',' ? -1 : 1)
      } else if (event.key === ' ' && (!target?.closest('button') || root.current?.contains(target) === true)) {
        event.preventDefault()
        player.current?.toggle()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  if (!material) return null
  const playable = playRequest(material) !== null
  const relink = (picked: Parameters<typeof materialRefOf>[0]) =>
    void write(
      [
        {
          op: 'update_panel',
          id: panel.id,
          version: panel.version,
          materials: list.map((item) =>
            item.id === material.id
              ? { ...bare(item), ref: materialRefOf(picked), segment: null, doubt: '', make: undefined }
              : bare(item),
          ),
        },
      ],
      material.ref ? copy.change : copy.link,
    )

  return (
    <BoardDialog
      open
      onClose={onClose}
      width="lg"
      testId="material-dialog"
      title={copy.title(panelCode(at), list.length > 1 ? ` · ${index + 1} / ${list.length}` : '')}
      actions={
        <>
          {list.length > 1 ? (
            <>
              <Hint label={copy.prevHint}>
                <Button variant="ghost" size="icon-sm" aria-label={copy.prev} onClick={() => go(-1)}>
                  <ChevronLeft />
                </Button>
              </Hint>
              <Hint label={copy.nextHint}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={copy.next}
                  onClick={() => go(1)}
                  data-testid="material-next"
                >
                  <ChevronRight />
                </Button>
              </Hint>
            </>
          ) : null}
          {playable ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                playMaterial(material)
                onClose()
              }}
              data-testid="material-in-library"
            >
              <ExternalLink />
              {copy.openInAssets}
            </Button>
          ) : null}
        </>
      }
    >
      <div
        ref={fullscreen.ref}
        className={cn(fullscreen.active && FULLSCREEN_ROOT)}
        data-fullscreen={fullscreen.active || undefined}
      >
        <Viewer material={material} player={player} fullscreen={fullscreen} />
      </div>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1 text-sm">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-medium wrap-anywhere" data-testid="material-name">
            {materialName(material)}
          </span>
          {material.state && material.state.label !== material.what ? (
            <span className="text-muted-foreground text-xs wrap-anywhere">{material.state.label}</span>
          ) : null}
          {material.segment && material.ref?.kind !== 'asset' ? (
            <span className="text-muted-foreground text-xs tabular-nums">
              {copy.segment} {segmentText(material.segment)}
            </span>
          ) : null}
          {material.segmentProblem ? (
            <span className="text-warning-foreground text-xs">{material.segmentProblem}</span>
          ) : null}
          {material.doubt ? (
            <span className="text-warning-foreground text-xs wrap-anywhere">
              {copy.doubt}
              {material.doubt}
            </span>
          ) : null}
        </div>
        <RefPicker
          title={copy.pickerTitle(Boolean(material.ref), materialName(material))}
          disabled={disabled}
          trigger={
            <Button variant="outline" size="sm" data-testid="material-relink">
              <Link2 />
              {material.ref ? copy.changeShort : copy.linkShort}
            </Button>
          }
          onPick={relink}
        />
      </div>
    </BoardDialog>
  )
}
