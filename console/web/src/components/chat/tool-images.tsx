import { copyOf } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Dialog, DialogClose, DialogPopup, DialogTitle } from '@dfs/ui/components/ui/dialog'
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react'
import { type KeyboardEvent, useState } from 'react'
import type { ToolImage } from '../../../../shared/api'
import { toolImagesCopy } from '../../copy/components/chat/tool-images'
import { useCopy } from '../../lib/language'

export function mediaUrl(hash: string) {
  return `/api/media/${hash}`
}

function label(image: ToolImage, index: number) {
  return image.caption ?? copyOf(toolImagesCopy).nth(index + 1)
}

export interface LightboxImage {
  src: string
  label: string
}

export function lightboxImages(images: ToolImage[]): LightboxImage[] {
  return images.map((image, index) => ({ src: mediaUrl(image.hash), label: label(image, index) }))
}

export function ImageLightbox({
  images,
  index,
  onIndex,
}: {
  images: LightboxImage[]
  index: number | null
  onIndex: (index: number | null) => void
}) {
  const copy = useCopy(toolImagesCopy)

  const image = index === null ? null : images[index]
  const step = (delta: number) => {
    if (index === null) return
    onIndex((index + delta + images.length) % images.length)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') step(-1)
    if (event.key === 'ArrowRight') step(1)
  }

  return (
    <Dialog
      open={index !== null}
      onOpenChange={(open) => {
        if (!open) onIndex(null)
      }}
    >
      <DialogPopup
        aria-label={copy.viewLarge}
        showCloseButton={false}
        bottomStickOnMobile={false}
        onKeyDown={onKeyDown}
        className="w-auto max-w-[94vw] items-center border-0 bg-transparent shadow-none before:hidden"
      >
        {image && index !== null ? (
          <figure className="flex flex-col items-center gap-2">
            <img
              src={image.src}
              alt={image.label}
              className="block max-h-[84vh] max-w-[94vw] rounded-lg border bg-muted object-contain shadow-lg"
            />
            <figcaption className="flex max-w-[94vw] items-center gap-1 rounded-lg border bg-popover p-1 text-popover-foreground text-xs shadow-sm">
              {images.length > 1 ? (
                <Button variant="ghost" size="icon-sm" aria-label={copy.previous} onClick={() => step(-1)}>
                  <ChevronLeft />
                </Button>
              ) : null}
              <DialogTitle className="min-w-0 truncate px-1 font-normal font-sans text-xs leading-normal">
                {image.label}
              </DialogTitle>
              {images.length > 1 ? (
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {index + 1}/{images.length}
                </span>
              ) : null}
              {images.length > 1 ? (
                <Button variant="ghost" size="icon-sm" aria-label={copy.next} onClick={() => step(1)}>
                  <ChevronRight />
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={copy.download}
                render={<a href={image.src} download="" />}
              >
                <Download />
              </Button>
              <DialogClose render={<Button variant="ghost" size="icon-sm" aria-label={copy.close} />}>
                <X />
              </DialogClose>
            </figcaption>
          </figure>
        ) : null}
      </DialogPopup>
    </Dialog>
  )
}

export function ToolImages({ images }: { images: ToolImage[] }) {
  const copy = useCopy(toolImagesCopy)

  const [open, setOpen] = useState<number | null>(null)
  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-2">
        {images.map((image, index) => (
          <figure key={`${image.hash}:${image.caption ?? ''}`} className="flex min-w-0 flex-col gap-1">
            <button
              type="button"
              onClick={() => setOpen(index)}
              aria-label={copy.viewLargeOf(label(image, index))}
              className="min-h-16 cursor-zoom-in overflow-hidden rounded-lg border bg-muted outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <img
                src={mediaUrl(image.hash)}
                alt={label(image, index)}
                loading="lazy"
                className="block h-auto w-full object-contain"
              />
            </button>
            <figcaption className="truncate text-[11px] text-muted-foreground" title={label(image, index)}>
              {label(image, index)}
            </figcaption>
          </figure>
        ))}
      </div>
      <ImageLightbox images={lightboxImages(images)} index={open} onIndex={setOpen} />
    </>
  )
}
