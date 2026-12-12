import { copyOf } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { cn } from '@dfs/ui/lib/utils'
import { TriangleAlert, Upload, X } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { type HandoffDraft, imageBudget, stackNotes } from '@/lib/handoff'
import { composerCardsCopy } from '../../copy/components/chat/composer-cards'
import { fileReceiverCopy } from '../../copy/components/chat/file-receiver'
import { useCopy } from '../../lib/language'
import { formatBytes } from '../../lib/storage'
import { HandoffCardView } from './handoff-card'
import type { UploadDraft } from './use-file-receiver'

function cardImages(card: HandoffDraft) {
  return card.images.map((image, index) => ({
    src: `data:${image.mimeType};base64,${image.data}`,
    label: copyOf(composerCardsCopy).screenshot(index + 1),
  }))
}

function ComposerCard({
  card,
  omitted,
  stacked,
  onRemove,
}: {
  card: HandoffDraft
  omitted: number
  stacked: boolean
  onRemove: () => void
}) {
  const copy = useCopy(composerCardsCopy)

  const images = useMemo(() => cardImages(card), [card])
  return (
    <HandoffCardView
      title={card.title}
      text={card.text}
      images={images}
      pick={card.pick}
      omittedImages={omitted}
      onRemove={onRemove}
      removeTitle={copy.removeCard}
      thumbnails={stacked ? 'open' : 'always'}
      className="bg-muted"
      bodyClassName="max-h-[min(12rem,30vh)]"
    />
  )
}

function UploadingCard({ upload, onCancel }: { upload: UploadDraft; onCancel: () => void }) {
  const copy = useCopy(fileReceiverCopy)

  const fraction = upload.size ? Math.min(1, upload.sent / upload.size) : 0
  const percent = `${Math.floor(fraction * 100)}%`
  return (
    <section
      aria-label={upload.name}
      data-upload-card
      className="relative min-w-0 overflow-hidden rounded-xl border border-border bg-muted text-xs"
    >
      <div className="flex min-w-0 items-start gap-0.5 p-1">
        <div className="flex min-w-0 flex-1 items-start gap-2 px-1.5 py-1">
          <Upload aria-hidden className="mt-[3px] size-3.5 shrink-0 animate-pulse text-muted-foreground" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span title={upload.name} className="truncate font-medium text-[13px] text-foreground leading-5">
              {upload.name}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {copy.uploading(percent)} · {formatBytes(upload.size)}
            </span>
          </span>
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onCancel}
          aria-label={copy.cancelUploadOf(upload.name)}
          title={copy.cancelUpload}
          className="text-muted-foreground"
        >
          <X />
        </Button>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(fraction * 100)}
        className="absolute inset-x-0 bottom-0 h-0.5 bg-border"
      >
        <div className="h-full bg-primary transition-[width]" style={{ width: percent }} />
      </div>
    </section>
  )
}

export function ComposerCards({
  cards,
  uploads = [],
  onRemove,
  onCancelUpload,
}: {
  cards: HandoffDraft[]
  uploads?: UploadDraft[]
  onRemove: (card: HandoffDraft) => void
  onCancelUpload?: (key: string) => void
}) {
  const copy = useCopy(composerCardsCopy)

  const list = useRef<HTMLUListElement>(null)
  const count = cards.length + uploads.length
  const seen = useRef(count)
  const notes = stackNotes(cards)
  const budget = imageBudget(cards)

  useLayoutEffect(() => {
    const element = list.current
    if (element && count > seen.current) element.scrollTop = element.scrollHeight
    seen.current = count
  }, [count])

  return (
    <div className="flex cursor-auto flex-col gap-1.5 px-3 pt-3" data-composer-cards data-composer-select>
      {notes.map((note) => (
        <p
          key={note.text}
          role={note.tone === 'warning' ? 'status' : undefined}
          className={cn(
            'flex items-start gap-1.5 px-1 text-xs leading-snug',
            note.tone === 'warning' ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          {note.tone === 'warning' ? (
            <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0 text-warning-foreground" />
          ) : null}
          <span className="min-w-0">{note.text}</span>
        </p>
      ))}
      <ul
        ref={list}
        aria-label={copy.cardsLabel(count)}
        className={cn('flex flex-col gap-1.5', count > 1 && 'max-h-[min(14.5rem,32vh)] overflow-y-auto')}
      >
        {cards.map((card, index) => (
          <li key={card.key} className="min-w-0">
            <ComposerCard
              card={card}
              omitted={budget[index]?.omitted ?? 0}
              stacked={count > 1}
              onRemove={() => onRemove(card)}
            />
          </li>
        ))}
        {uploads.map((upload) => (
          <li key={upload.key} className="min-w-0">
            <UploadingCard upload={upload} onCancel={() => onCancelUpload?.(upload.key)} />
          </li>
        ))}
      </ul>
    </div>
  )
}
