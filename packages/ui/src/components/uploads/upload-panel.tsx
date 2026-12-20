import type { UploadBatchSummary, UploadSession } from '@dfs/contracts'
import {
  ArrowUp,
  ChevronRight,
  CircleCheck,
  CloudUpload,
  FileUp,
  FolderUp,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { uploadsPanelCopy } from '../../copy/components/uploads'
import { useCopy } from '../../lib/language'
import { type PickedFile, pickedFromInput } from '../../lib/pick-files'
import {
  batchTarget,
  type LocalItem,
  type UploadCenter,
  type UploadSnapshot,
  unfinishedOf,
  uploadPhase,
} from '../../lib/upload-center'
import {
  formatUploadBytes,
  formatUploadPercent,
  formatUploadSpeed,
  remainingSeconds,
  remainingText,
  type UploadBatchView,
  type UploadTotals,
  uploadTotals,
} from '../../lib/upload-format'
import { cn } from '../../lib/utils'
import { StatusMark } from '../status-mark'
import { Button } from '../ui/button'
import { Progress, ProgressIndicator, ProgressTrack } from '../ui/progress'
import { Tooltip, TooltipPopup, TooltipTrigger } from '../ui/tooltip'

export function useUploadSnapshot(center: UploadCenter) {
  return useSyncExternalStore(center.subscribe, center.snapshot, center.snapshot)
}

function Bar({
  value,
  tone = 'primary',
  label,
}: {
  value: number
  tone?: 'primary' | 'warning' | 'failed'
  label: string
}) {
  const percent = Math.round(Math.max(0, Math.min(1, value)) * 100)
  return (
    <Progress value={percent} aria-label={label}>
      <ProgressTrack className="h-1">
        <ProgressIndicator
          className={tone === 'warning' ? 'bg-warning' : tone === 'failed' ? 'bg-destructive' : 'bg-primary'}
        />
      </ProgressTrack>
    </Progress>
  )
}

function Act({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button size="icon-xs" variant="ghost" aria-label={label} onClick={onClick} data-upload-act={label} />}
      >
        {children}
      </TooltipTrigger>
      <TooltipPopup>{label}</TooltipPopup>
    </Tooltip>
  )
}

export interface UploadPanelLabels {
  deviceName: (id: string) => string | null
  threadTitle?: (key: string) => string | null
}

function batchLabel(target: ReturnType<typeof batchTarget>, labels: UploadPanelLabels, copy: PanelCopy) {
  if (!target || target.kind === 'library') return copy.toLibrary
  if (target.kind === 'pick') return copy.toPick
  const title = labels.threadTitle?.(target.threadKey) ?? target.title
  return title ? copy.toThread(title) : copy.toNewThread
}

type PanelCopy = (typeof uploadsPanelCopy)['zh']

function itemText(
  phase: ReturnType<typeof uploadPhase>,
  item: UploadSession,
  local: LocalItem | undefined,
  copy: PanelCopy,
) {
  switch (phase) {
    case 'reading':
      return copy.reading
    case 'sending':
      return copy.uploading(formatUploadPercent(local ? local.sent / local.size : 0))
    case 'waiting':
    case 'retrying':
      return local?.error ?? copy.waiting
    case 'paused':
      return copy.paused
    case 'finishing':
      return copy.verifying
    case 'done':
      return item.duplicate ? copy.duplicate : copy.done
    case 'failed':
      return item.expired ? copy.expired : copy.failed(local?.error ?? item.error ?? copy.unknownReason)
    default:
      return copy.waiting
  }
}

function UploadName({ name }: { name: string }) {
  const tail = name.match(/[^/]{4}\.[^./]{1,8}$/u)?.[0]
  if (!tail || tail === name)
    return (
      <span className="min-w-0 flex-1 truncate" title={name}>
        {name}
      </span>
    )
  return (
    <span className="flex min-w-0 flex-1 whitespace-nowrap" title={name}>
      <span className="truncate">{name.slice(0, -tail.length)}</span>
      <span className="max-w-[60%] shrink-0 truncate">{tail}</span>
    </span>
  )
}

function ItemRow({
  batch,
  item,
  local,
  center,
}: {
  batch: UploadBatchSummary
  item: UploadSession
  local?: LocalItem
  center: UploadCenter
}) {
  const copy = useCopy(uploadsPanelCopy)
  const [mismatch, setMismatch] = useState(false)
  const phase = uploadPhase(batch, item, local)
  const sent = phase === 'finishing' ? item.size : (local?.sent ?? item.offset)
  const failed = phase === 'failed'
  const done = phase === 'done'
  const status = itemText(phase, item, local, copy)
  const inline = done ? !item.duplicate : !sent && (phase === 'pending' || phase === 'paused')
  return (
    <li className="flex flex-col gap-1 py-1.5" data-upload-item={item.state}>
      <div className="flex min-h-6 min-w-0 items-center gap-2">
        <UploadName name={item.folderPath ?? item.name} />
        {inline ? <span className="shrink-0 text-muted-foreground text-xs">{status}</span> : null}
        {done ? null : (
          <div className="flex shrink-0 items-center">
            {item.expired ? null : failed && local?.fixes.includes('reselect') ? (
              <Act
                label={copy.reselectFile}
                onClick={() => void center.reselect(item.id).then((result) => setMismatch(result === 'mismatch'))}
              >
                <FileUp />
              </Act>
            ) : failed && local?.fixes.includes('restart') ? (
              <Act label={copy.restartFile} onClick={() => void center.restart(item.id)}>
                <RotateCcw />
              </Act>
            ) : failed ? (
              <Act label={copy.retry} onClick={() => void center.retry({ item: item.id })}>
                <RotateCw />
              </Act>
            ) : phase === 'paused' ? (
              <Act label={copy.resume} onClick={() => void center.resume({ item: item.id })}>
                <Play />
              </Act>
            ) : (
              <Act label={copy.pause} onClick={() => void center.pause({ item: item.id })}>
                <Pause />
              </Act>
            )}
            <Act
              label={item.expired ? copy.remove : copy.cancel}
              onClick={() => item.batchId && void center.cancel({ batchId: item.batchId, itemId: item.id })}
            >
              <X />
            </Act>
          </div>
        )}
      </div>
      {phase === 'sending' ? <Bar value={item.size ? sent / item.size : 0} label={copy.progressOf(item.name)} /> : null}
      {!inline ? (
        <p
          className={cn(
            'flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs tabular-nums',
            failed && 'text-destructive-foreground',
          )}
        >
          <span className="[overflow-wrap:anywhere]">{status}</span>
          {!done && sent > 0 ? (
            <span className="ms-auto">
              {formatUploadBytes(sent)} / {formatUploadBytes(item.size)}
            </span>
          ) : null}
          {phase === 'sending' && local?.speed && batch.speed > 0 ? (
            <span>{formatUploadSpeed(local.speed)}</span>
          ) : null}
        </p>
      ) : null}
      {!done && local?.pageOnly ? <p className="text-muted-foreground text-xs">{copy.pageOnly}</p> : null}
      {mismatch ? <p className="text-destructive-foreground text-xs">{copy.notSameFile}</p> : null}
    </li>
  )
}

function Reselect({
  batch,
  center,
  folder,
  label,
  resumable,
}: {
  batch: UploadBatchSummary
  center: UploadCenter
  folder: boolean
  label: string
  resumable: boolean
}) {
  const copy = useCopy(uploadsPanelCopy)
  const input = useRef<HTMLInputElement>(null)
  const [note, setNote] = useState<string | null>(null)
  const [denied, setDenied] = useState(false)
  const pick = async (files: PickedFile[]) => {
    setNote(copy.matched(await center.resumeWith(batch.id, files)))
  }
  const resume = async () => {
    const outcome = await center.resumeSaved(batch.id)
    if (outcome.ok) setNote(copy.matched(outcome.matched))
    else {
      setDenied(true)
      setNote(copy.resumeFailed)
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={input}
        type="file"
        multiple
        className="hidden"
        {...(folder ? { webkitdirectory: '' } : {})}
        onChange={(event) => {
          const files = pickedFromInput([...(event.currentTarget.files ?? [])])
          event.currentTarget.value = ''
          if (files.length) void pick(files)
        }}
      />
      {resumable && !denied ? (
        <Button size="xs" onClick={() => void resume()} data-upload-resume>
          <Play />
          {copy.continueUpload}
        </Button>
      ) : null}
      <Button size="xs" variant="outline" onClick={() => input.current?.click()} data-upload-reselect>
        <FolderUp />
        {label}
      </Button>
      {note ? <span className="text-muted-foreground text-xs">{note}</span> : null}
    </div>
  )
}

function BatchBlock({
  batch,
  snapshot,
  center,
  labels,
}: {
  batch: UploadBatchView
  snapshot: UploadSnapshot
  center: UploadCenter
  labels: UploadPanelLabels
}) {
  const copy = useCopy(uploadsPanelCopy)
  const target = batchTarget(batch)
  const label = batchLabel(target, labels, copy)
  const name = batch.folder
    ? copy.folderTitle(batch.folder)
    : target
      ? copy.filesTitle(batch.counts.total)
      : copy.legacy
  const [open, setOpen] = useState(false)
  const items = snapshot.items[batch.id]
  const locals = snapshot.localByBatch.get(batch.id) ?? []
  const sending = batch.sendingId ? snapshot.local[batch.sendingId] : undefined
  const stalled =
    sending || batch.verifying || batch.state !== 'active' || batch.awaitingSummary
      ? null
      : locals.find((local) => local.phase === 'retrying' || local.phase === 'waiting')
  const unfinished = unfinishedOf(batch)
  const paused = batch.state === 'paused' || (batch.counts.paused > 0 && !batch.counts.queued)
  const mine = batch.deviceId === snapshot.device
  const pageOnly = unfinished > 0 && !batch.awaitingSummary && locals.some((local) => local.pageOnly)
  const problem = locals.find((local) => local.phase === 'failed' && local.fixes.length > 0)
  const resumable = mine && snapshot.resumable.includes(batch.id)
  const needsFiles =
    unfinished > 0 && (!batch.leased || mine) && locals.length === 0 && !batch.awaitingSummary && !batch.handingOff
  const folder = Boolean(items?.some((item) => item.folderPath))
  const device = labels.deviceName(batch.deviceId)
  const location = mine
    ? device && needsFiles
      ? copy.fromHere(device)
      : null
    : copy.onDevice(device ?? copy.otherDevice)
  const unmatched = snapshot.unmatched[batch.id] ?? []
  useEffect(() => {
    if (needsFiles && !items) void center.loadItems(batch.id)
  }, [needsFiles, items, center, batch.id])
  const toggle = () => {
    if (open) center.forgetItems(batch.id)
    else void center.loadItems(batch.id)
    setOpen(!open)
  }
  const done = batch.state === 'done' && batch.counts.failed === 0 && batch.counts.expired === 0
  return (
    <section className="flex flex-col gap-1.5 border-b py-3 last:border-b-0" data-upload-batch={batch.state}>
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          className="group flex min-h-6 min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-sm text-start text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          onClick={toggle}
          aria-expanded={open}
          title={open ? copy.hideItems : copy.showItems}
        >
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground group-aria-expanded:rotate-90 group-hover:text-foreground"
          />
          <span
            className={cn(
              'min-w-0 font-medium',
              !batch.folder && 'shrink-0',
              open ? '[overflow-wrap:anywhere]' : 'truncate',
            )}
          >
            {name}
          </span>
          <span className={cn('min-w-0 text-muted-foreground text-xs', open ? '[overflow-wrap:anywhere]' : 'truncate')}>
            → {label}
          </span>
        </button>
        {done ? (
          <CircleCheck className="size-4 shrink-0 text-muted-foreground" aria-label={copy.done} />
        ) : (
          <div className="flex shrink-0 items-center">
            {batch.counts.failed > 0 ? (
              <Act label={copy.retryFailed} onClick={() => void center.retry({ batch: batch.id })}>
                <RotateCw />
              </Act>
            ) : null}
            {unfinished > 0 ? (
              batch.state === 'paused' ? (
                <Act label={copy.resume} onClick={() => void center.resume({ batch: batch.id })}>
                  <Play />
                </Act>
              ) : (
                <Act label={copy.pause} onClick={() => void center.pause({ batch: batch.id })}>
                  <Pause />
                </Act>
              )
            ) : null}
            <Act label={copy.cancel} onClick={() => void center.cancel({ batch: batch.id })}>
              <X />
            </Act>
          </div>
        )}
      </div>
      {done ? null : (
        <Bar
          value={batch.bytes.total ? batch.bytes.received / batch.bytes.total : 0}
          tone={paused ? 'warning' : batch.state === 'done' ? 'failed' : 'primary'}
          label={copy.progressOf(name)}
        />
      )}
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs tabular-nums">
        <span className="font-medium text-foreground/80">{copy.count(batch.counts.done, batch.counts.total)}</span>
        {batch.counts.failed ? (
          <span className="inline-flex items-center gap-1 font-medium text-destructive-foreground">
            <StatusMark kind="failed" label={copy.failedCount(batch.counts.failed)} />
            <span aria-hidden="true">{copy.failedCount(batch.counts.failed)}</span>
          </span>
        ) : null}
        {batch.counts.duplicate ? <span>{copy.duplicateCount(batch.counts.duplicate)}</span> : null}
        {paused ? <span className="font-medium text-warning-foreground">{copy.pausedNote}</span> : null}
        {unfinished > 0 ? (
          <span className="ms-auto">
            {formatUploadBytes(batch.bytes.received)} / {formatUploadBytes(batch.bytes.total)}
          </span>
        ) : null}
      </p>
      {location ? <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">{location}</p> : null}
      {batch.counts.expired ? (
        <p className="text-destructive-foreground text-xs" data-upload-expired>
          {copy.expiredCount(batch.counts.expired)}
        </p>
      ) : null}
      {sending ? (
        <p className="flex items-center gap-1.5 text-foreground/80 text-xs">
          <span className="shrink-0">{copy.sending}</span>
          <UploadName name={sending.name} />
          <span className="font-medium text-foreground tabular-nums">
            {formatUploadPercent(sending.size ? sending.sent / sending.size : 0)}
          </span>
        </p>
      ) : null}
      {batch.verifying ? (
        <p className="flex gap-2 text-muted-foreground text-xs">
          <span className="shrink-0">{copy.verifying}</span>
          <span className="truncate">{batch.verifying}</span>
        </p>
      ) : null}
      {stalled ? (
        <p className="text-warning-foreground text-xs [overflow-wrap:anywhere]">
          {copy.itemProblem(stalled.name, stalled.error ?? copy.waiting)}
        </p>
      ) : null}
      {pageOnly ? <p className="text-muted-foreground text-xs">{copy.pageOnly}</p> : null}
      {problem ? (
        <button
          type="button"
          className="truncate text-start text-destructive-foreground text-xs"
          onClick={() => !open && toggle()}
        >
          {copy.itemProblem(problem.name, problem.error ?? copy.unknownReason)}
        </button>
      ) : null}
      {needsFiles && batch.state !== 'paused' ? (
        <div className="flex flex-col gap-1.5 text-xs">
          <p className="text-muted-foreground">
            {!mine
              ? copy.deviceOffline(device ?? '')
              : resumable
                ? `${copy.unfinished(unfinished)} · ${copy.resumeNote}`
                : batch.backend === 'browser'
                  ? `${copy.unfinished(unfinished)} · ${copy.reloadNote}`
                  : copy.unfinished(unfinished)}
          </p>
          <Reselect
            batch={batch}
            center={center}
            folder={folder}
            label={mine ? (folder ? copy.pickFolderAgain : copy.pickFilesAgain) : copy.pickHere}
            resumable={resumable}
          />
        </div>
      ) : null}
      {unmatched.length ? (
        <div className="flex flex-col gap-0.5 text-xs" data-upload-unmatched>
          <p className="text-destructive-foreground">{copy.unmatchedTitle(unmatched.length)}</p>
          <ul className="flex max-h-40 flex-col overflow-y-auto">
            {unmatched.map((item) => (
              <li key={item.id} className="flex min-h-6 min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate" title={item.folderPath ?? item.name}>
                  {item.folderPath ?? item.name}
                </span>
                <Act
                  label={copy.remove}
                  onClick={() => item.batchId && void center.cancel({ batchId: item.batchId, itemId: item.id })}
                >
                  <X />
                </Act>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {open && items ? (
        <ul
          className="mt-1 flex max-h-72 flex-col divide-y divide-border/60 overflow-y-auto rounded-lg bg-muted/40 px-2.5"
          data-upload-items
        >
          {items.map((item) => (
            <ItemRow
              key={item.id}
              batch={batch}
              item={item}
              local={snapshot.local[item.id]?.batchId === batch.id ? snapshot.local[item.id] : undefined}
              center={center}
            />
          ))}
        </ul>
      ) : null}
    </section>
  )
}

export function useUploadBadge(center: UploadCenter) {
  const copy = useCopy(uploadsPanelCopy)
  const snapshot = useUploadSnapshot(center)
  const totals = uploadTotals(snapshot.batches)
  return {
    shown: snapshot.batches.length > 0 || Object.keys(snapshot.local).length > 0,
    text: copy.badge(totals.done, totals.total),
    hint: totals.failed
      ? `${copy.badge(totals.done, totals.total)} · ${copy.failedCount(totals.failed)}`
      : copy.badge(totals.done, totals.total),
    failed: totals.failed > 0,
    active: totals.active,
  }
}

export function UploadProgressLine({ center, onView }: { center: UploadCenter; onView: () => void }) {
  const copy = useCopy(uploadsPanelCopy)
  const snapshot = useUploadSnapshot(center)
  const open = snapshot.batches.filter((batch) => batch.state !== 'done' || batch.counts.failed > 0)
  if (!open.length) return null
  const totals = uploadTotals(open)
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border px-3 py-2 text-sm" data-upload-line>
      <span className="tabular-nums">
        {totals.active ? copy.uploadingLine(totals.done, totals.total) : copy.count(totals.done, totals.total)}
      </span>
      {totals.active && totals.speed > 0 ? (
        <span className="text-muted-foreground text-xs tabular-nums">{formatUploadSpeed(totals.speed)}</span>
      ) : null}
      {!totals.active && totals.paused ? (
        <span className="text-muted-foreground text-xs">{copy.pausedNote}</span>
      ) : null}
      {totals.failed ? (
        <span className="text-destructive-foreground text-xs">{copy.failedCount(totals.failed)}</span>
      ) : null}
      <Button size="xs" variant="ghost" className="ms-auto" onClick={onView} data-upload-view>
        {copy.view}
      </Button>
    </div>
  )
}

function UploadSummaryLine({ totals }: { totals: UploadTotals }) {
  const copy = useCopy(uploadsPanelCopy)
  const seconds = remainingSeconds(totals)
  return (
    <p
      className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs tabular-nums"
      data-upload-totals
    >
      <span className="font-medium text-foreground">{copy.count(totals.done, totals.total)}</span>
      <span>
        {formatUploadBytes(totals.received)} / {formatUploadBytes(totals.bytes)}
      </span>
      {totals.active && totals.speed > 0 ? (
        <span className="ms-auto inline-flex items-center gap-0.5 font-medium text-foreground">
          <ArrowUp aria-hidden="true" className="size-3.5" />
          {formatUploadSpeed(totals.speed)}
        </span>
      ) : null}
      {totals.active && seconds !== null ? <span>{remainingText(seconds)}</span> : null}
      {!totals.active && totals.paused ? <span>{copy.pausedNote}</span> : null}
    </p>
  )
}

export function UploadPanel({ center, labels }: { center: UploadCenter; labels: UploadPanelLabels }) {
  const copy = useCopy(uploadsPanelCopy)
  const snapshot = useUploadSnapshot(center)
  useEffect(() => center.watch(), [center])
  const totals = uploadTotals(snapshot.batches)
  const anyDone = snapshot.batches.some((batch) => batch.state === 'done')
  return (
    <div className="flex min-h-0 flex-col" data-upload-panel>
      <div className="border-b bg-muted/35 px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <h2 className="me-auto flex items-center gap-2 font-semibold text-sm">
            <CloudUpload className="size-4" aria-hidden="true" />
            {copy.title}
          </h2>
          {totals.active ? (
            <Button size="xs" variant="outline" onClick={() => void center.pauseAll()}>
              {copy.pauseAll}
            </Button>
          ) : null}
          {anyDone ? (
            <Button
              size="xs"
              variant="ghost"
              className="-me-2 text-muted-foreground hover:text-foreground"
              onClick={() => void center.clearFinished()}
            >
              {copy.clearDone}
            </Button>
          ) : null}
        </div>
        {snapshot.batches.length ? <UploadSummaryLine totals={totals} /> : null}
      </div>
      {snapshot.cancelWarning ? (
        <p role="alert" className="border-b px-4 py-2 text-destructive-foreground text-sm">
          {snapshot.cancelWarning}
        </p>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto px-4">
        {snapshot.batches.length ? (
          [...snapshot.batches]
            .reverse()
            .map((batch) => (
              <BatchBlock key={batch.id} batch={batch} snapshot={snapshot} center={center} labels={labels} />
            ))
        ) : (
          <p className="py-6 text-center text-muted-foreground text-sm">{copy.empty}</p>
        )}
      </div>
    </div>
  )
}
