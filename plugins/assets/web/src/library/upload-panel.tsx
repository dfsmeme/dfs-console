import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import { CircleAlert, CircleCheck, Pause, Play, RotateCw, Upload, X } from 'lucide-react'
import { useRef } from 'react'
import { ErrorText } from '@/components/error-text'
import { IconAction } from '@/components/icon-action'
import { ProgressLine, type ProgressTone } from '@/components/progress-line'
import { TITLE_BAR, TITLE_BAR_TITLE } from '@/components/title-bar'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardHeader, CardTitle } from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { abandonUpload } from '@/lib/api'
import { formatBytes, formatPercent, formatSpeed } from '@/lib/format'
import { STORAGE_MOVING, type UploadItem, uploadFraction, uploadQueue } from '@/lib/uploads'
import { cn } from '@/lib/utils'
import type { UploadSession } from '../../../shared/api'
import { uploadPanelCopy } from '../copy/library/upload-panel'
import { useCopy } from '../lib/language'

const STATE_TEXT: Record<UploadItem['state'], LocalizedText> = {
  queued: bothOf(uploadPanelCopy, 'waiting'),
  uploading: bothOf(uploadPanelCopy, 'uploading'),
  paused: bothOf(uploadPanelCopy, 'paused'),
  retrying: bothOf(uploadPanelCopy, 'offline'),
  waiting: STORAGE_MOVING(),
  finishing: bothOf(uploadPanelCopy, 'verifying'),
  done: bothOf(uploadPanelCopy, 'done'),
  failed: bothOf(uploadPanelCopy, 'failed'),
}

function itemText(item: UploadItem) {
  if (item.state === 'done') return item.duplicate ? copyOf(uploadPanelCopy).duplicate : localized(STATE_TEXT.done)
  if (item.state === 'failed')
    return copyOf(uploadPanelCopy).failedWith(
      localized(STATE_TEXT.failed),
      item.error ?? copyOf(uploadPanelCopy).unknownReason,
    )
  return localized(STATE_TEXT[item.state])
}

function itemTone(item: UploadItem): ProgressTone {
  if (item.state === 'done') return 'success'
  if (item.state === 'failed' || item.state === 'retrying' || item.state === 'waiting') return 'warning'
  return 'primary'
}

function UploadRow({ item, openLabel, onOpen }: { item: UploadItem; openLabel: string; onOpen: (id: string) => void }) {
  const copy = useCopy(uploadPanelCopy)

  const fraction = uploadFraction(item)
  const active = item.state === 'uploading' || item.state === 'finishing'
  const done = item.state === 'done'
  return (
    <li className="flex flex-col gap-1.5 py-2" data-upload={item.state}>
      <div className="flex min-h-7 min-w-0 items-center gap-2">
        {done ? <CircleCheck className="size-4 shrink-0 text-success" aria-hidden="true" /> : null}
        <span className="min-w-0 flex-1 truncate text-sm" title={item.folderPath ?? item.name}>
          {item.folderPath ?? item.name}
        </span>
        {done ? (
          item.assetId ? (
            <Button size="xs" variant="outline" onClick={() => item.assetId && onOpen(item.assetId)} data-upload-open>
              {openLabel}
            </Button>
          ) : null
        ) : (
          <div className="flex shrink-0 items-center gap-0.5">
            {item.state === 'paused' || item.state === 'failed' ? (
              <IconAction label={copy.resume} size="icon-xs" onClick={() => uploadQueue.resume(item.key)}>
                {item.state === 'failed' ? <RotateCw /> : <Play />}
              </IconAction>
            ) : (
              <IconAction label={copy.pause} size="icon-xs" onClick={() => uploadQueue.pause(item.key)}>
                <Pause />
              </IconAction>
            )}
            <IconAction label={copy.cancel} size="icon-xs" onClick={() => void uploadQueue.cancel(item.key)}>
              <X />
            </IconAction>
          </div>
        )}
      </div>
      {done ? null : <ProgressLine value={fraction} tone={itemTone(item)} label={copy.progressOf(item.name)} />}
      <p className={cn('flex flex-wrap gap-x-2 text-muted-foreground text-xs tabular-nums', done && 'ps-6')}>
        <span
          className={cn(
            item.state === 'failed' && 'text-destructive-foreground',
            (item.state === 'waiting' || item.state === 'retrying') && 'text-warning-foreground',
          )}
        >
          <ErrorText text={localized(itemText(item))} />
        </span>
        {done ? null : (
          <span>
            {formatBytes(item.sent)} / {formatBytes(item.size)} · {formatPercent(fraction)}
          </span>
        )}
        {active && item.speed ? <span>{formatSpeed(item.speed)}</span> : null}
      </p>
    </li>
  )
}

function PendingRow({ session, onResumed }: { session: UploadSession; onResumed: () => void }) {
  const copy = useCopy(uploadPanelCopy)

  const input = useRef<HTMLInputElement>(null)
  return (
    <li className="flex flex-col gap-1.5 py-2.5" data-pending-upload={session.id}>
      <div className="flex min-h-7 min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm" title={session.folderPath ?? session.name}>
          {session.folderPath ?? session.name}
        </span>
        <input
          ref={input}
          type="file"
          className="hidden"
          onChange={(event) => {
            const files = [...(event.currentTarget.files ?? [])]
            event.currentTarget.value = ''
            if (files.length) {
              uploadQueue.add(
                files.map((file) => ({ file, folderPath: session.folderPath })),
                session.projectId,
              )
              onResumed()
            }
          }}
        />
        <Button size="xs" variant="outline" onClick={() => input.current?.click()}>
          {copy.pickToResume}
        </Button>
        <IconAction label={copy.discard} size="icon-xs" onClick={() => void abandonUpload(session.id).then(onResumed)}>
          <X />
        </IconAction>
      </div>
      <ProgressLine
        value={session.size ? session.offset / session.size : 0}
        tone="warning"
        label={copy.lastPosition(session.name)}
      />
      <p className="text-muted-foreground text-xs tabular-nums">
        {copy.uploaded} {formatBytes(session.offset)} / {formatBytes(session.size)}
      </p>
    </li>
  )
}

export function UploadPanel({
  items,
  pending,
  openLabel = copyOf(uploadPanelCopy).view,
  onOpen,
  onPendingChanged,
}: {
  items: UploadItem[]
  pending: UploadSession[]
  openLabel?: string
  onOpen: (id: string) => void
  onPendingChanged: () => void
}) {
  const copy = useCopy(uploadPanelCopy)

  const localSessions = new Set(items.map((item) => item.sessionId))
  const leftovers = pending.filter((session) => !localSessions.has(session.id))
  if (!items.length && !leftovers.length) return null
  const finished = items.filter((item) => item.state === 'done').length
  const running = items.filter((item) => item.state !== 'done' && item.state !== 'failed').length
  return (
    <Card
      render={<section />}
      className="gap-0 overflow-hidden rounded-xl before:rounded-[calc(var(--radius-xl)-1px)]"
      aria-label={copy.upload}
      data-upload-panel
    >
      <CardHeader className={TITLE_BAR}>
        <CardTitle className={cn(TITLE_BAR_TITLE, 'min-w-0 flex-1')}>
          {running ? (
            <Upload className="size-3.5 text-muted-foreground" aria-hidden="true" />
          ) : items.length ? (
            <CircleCheck className="size-3.5 text-success" aria-hidden="true" />
          ) : (
            <CircleAlert className="size-3.5 text-warning" aria-hidden="true" />
          )}
          {running ? copy.uploadingCount(running) : items.length ? copy.upload : copy.unfinished}
          {finished ? <span className="font-normal text-muted-foreground">{copy.uploadedCount(finished)}</span> : null}
        </CardTitle>
        {finished ? (
          <CardAction className="self-center">
            <Button size="xs" variant="ghost" onClick={() => uploadQueue.dismissFinished()}>
              {copy.clearDone}
            </Button>
          </CardAction>
        ) : null}
      </CardHeader>
      <ScrollArea className="[&>[data-slot=scroll-area-viewport]]:max-h-60" scrollFade>
        <ul className="m-0 list-none divide-y px-3 py-0">
          {items.map((item) => (
            <UploadRow key={item.key} item={item} openLabel={openLabel} onOpen={onOpen} />
          ))}
          {leftovers.map((session) => (
            <PendingRow key={session.id} session={session} onResumed={onPendingChanged} />
          ))}
        </ul>
      </ScrollArea>
    </Card>
  )
}
