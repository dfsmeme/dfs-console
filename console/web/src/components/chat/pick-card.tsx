import { SquareMousePointer } from 'lucide-react'
import { useState } from 'react'
import { pickLabel } from '@/lib/handoff'
import type { PickInfo, ToolImage } from '../../../../shared/api'
import { timecode } from '../../../../shared/timecode'
import { pickCardCopy } from '../../copy/components/chat/pick-card'
import { useCopy } from '../../lib/language'
import { ImageLightbox, lightboxImages, mediaUrl } from './tool-images'

export function fileName(path: string) {
  return path.split('/').pop() || path
}

export function pickComponents(pick: PickInfo) {
  return pick.components
    .map((component) => component.name)
    .reverse()
    .join(' › ')
}

export function PickCard({ pick, images }: { pick: PickInfo; images: ToolImage[] }) {
  const copy = useCopy(pickCardCopy)

  const [open, setOpen] = useState<number | null>(null)
  const shot = images[0]
  const { at } = pick.target
  const components = pickComponents(pick)
  return (
    <figure
      aria-label={copy.picked}
      className="flex w-full max-w-[83%] min-w-0 gap-2.5 rounded-xl border bg-card p-2 text-card-foreground text-xs"
    >
      {shot ? (
        <button
          type="button"
          onClick={() => setOpen(0)}
          aria-label={copy.viewLarge}
          className="w-24 shrink-0 cursor-zoom-in self-start overflow-hidden rounded-md border bg-muted outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <img src={mediaUrl(shot.hash)} alt={copy.screenshot} className="block h-auto w-full object-contain" />
        </button>
      ) : null}
      <figcaption className="flex min-w-0 flex-1 flex-col gap-0.5 leading-relaxed">
        <span className="flex min-w-0 items-center gap-1 font-medium">
          <SquareMousePointer className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate" title={pickLabel(pick)}>
            {pickLabel(pick)}
          </span>
        </span>
        {at ? (
          <span className="truncate font-mono text-muted-foreground" title={`${at.file}:${at.line}:${at.column}`}>
            {fileName(at.file)}:{at.line}
          </span>
        ) : null}
        <span className="text-muted-foreground tabular-nums">
          {copy.framePrefix} {pick.frame} {copy.frameSuffix} {timecode(pick.frame, pick.composition.fps)}
        </span>
        {components ? (
          <span className="truncate text-muted-foreground" title={copy.inComponents(components)}>
            {components}
          </span>
        ) : null}
      </figcaption>
      {images.length ? <ImageLightbox images={lightboxImages(images)} index={open} onIndex={setOpen} /> : null}
    </figure>
  )
}
