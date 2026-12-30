import { type CardPreview, CitationSource, copyOf, type SourceLocation } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { cn } from '@dfs/ui/lib/utils'
import { ArrowUpRight, ChevronDown, ClipboardList, SquareMousePointer, X } from 'lucide-react'
import { useContext, useId, useState } from 'react'
import { pluginIcon } from '@/components/plugin-icon'
import { TabName } from '@/components/work-panel/tab-name'
import { SourceOpenedContext } from '@/lib/citation'
import { pickLabel } from '@/lib/handoff'
import { openViewRequest } from '@/lib/view-bridge'
import { windowAddress } from '@/lib/view-open'
import type { PickInfo } from '../../../../shared/api'
import { timecode } from '../../../../shared/timecode'
import { handoffCardCopy } from '../../copy/components/chat/handoff-card'
import { useCopy } from '../../lib/language'
import { CHAT_MENU_ROW, useChatMenu } from './chat-menu'
import { ViewOwnerContext } from './markdown'
import { fileName, pickComponents } from './pick-card'
import { ImageLightbox, type LightboxImage } from './tool-images'

function metaLine(images: number, omitted: number, pick: PickInfo | null) {
  const parts: string[] = []
  if (pick?.target.at) parts.push(`${fileName(pick.target.at.file)}:${pick.target.at.line}`)
  if (pick) parts.push(copyOf(handoffCardCopy).frameN(pick.frame))
  if (images) parts.push(copyOf(handoffCardCopy).screenshots(images))
  if (omitted) parts.push(copyOf(handoffCardCopy).omitted(omitted))
  return parts.join(' · ')
}

function SourcePath({ at }: { at: SourceLocation }) {
  const name = fileName(at.file)
  const directory = at.file.slice(0, at.file.length - name.length)
  return (
    <span className="flex min-w-0 font-mono" title={`${at.file}:${at.line}:${at.column}`}>
      {directory ? (
        <span className="min-w-0 truncate [direction:rtl]">
          <bdi>{directory}</bdi>
        </span>
      ) : null}
      <span className="max-w-full shrink-0 truncate">
        {name}:{at.line}:{at.column}
      </span>
    </span>
  )
}

function PickDetails({ pick, last }: { pick: PickInfo; last: boolean }) {
  const copy = useCopy(handoffCardCopy)

  const components = pickComponents(pick)
  const at = pick.target.at
  return (
    <dl className={cn('grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5', !last && 'mb-2')}>
      <dt className="text-muted-foreground">{copy.picked}</dt>
      <dd className="min-w-0 break-words">{pickLabel(pick)}</dd>
      {at ? (
        <>
          <dt className="text-muted-foreground">{copy.location}</dt>
          <dd className="min-w-0">
            <SourcePath at={at} />
          </dd>
        </>
      ) : null}
      <dt className="text-muted-foreground">{copy.frame}</dt>
      <dd className="min-w-0 tabular-nums">
        {copy.framePrefix} {pick.frame} {copy.frameSuffix} {timecode(pick.frame, pick.composition.fps)}
      </dd>
      {components ? (
        <>
          <dt className="text-muted-foreground">{copy.components}</dt>
          <dd className="min-w-0 break-words">{components}</dd>
        </>
      ) : null}
    </dl>
  )
}

export function CardThumb({ preview, className }: { preview: CardPreview; className?: string }) {
  const [broken, setBroken] = useState<string | null>(null)
  const Icon = pluginIcon(preview.icon)
  const thumb = preview.thumb && broken !== preview.thumb ? preview.thumb : null
  return (
    <span
      data-card-thumb
      className={cn(
        'grid shrink-0 place-items-center overflow-hidden rounded-md bg-muted text-muted-foreground',
        className,
      )}
    >
      {thumb ? (
        <img
          src={thumb}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          className="size-full object-cover"
          onError={() => setBroken(thumb)}
        />
      ) : (
        <Icon aria-hidden className="size-4" />
      )}
    </span>
  )
}

export function ReturnToSource({ source }: { source: CitationSource }) {
  const copy = useCopy(handoffCardCopy)
  const owner = useContext(ViewOwnerContext)
  const onOpened = useContext(SourceOpenedContext)
  const target = source && CitationSource.safeParse(source).data
  const returnLabel = target ? copy.source : undefined

  if (!target || !owner) return null
  return (
    <Button
      size="icon-sm"
      variant="ghost"
      data-open-source
      title={returnLabel}
      aria-label={returnLabel}
      onClick={() => {
        const error = openViewRequest(owner, {
          ...windowAddress(target.window),
          params: target.params,
        })
        if (error) toastManager.add({ title: error, type: 'error' })
        else onOpened?.()
      }}
    >
      <ArrowUpRight />
    </Button>
  )
}

export function HandoffCardView({
  source,
  preview,
  title,
  text,
  images,
  pick,
  omittedImages = 0,
  onRemove,
  removeTitle,
  thumbnails = 'always',
  wrapTitle = false,
  className,
  bodyClassName = 'max-h-80',
}: {
  source?: CitationSource
  preview?: CardPreview
  title: string
  text: string
  images: LightboxImage[]
  pick: PickInfo | null
  omittedImages?: number
  onRemove?: () => void
  removeTitle?: string
  thumbnails?: 'always' | 'open'
  wrapTitle?: boolean
  className?: string
  bodyClassName?: string
}) {
  const copy = useCopy(handoffCardCopy)

  const [open, setOpen] = useState(false)
  const [shown, setShown] = useState<number | null>(null)
  const bodyId = useId()
  const Icon = pick ? SquareMousePointer : ClipboardList
  const meta = metaLine(images.length, omittedImages, pick)
  const showThumbnails = images.length > 0 && (thumbnails === 'always' || open)
  const showText = !(pick && text.trim() === title.trim())
  const menu = useChatMenu({
    kind: 'handoff',
    title,
    text,
    open,
    toggle: () => setOpen(!open),
    remove: onRemove ?? null,
  })
  return (
    <section
      aria-label={copy.cardLabel(title)}
      data-handoff-card
      {...menu}
      className={cn('min-w-0 rounded-xl text-card-foreground text-xs', CHAT_MENU_ROW, className)}
    >
      <div className="flex min-w-0 items-start gap-0.5 p-1">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((value) => !value)}
          className="flex min-w-0 flex-1 cursor-pointer items-start gap-1.5 rounded-lg px-1 py-1 text-start outline-none transition-colors hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring"
        >
          {preview ? (
            <CardThumb preview={preview} className="h-8 w-14" />
          ) : !source ? (
            <Icon aria-hidden className="mt-[3px] size-3.5 shrink-0 text-muted-foreground" />
          ) : null}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            {open || wrapTitle ? (
              <span
                title={title}
                className={cn('wrap-anywhere font-medium text-sm text-foreground leading-5', !open && 'line-clamp-2')}
              >
                {title}
              </span>
            ) : (
              <TabName label={title} title={title} className="font-medium text-sm text-foreground leading-5" />
            )}
            {meta ? <span className="text-muted-foreground tabular-nums">{meta}</span> : null}
          </span>
          <ChevronDown
            aria-hidden
            className={cn(
              'mt-[3px] size-3.5 shrink-0 text-muted-foreground transition-transform duration-200',
              open && 'rotate-180',
            )}
          />
        </button>
        {source ? <ReturnToSource source={source} /> : null}
        {onRemove ? (
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={onRemove}
            aria-label={copy.removeCardOf(title)}
            title={removeTitle ?? copy.removeCard}
            className="text-muted-foreground"
          >
            <X />
          </Button>
        ) : null}
      </div>
      {showThumbnails ? (
        <div className="flex flex-wrap gap-1.5 px-2.5 pb-2.5">
          {images.map((image, index) => (
            <button
              key={image.src}
              type="button"
              onClick={() => setShown(index)}
              aria-label={copy.viewLarge(image.label)}
              className="h-10 w-16 shrink-0 cursor-zoom-in overflow-hidden rounded-md border bg-muted outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <img src={image.src} alt={image.label} className="block size-full object-cover" />
            </button>
          ))}
        </div>
      ) : null}
      {open ? (
        <div id={bodyId} className="border-border border-t px-3 py-2.5 leading-relaxed">
          {pick ? <PickDetails pick={pick} last={!showText} /> : null}
          {showText ? (
            <p
              className={cn(
                'select-text overflow-auto whitespace-pre-wrap break-words text-foreground/85',
                bodyClassName,
              )}
            >
              {text}
            </p>
          ) : null}
        </div>
      ) : null}
      {images.length ? <ImageLightbox images={images} index={shown} onIndex={setShown} /> : null}
    </section>
  )
}
