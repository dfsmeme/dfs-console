import { copyOf, segmentText } from '@dfs/contracts'
import { Hint } from '@dfs/ui/components/hint'
import { useCopy } from '@dfs/ui/lib/language'
import { fileThumbnailUrl } from '@dfs/ui/lib/plugin-api'
import { cn } from '@dfs/ui/lib/utils'
import { AudioLines, ChevronDown, Film, Plus, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { assetFrameUrl, assetThumbnailUrl } from '@/lib/api'
import type { PanelView } from '../../../shared/api'
import { browseCopy } from '../copy/board/browse'
import { materialThumbCopy } from '../copy/board/material-thumb'
import { FillIcon, fillLabel } from './fill'
import { materialName } from './format'
import { stripLayout } from './material-strip'
import { playRequest } from './play-request'

type Material = PanelView['materials'][number]

function thumbnailOf(material: Material) {
  if (!material.ref || material.state?.missing) return null
  if (material.ref.kind === 'file') return fileThumbnailUrl(material.ref.path)
  return material.segment
    ? assetFrameUrl(material.ref.assetId, material.segment.start, true)
    : assetThumbnailUrl(material.ref.assetId, true)
}

const BOX = 'flex size-full items-center justify-center overflow-hidden rounded-sm'

export function Picture({ material }: { material: Material }) {
  const [broken, setBroken] = useState<string | null>(null)
  const url = thumbnailOf(material)
  if (!material.ref)
    return (
      <span className={cn(BOX, 'border border-muted-foreground/48 border-dashed text-muted-foreground')}>
        <FillIcon make={material.make} className="size-3.5" />
      </span>
    )
  if (material.state?.missing)
    return (
      <span className={cn(BOX, 'bg-warning/16 text-warning-foreground')}>
        <TriangleAlert className="size-3.5" aria-hidden="true" />
      </span>
    )
  if (material.media?.kind === 'audio')
    return (
      <span className={cn(BOX, 'bg-muted text-muted-foreground')}>
        <AudioLines className="size-1/2" aria-hidden="true" />
      </span>
    )
  if (!url || broken === url)
    return (
      <span className={cn(BOX, 'bg-muted text-muted-foreground')}>
        <Film className="size-3.5" aria-hidden="true" />
      </span>
    )
  return (
    <span className={cn(BOX, 'bg-muted')}>
      <img src={url} alt="" loading="lazy" className="size-full object-cover" onError={() => setBroken(url)} />
    </span>
  )
}

function hintOf(material: Material) {
  return [
    materialName(material),
    material.segment ? segmentText(material.segment) : '',
    !material.ref ? copyOf(materialThumbCopy).notYet : (material.state?.missing ?? ''),
    material.ref ? '' : fillLabel(material.make),
    material.segmentProblem ?? '',
    material.doubt ? copyOf(materialThumbCopy).doubt(material.doubt) : '',
  ]
    .filter(Boolean)
    .join('\n')
}

const TILE =
  'relative z-10 min-h-0 min-w-0 cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background'

function MaterialThumb({ material, onOpen }: { material: Material; onOpen: () => void }) {
  const copy = useCopy(materialThumbCopy)
  const playable = playRequest(material) !== null
  const label = playable ? (material.segment ? copy.playSegment : copy.view) : material.ref ? copy.view : copy.link
  const flagged = Boolean(material.ref && !material.state?.missing && (material.doubt || material.segmentProblem))
  return (
    <Hint label={hintOf(material)}>
      <button
        type="button"
        className={TILE}
        aria-label={copy.labelMaterial(label, materialName(material))}
        onClick={onOpen}
        data-testid="row-material"
        data-material={material.id}
      >
        <Picture material={material} />
        {flagged ? (
          <span
            className="absolute end-0.5 top-0.5 flex rounded-full bg-background/88 p-px text-warning-foreground"
            data-testid="row-material-flag"
          >
            <TriangleAlert className="size-2.5" aria-hidden="true" />
          </span>
        ) : null}
      </button>
    </Hint>
  )
}

export function MaterialStrip({
  materials,
  onPlay,
  onAll,
  onLink,
}: {
  materials: readonly Material[]
  onPlay: (material: Material) => void
  onAll: () => void
  onLink: (() => void) | null
}) {
  const copy = useCopy(materialThumbCopy)
  const labels = useCopy(browseCopy)
  const { shown, rest } = stripLayout(materials.length)
  if (!shown)
    return onLink ? (
      <button
        type="button"
        className={cn(
          TILE,
          'flex h-16 w-full items-center justify-center gap-1 border border-dashed bg-muted/30 text-muted-foreground text-xs hover:bg-muted',
        )}
        data-testid="row-materials"
        onClick={onLink}
      >
        <Plus className="size-4" />
        {labels.addMaterial}
      </button>
    ) : null
  return (
    <div className="material-strip w-full" data-testid="row-materials-strip">
      <div
        className={cn(
          'panel-media grid grid-cols-1 grid-rows-1 gap-[3px] overflow-hidden rounded-lg',
          shown > 1 && 'grid-cols-2',
          shown > 2 && 'grid-rows-2',
          shown === 3 && 'grid-cols-[1.45fr_1fr] [&>:first-child]:row-span-2',
        )}
      >
        {materials.slice(0, shown).map((item, i) =>
          rest && i === 3 ? (
            <button
              key={item.id}
              type="button"
              className={TILE}
              aria-label={copy.all(materials.length)}
              onClick={onAll}
              data-testid="row-materials-more"
            >
              <Picture material={item} />
              <span className="absolute inset-0 flex items-center justify-center bg-foreground/70 font-semibold text-background text-sm dark:bg-background/70 dark:text-foreground">
                +{rest}
              </span>
            </button>
          ) : (
            <MaterialThumb key={item.id} material={item} onOpen={() => onPlay(item)} />
          ),
        )}
      </div>
      <div className="material-actions mt-0.5 flex items-center justify-between text-muted-foreground text-xs">
        <button
          type="button"
          className={cn(TILE, 'flex h-5 items-center gap-0.5 hover:text-foreground')}
          aria-label={copy.all(materials.length)}
          onClick={onAll}
          data-testid="row-materials-count"
        >
          {labels.items(materials.length)}
          <ChevronDown className="size-3" />
        </button>
        {onLink ? (
          <button
            type="button"
            className={cn(TILE, 'flex h-5 w-6 items-center justify-center hover:bg-accent')}
            aria-label={copy.link}
            title={copy.link}
            data-testid="row-materials"
            onClick={onLink}
          >
            <Plus className="size-4" />
          </button>
        ) : null}
      </div>
    </div>
  )
}
