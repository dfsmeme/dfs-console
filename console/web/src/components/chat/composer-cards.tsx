import { copyOf } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { uploadsPanelCopy } from '@dfs/ui/copy/components/uploads'
import { type PickedFile, pickedFromInput } from '@dfs/ui/lib/pick-files'
import type { UploadCenter } from '@dfs/ui/lib/upload-center'
import { formatUploadPercent } from '@dfs/ui/lib/upload-format'
import { cn } from '@dfs/ui/lib/utils'
import { FileUp, Play, TriangleAlert, Upload, X } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type HandoffDraft, imageBudget, stackNotes } from '@/lib/handoff'
import type { UploadDraft } from '@/lib/uploads/card-state'
import { uploadCenter as localCenter } from '@/lib/uploads/center'
import { composerCardsCopy } from '../../copy/components/chat/composer-cards'
import { fileReceiverCopy } from '../../copy/components/chat/file-receiver'
import { useCopy } from '../../lib/language'
import { formatBytes } from '../../lib/storage'
import { HandoffCardView } from './handoff-card'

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
      source={card.source}
      preview={card.preview}
      title={card.title}
      text={card.text}
      images={images}
      pick={card.pick}
      omittedImages={omitted}
      onRemove={onRemove}
      removeTitle={copy.removeCard}
      thumbnails={stacked ? 'open' : 'always'}
      className="bg-muted/50"
      bodyClassName="max-h-[min(12rem,30vh)]"
    />
  )
}

function statusText(upload: UploadDraft, percent: string, copy: FileCopy, panel: PanelCopy, lost: boolean) {
  if (upload.attachment)
    return upload.attachment === 'failed' ? (upload.error ?? copy.attachmentFailed) : copy.attaching
  switch (upload.status) {
    case 'sending':
      return panel.uploading(percent)
    case 'reading':
      return panel.reading
    case 'verifying':
      return panel.verifying
    case 'paused':
      return panel.paused
    case 'problem':
      return upload.error ?? panel.waiting
    case 'stopped':
      return lost ? copy.stoppedNoSource : copy.stopped(percent)
    case 'expired':
      return panel.expired
    default:
      return panel.waiting
  }
}

type FileCopy = (typeof fileReceiverCopy)['zh']
type PanelCopy = (typeof uploadsPanelCopy)['zh']

function StoppedActions({ upload, center }: { upload: UploadDraft; center: UploadCenter }) {
  const panel = useCopy(uploadsPanelCopy)
  const input = useRef<HTMLInputElement>(null)
  const [saved, setSaved] = useState(true)
  const [note, setNote] = useState<string | null>(null)
  const batchId = upload.batchId
  if (!batchId) return null
  const resume = async () => {
    const outcome = await center.resumeSaved(batchId)
    if (outcome.ok && outcome.matched > 0) return setNote(null)
    setSaved(false)
    setNote(panel.resumeFailed)
  }
  const pick = async (files: PickedFile[]) => {
    const matched = await center.resumeWith(batchId, files).catch(() => 0)
    setNote(matched > 0 ? null : panel.notSameFile)
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 ps-8 pe-2 pb-2" data-upload-card-actions>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        tabIndex={-1}
        onChange={(event) => {
          const files = pickedFromInput([...(event.currentTarget.files ?? [])])
          event.currentTarget.value = ''
          if (files.length) void pick(files)
        }}
      />
      {upload.resumable && saved ? (
        <Button size="xs" onClick={() => void resume()} data-upload-card-resume>
          <Play />
          {panel.continueUpload}
        </Button>
      ) : null}
      <Button size="xs" variant="outline" onClick={() => input.current?.click()} data-upload-card-reselect>
        <FileUp />
        {panel.pickFilesAgain}
      </Button>
      {note ? (
        <span role="status" className="text-destructive-foreground">
          {note}
        </span>
      ) : null}
    </div>
  )
}

function keepUploadFocus(button: HTMLButtonElement | null) {
  if (!button) return
  const card = button.closest<HTMLElement>('[data-upload-card]')
  if (document.activeElement === card) button.focus({ preventScroll: true })
  return () => {
    if (document.activeElement === button) card?.focus({ preventScroll: true })
  }
}

export function UploadingCard({
  upload,
  reselectCenter,
  disabled = false,
  onCancel,
  onResume,
  onRetry,
}: {
  upload: UploadDraft
  reselectCenter?: UploadCenter
  disabled?: boolean
  onCancel: () => void
  onResume: () => void
  onRetry: () => void
}) {
  const copy = useCopy(fileReceiverCopy)
  const panel = useCopy(uploadsPanelCopy)

  const fraction = upload.size ? Math.min(1, upload.sent / upload.size) : 0
  const percent = formatUploadPercent(fraction)
  const moving = upload.status === 'sending' || upload.status === 'reading' || upload.status === 'verifying'
  const removeOnly = !!upload.attachment || upload.status === 'expired'
  const stopped = upload.status === 'stopped'
  const lost = upload.status === 'expired' || (stopped && (!reselectCenter || !upload.resumable))
  const paused = upload.status === 'paused'
  const problem = upload.status === 'problem'
  const held = paused || stopped || problem || upload.status === 'expired'
  return (
    <section
      aria-label={upload.name}
      tabIndex={-1}
      data-upload-card={upload.status}
      data-attachment={upload.attachment}
      className="relative min-w-0 overflow-hidden rounded-xl border border-border bg-muted text-xs focus-visible:ring-2 focus-visible:ring-primary/60"
    >
      <div className="flex min-w-0 items-start gap-0.5 p-1">
        <div className="flex min-w-0 flex-1 items-start gap-2 px-1.5 py-1">
          <Upload
            aria-hidden
            className={cn('mt-[3px] size-3.5 shrink-0 text-muted-foreground', moving && 'animate-pulse')}
          />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span title={upload.name} className="truncate font-medium text-sm text-foreground leading-5">
              {upload.name}
            </span>
            <span
              className={cn(
                'wrap-anywhere tabular-nums',
                paused || problem
                  ? 'text-foreground'
                  : upload.status === 'expired'
                    ? 'text-destructive-foreground'
                    : 'text-muted-foreground',
              )}
            >
              {statusText(upload, percent, copy, panel, lost)}
              {paused || problem ? ` · ${percent}` : null}
              {lost ? null : ` · ${formatBytes(upload.size)}`}
            </span>
          </span>
        </div>
        {paused || problem ? (
          <Button
            variant="outline"
            size="xs"
            ref={keepUploadFocus}
            onClick={paused ? onResume : onRetry}
            disabled={disabled}
            data-upload-card-continue={paused || undefined}
            data-upload-card-retry={problem || undefined}
          >
            {paused ? panel.resume : panel.retry}
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onCancel}
          aria-label={removeOnly ? `${panel.remove} ${upload.name}` : copy.cancelUploadOf(upload.name)}
          title={removeOnly ? panel.remove : copy.cancelUpload}
          className="text-muted-foreground"
        >
          <X />
        </Button>
      </div>
      {stopped && reselectCenter ? <StoppedActions upload={upload} center={reselectCenter} /> : null}
      <div
        role="progressbar"
        aria-label={upload.name}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(fraction * 100)}
        className="absolute inset-x-0 bottom-0 h-0.5 bg-border"
      >
        <div
          className={cn('h-full transition-[width]', held ? 'bg-warning' : 'bg-primary')}
          style={{ width: percent }}
        />
      </div>
    </section>
  )
}

export function ComposerCards({
  cards,
  uploads = [],
  onRemove,
  onCancelUpload,
  onResumeUpload,
  onRetryUpload,
  center = localCenter,
}: {
  cards: HandoffDraft[]
  uploads?: UploadDraft[]
  onRemove: (card: HandoffDraft) => void
  onCancelUpload?: (key: string) => void
  onResumeUpload?: (key: string) => void
  onRetryUpload?: (key: string) => void
  center?: UploadCenter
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
    <div className="flex cursor-auto flex-col gap-1.5 px-2.5 pt-2.5" data-composer-cards data-composer-select>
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
        className={cn('flex flex-col gap-1.5', count > 1 && 'max-h-[min(12rem,21dvh)] overflow-y-auto')}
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
          <li key={`${upload.batchId}:${upload.key}`} className="min-w-0">
            <UploadingCard
              upload={upload}
              reselectCenter={center}
              onCancel={() => onCancelUpload?.(upload.key)}
              onResume={() => onResumeUpload?.(upload.key)}
              onRetry={() => onRetryUpload?.(upload.key)}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}
