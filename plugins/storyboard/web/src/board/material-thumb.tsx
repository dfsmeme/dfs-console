import { copyOf, segmentText } from '@dfs/contracts'
import { Hint } from '@dfs/ui/components/hint'
import { useCopy } from '@dfs/ui/lib/language'
import { fileThumbnailUrl } from '@dfs/ui/lib/plugin-api'
import { cn } from '@dfs/ui/lib/utils'
import { AudioLines, FileQuestion, Film, Plus, TriangleAlert } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { assetFrameUrl, assetThumbnailUrl } from '@/lib/api'
import type { PanelView } from '../../../shared/api'
import { materialThumbCopy } from '../copy/board/material-thumb'
import { materialName } from './format'
import { STRIP_MIN_REM, stripColumns, stripLayout } from './material-strip'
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

function Picture({ material }: { material: Material }) {
  const [broken, setBroken] = useState<string | null>(null)
  const url = thumbnailOf(material)
  if (!material.ref)
    return (
      <span className={cn(BOX, 'border border-muted-foreground/48 border-dashed text-muted-foreground')}>
        <FileQuestion className="size-3.5" aria-hidden="true" />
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
        <AudioLines className="size-3.5" aria-hidden="true" />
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
    material.segmentProblem ?? '',
    material.doubt ? copyOf(materialThumbCopy).doubt(material.doubt) : '',
  ]
    .filter(Boolean)
    .join('\n')
}

const TILE =
  'relative z-10 cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background'

function MaterialThumb({ material, ratio, onOpen }: { material: Material; ratio: string; onOpen: () => void }) {
  const copy = useCopy(materialThumbCopy)

  const playable = playRequest(material) !== null
  const label = playable ? (material.segment ? copy.playSegment : copy.view) : material.ref ? copy.view : copy.link
  const flagged = Boolean(material.ref && !material.state?.missing && (material.doubt || material.segmentProblem))
  return (
    <Hint label={hintOf(material)}>
      <button
        type="button"
        className={TILE}
        style={{ aspectRatio: ratio }}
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
  width,
  height,
  onPlay,
  onAll,
  onLink,
}: {
  materials: readonly Material[]
  width: number
  height: number
  onPlay: (material: Material) => void
  onAll: () => void
  onLink: (() => void) | null
}) {
  const copy = useCopy(materialThumbCopy)

  const box = useRef<HTMLSpanElement>(null)
  const [stripRem, setStripRem] = useState(STRIP_MIN_REM)
  const hidden = materials.length === 0 && !onLink
  useLayoutEffect(() => {
    if (hidden) return
    const element = box.current
    if (!element) return
    const measure = () => {
      const rem = Number.parseFloat(getComputedStyle(element.ownerDocument.documentElement).fontSize) || 16
      setStripRem(element.getBoundingClientRect().width / rem)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [hidden])
  const columns = stripColumns(width, height, stripRem)
  const { shown, rest } = stripLayout(materials.length, columns, onLink !== null)
  const ratio = `${width} / ${height}`
  if (hidden) return null
  return (
    <span
      ref={box}
      className="grid w-full gap-1"
      style={{ minWidth: `${STRIP_MIN_REM}rem`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      data-testid="row-materials-strip"
    >
      {materials.slice(0, shown).map((material) => (
        <MaterialThumb key={material.id} material={material} ratio={ratio} onOpen={() => onPlay(material)} />
      ))}
      {rest ? (
        <button
          type="button"
          className={cn(
            TILE,
            'flex items-center justify-center bg-muted font-medium text-muted-foreground text-xs tabular-nums hover:text-foreground',
          )}
          style={{ aspectRatio: ratio }}
          aria-label={copy.all(materials.length)}
          onClick={onAll}
          data-testid="row-materials-more"
        >
          +{rest}
        </button>
      ) : null}
      {onLink ? (
        <button
          type="button"
          className={cn(
            TILE,
            'flex items-center justify-center border border-dashed text-muted-foreground hover:bg-background/60 hover:text-foreground',
          )}
          style={{ aspectRatio: ratio }}
          aria-label={copy.link}
          title={copy.link}
          onClick={onLink}
          data-testid="row-materials"
        >
          <Plus className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </span>
  )
}
