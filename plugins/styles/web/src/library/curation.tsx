import { bothOf, copyOf, type LocalizedText, listSeparator, localized } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from '@dfs/ui/components/ui/alert-dialog'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { focusStop, keepFocus, parkedFocus } from '@dfs/ui/lib/keep-focus'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronRight, RotateCcw, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { type FileSide, fetchCuration, type MaterialsResult } from '@/lib/api'
import { useHostModal } from '@/lib/host'
import type {
  CurationEntry,
  CurationKind,
  CurationMention,
  CurationRecord,
  CurationResponse,
  DroppedEntry,
  FileKind,
  MaterialText,
} from '../../../shared/api'
import { RESTORED_BEFORE } from '../../../shared/api'
import { curationCopy } from '../copy/library/curation'
import { ErrorAlert } from './error-alert'
import type { FileSource } from './file-source'
import { Failure, Loading } from './materials'
import { TextDiffView } from './text-diff-view'

const KIND_ORDER: readonly CurationKind[] = ['edit', 'remove', 'add']
const KIND_NAMES: Record<CurationKind, LocalizedText> = {
  edit: bothOf(curationCopy, 'kindEdit'),
  remove: bothOf(curationCopy, 'kindRemove'),
  add: bothOf(curationCopy, 'kindAdd'),
}
const KIND_TONES: Record<CurationKind, string> = {
  edit: 'text-foreground',
  remove: 'text-destructive-foreground',
  add: 'text-success-foreground',
}
const CARRY_NAMES = { kept: bothOf(curationCopy, 'carryKept'), new: bothOf(curationCopy, 'carryNew') } as const

type Kinds = { originals: Map<string, FileKind>; materials: Map<string, FileKind> }

function isText(kind: FileKind | undefined) {
  return kind === 'markdown' || kind === 'text'
}

export function entryTitle(entry: Pick<CurationEntry, 'kind' | 'path' | 'original'>) {
  if (entry.kind === 'edit' && entry.original && entry.path && entry.original !== entry.path)
    return `${entry.original} → ${entry.path}`
  return entry.path ?? entry.original ?? ''
}

export function restoredSummary(record: Pick<CurationRecord, 'entries'>) {
  const count = record.entries.filter((entry) => entry.restored).length
  return count ? copyOf(curationCopy).restoredAgain(count, RESTORED_BEFORE()) : null
}

export function heldSummary(record: Pick<CurationRecord, 'restored'>) {
  if (!record.restored.length) return null
  return copyOf(curationCopy).restoredByOwner(record.restored.map((file) => file.path).join(listSeparator()))
}

function RestoredBadge() {
  return (
    <Badge variant="warning" data-curation-restored>
      {RESTORED_BEFORE()}
    </Badge>
  )
}

export function revertSummary(entry: CurationEntry) {
  if (entry.kind === 'remove') return copyOf(curationCopy).putBack(entry.original)
  if (entry.kind === 'add') return copyOf(curationCopy).takeOut(entry.path)
  if (entry.original !== entry.path) return copyOf(curationCopy).swapBack(entry.path, entry.original)
  return copyOf(curationCopy).revertTo(entry.path)
}

function mentionText(sections: readonly string[], sectionName: (id: string) => string) {
  return copyOf(curationCopy).mentioned(sections.map(sectionName).join(listSeparator()))
}

function useKinds(originals: FileSource, materials: FileSource) {
  const [kinds, setKinds] = useState<Kinds | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    const map = (result: MaterialsResult) =>
      new Map(result.ok ? result.files.map((file) => [file.path, file.kind] as const) : [])
    Promise.all([originals.list(controller.signal), materials.list(controller.signal)])
      .then(([before, after]) => setKinds({ originals: map(before), materials: map(after) }))
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') setKinds({ originals: new Map(), materials: new Map() })
      })
    return () => controller.abort()
  }, [originals, materials])
  return kinds
}

function EntryDiff({
  originals,
  materials,
  entry,
}: {
  originals: FileSource
  materials: FileSource
  entry: CurationEntry
}) {
  const copy = useCopy(curationCopy)

  const [texts, setTexts] = useState<[MaterialText, MaterialText] | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      originals.text(entry.original ?? '', controller.signal),
      materials.text(entry.path ?? '', controller.signal),
    ])
      .then(setTexts)
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') {
          const failed: MaterialText = { ok: false, error: caught.message }
          setTexts([failed, failed])
        }
      })
    return () => controller.abort()
  }, [originals, materials, entry.original, entry.path])
  if (!texts) return <Loading />
  const [before, after] = texts
  if (!before.ok) return <Failure title={copy.originalFailed} error={before.error} />
  if (!after.ok) return <Failure title={copy.materialFailed} error={after.error} />
  return (
    <>
      <TextDiffView before={before.text} after={after.text} mono />
      {before.truncated || after.truncated ? <p className="text-muted-foreground text-xs">{copy.firstTwoMb}</p> : null}
    </>
  )
}

function ShowLink({
  side,
  path,
  onShow,
}: {
  side: FileSide
  path: string
  onShow: (side: FileSide, path: string) => void
}) {
  const copy = useCopy(curationCopy)

  return (
    <Button size="xs" variant="ghost" className="shrink-0" onClick={() => onShow(side, path)} data-curation-show={side}>
      {side === 'originals' ? copy.viewOriginal : copy.viewMaterial}
    </Button>
  )
}

function RevertButton({ reason, onRevert }: { reason: string | null; onRevert: () => void }) {
  const copy = useCopy(curationCopy)

  const button = (
    <Button size="xs" variant="outline" disabled={reason !== null} onClick={onRevert} data-curation-revert>
      <RotateCcw />
      {copy.restore}
    </Button>
  )
  if (!reason) return button
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex shrink-0" />}>{button}</TooltipTrigger>
      <TooltipPopup>{reason}</TooltipPopup>
    </Tooltip>
  )
}

function EntryRow({
  entry,
  kinds,
  mention,
  originals,
  materials,
  sectionName,
  showCarry,
  revertReason,
  onShow,
  onRevert,
  compact = false,
}: {
  entry: CurationEntry
  kinds: Kinds | null
  mention: CurationMention | undefined
  originals: FileSource
  materials: FileSource
  sectionName: (id: string) => string
  showCarry: boolean
  revertReason: string | null | undefined
  onShow: (side: FileSide, path: string) => void
  onRevert?: (entry: CurationEntry) => void
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const diffable =
    entry.kind === 'edit' &&
    entry.original &&
    entry.path &&
    isText(kinds?.originals.get(entry.original)) &&
    isText(kinds?.materials.get(entry.path))
  const title = entryTitle(entry)
  return (
    <li
      className={cn(
        'flex min-w-0 flex-col gap-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring',
        compact ? 'rounded-md py-1' : 'rounded-lg border p-3',
      )}
      {...focusStop}
      data-curation-entry={entry.kind}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1.5">
        {diffable ? (
          <button
            type="button"
            className={cn(
              'flex min-w-0 flex-1 basis-48 cursor-pointer items-center gap-1 text-left text-sm hover:underline',
              !compact && 'font-medium',
            )}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
            data-curation-diff-toggle={entry.path}
          >
            <ChevronRight
              className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')}
            />
            <span className="min-w-0 wrap-anywhere">{title}</span>
          </button>
        ) : (
          <span className={cn('min-w-0 flex-1 basis-48 text-sm wrap-anywhere', !compact && 'font-medium')}>
            {title}
          </span>
        )}
        {showCarry && entry.carry ? (
          <Badge variant={entry.carry === 'kept' ? 'secondary' : 'info'} data-curation-carry={entry.carry}>
            {localized(CARRY_NAMES[entry.carry])}
          </Badge>
        ) : null}
        {entry.restored && !compact ? <RestoredBadge /> : null}
        <div className="flex shrink-0 items-center gap-1">
          {entry.original ? <ShowLink side="originals" path={entry.original} onShow={onShow} /> : null}
          {entry.path ? <ShowLink side="materials" path={entry.path} onShow={onShow} /> : null}
          {onRevert && revertReason !== undefined ? (
            <RevertButton reason={revertReason} onRevert={() => onRevert(entry)} />
          ) : null}
        </div>
      </div>
      {compact ? null : (
        <p className="max-w-3xl text-muted-foreground text-sm wrap-anywhere" data-curation-reason>
          {entry.reason}
        </p>
      )}
      {mention ? (
        <p
          className="flex max-w-3xl items-start gap-1.5 text-sm text-warning-foreground"
          data-curation-mention={entry.id}
        >
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          {mentionText(mention.sections, sectionName)}
        </p>
      ) : null}
      {open && diffable ? <EntryDiff originals={originals} materials={materials} entry={entry} /> : null}
    </li>
  )
}

type EntryGroup = { key: string; entries: CurationEntry[] }

export function groupEntries(entries: readonly CurationEntry[]): EntryGroup[] {
  const groups: EntryGroup[] = []
  for (const entry of entries) {
    const key = `${entry.kind}:${entry.carry ?? ''}:${entry.restored ? 'restored' : ''}:${entry.reason}`
    const last = groups.at(-1)
    if (last && last.key === key) last.entries.push(entry)
    else groups.push({ key, entries: [entry] })
  }
  return groups
}

export function groupTitle(entries: readonly CurationEntry[]) {
  const paths = entries.map(entryTitle)
  const folders = paths.map((path) => path.split('/').slice(0, -1))
  const common: string[] = []
  for (const [index, part] of (folders[0] ?? []).entries()) {
    if (folders.every((folder) => folder[index] === part)) common.push(part)
    else break
  }
  if (common.length) return copyOf(curationCopy).filesUnder(common.join('/'), entries.length)
  const names = paths.slice(0, 3).join(listSeparator())
  return `${names}${entries.length > 3 ? copyOf(curationCopy).andMore(entries.length) : ''}`
}

function GroupRow({
  entries,
  mentions,
  showCarry,
  ...row
}: {
  entries: readonly CurationEntry[]
  mentions: readonly CurationMention[]
  kinds: Kinds | null
  originals: FileSource
  materials: FileSource
  sectionName: (id: string) => string
  showCarry: boolean
  revertReason: string | null | undefined
  onShow: (side: FileSide, path: string) => void
  onRevert?: (entry: CurationEntry) => void
}) {
  const [open, setOpen] = useState(false)
  const first = entries[0]
  if (!first) return null
  const named = [
    ...new Set(entries.flatMap((entry) => mentions.find((item) => item.entry === entry.id)?.sections ?? [])),
  ]
  return (
    <li className="flex min-w-0 flex-col gap-1.5 rounded-lg border p-3" data-curation-group={entries.length}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1.5">
        <button
          type="button"
          className="flex min-w-0 flex-1 basis-48 cursor-pointer items-center gap-1 text-left font-medium text-sm hover:underline"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          data-curation-group-toggle
        >
          <ChevronRight
            className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')}
          />
          <span className="min-w-0 wrap-anywhere">{groupTitle(entries)}</span>
        </button>
        {showCarry && first.carry ? (
          <Badge variant={first.carry === 'kept' ? 'secondary' : 'info'} data-curation-carry={first.carry}>
            {localized(CARRY_NAMES[first.carry])}
          </Badge>
        ) : null}
        {first.restored ? <RestoredBadge /> : null}
      </div>
      <p className="max-w-3xl text-muted-foreground text-sm wrap-anywhere" data-curation-reason>
        {first.reason}
      </p>
      {named.length ? (
        <p className="flex max-w-3xl items-start gap-1.5 text-sm text-warning-foreground" data-curation-mention>
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          {mentionText(named, row.sectionName)}
        </p>
      ) : null}
      {open ? (
        <ul className="m-0 flex list-none flex-col border-t p-0 pt-1.5">
          {entries.map((entry) => (
            <EntryRow key={entry.id} entry={entry} mention={undefined} showCarry={false} compact {...row} />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

function DroppedRow({ entry }: { entry: DroppedEntry }) {
  const copy = useCopy(curationCopy)

  return (
    <li className="flex min-w-0 flex-col gap-1 rounded-lg border border-dashed p-3" data-curation-dropped={entry.kind}>
      <p className="min-w-0 text-sm wrap-anywhere">
        <span className={KIND_TONES[entry.kind]}>
          {copy.lastTime}
          {localized(KIND_NAMES[entry.kind])}
        </span>{' '}
        {entryTitle(entry)}
      </p>
      <p className="max-w-3xl text-muted-foreground text-sm wrap-anywhere">
        {copy.lastTimeColon}
        {entry.reason}
      </p>
      {entry.why ? (
        <p className="max-w-3xl text-sm wrap-anywhere">
          {copy.droppedColon}
          {entry.why}
        </p>
      ) : null}
    </li>
  )
}

export function carrySummary(record: CurationRecord) {
  const kept = record.entries.filter((entry) => entry.carry === 'kept').length
  const added = record.entries.filter((entry) => entry.carry === 'new').length
  return copyOf(curationCopy).redone(record.base, kept, added, record.dropped.length)
}

export function CurationList({
  record,
  mentions,
  originals,
  materials,
  sectionName,
  revertReason,
  onShow,
  onRevert,
}: {
  record: CurationRecord
  mentions: readonly CurationMention[]
  originals: FileSource
  materials: FileSource
  sectionName: (id: string) => string
  revertReason?: string | null
  onShow: (side: FileSide, path: string) => void
  onRevert?: (entry: CurationEntry) => void
}) {
  const copy = useCopy(curationCopy)

  const kinds = useKinds(originals, materials)
  const held = heldSummary(record)
  if (!record.entries.length && !record.dropped.length)
    return (
      <div className="flex min-w-0 max-w-3xl flex-col gap-2">
        <p className="text-muted-foreground text-sm" data-curation-empty>
          {copy.noRecord}
        </p>
        {held ? (
          <p className="text-muted-foreground text-sm wrap-anywhere" data-curation-held>
            {held}
          </p>
        ) : null}
      </div>
    )
  const showCarry = record.base !== null
  const restored = restoredSummary(record)
  return (
    <div className="flex min-w-0 flex-col gap-5" data-curation={record.entries.length}>
      {showCarry || restored || held ? (
        <div className="flex min-w-0 max-w-3xl flex-col gap-1.5">
          {showCarry ? (
            <p className="text-muted-foreground text-sm" data-curation-carry-summary>
              {carrySummary(record)}
            </p>
          ) : null}
          {restored ? (
            <p
              className="flex items-start gap-1.5 text-sm text-warning-foreground wrap-anywhere"
              data-curation-restored-summary
            >
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              {restored}
            </p>
          ) : null}
          {held ? (
            <p className="text-muted-foreground text-sm wrap-anywhere" data-curation-held>
              {held}
            </p>
          ) : null}
        </div>
      ) : null}
      {KIND_ORDER.map((kind) => {
        const entries = record.entries.filter((entry) => entry.kind === kind)
        if (!entries.length) return null
        return (
          <section key={kind} className="flex min-w-0 flex-col gap-2" data-curation-kind={kind}>
            <h3 className={cn('font-medium text-sm', KIND_TONES[kind])}>
              {copy.kindCount(localized(KIND_NAMES[kind]), entries.length)}
            </h3>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {groupEntries(entries).map((group) =>
                group.entries.length > 1 ? (
                  <GroupRow
                    key={group.entries[0]?.id}
                    entries={group.entries}
                    mentions={mentions}
                    kinds={kinds}
                    originals={originals}
                    materials={materials}
                    sectionName={sectionName}
                    showCarry={showCarry}
                    revertReason={revertReason}
                    onShow={onShow}
                    onRevert={onRevert}
                  />
                ) : (
                  group.entries.map((entry) => (
                    <EntryRow
                      key={entry.id}
                      entry={entry}
                      kinds={kinds}
                      mention={mentions.find((item) => item.entry === entry.id)}
                      originals={originals}
                      materials={materials}
                      sectionName={sectionName}
                      showCarry={showCarry}
                      revertReason={revertReason}
                      onShow={onShow}
                      onRevert={onRevert}
                    />
                  ))
                ),
              )}
            </ul>
          </section>
        )
      })}
      {record.dropped.length ? (
        <section className="flex min-w-0 flex-col gap-2" data-curation-kind="dropped">
          <h3 className="font-medium text-muted-foreground text-sm">
            {copy.kindCount(copy.dropped, record.dropped.length)}
          </h3>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {record.dropped.map((entry) => (
              <DroppedRow key={`${entry.kind}:${entry.path ?? entry.original}`} entry={entry} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  )
}

export function RevertDialog({
  entry,
  mention,
  latest,
  sectionName,
  busy,
  error,
  onOpenChange,
  onConfirm,
}: {
  entry: CurationEntry | null
  mention: CurationMention | undefined
  latest: number
  sectionName: (id: string) => string
  busy: boolean
  error: string | null
  onOpenChange: (open: boolean) => void
  onConfirm: (entry: CurationEntry) => void
}) {
  const copy = useCopy(curationCopy)

  const open = entry !== null
  useHostModal(open, (reason) => {
    if (reason === 'escape' && !busy) onOpenChange(false)
  })
  return (
    <AlertDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <AlertDialogPopup finalFocus={parkedFocus} data-revert-dialog={entry?.id}>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7">{copy.restoreTitle}</AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">
            {entry ? revertSummary(entry) : null}
            {copy.saveAs(latest + 1)}
          </AlertDialogDescription>
          {mention ? (
            <p className="flex items-start gap-1.5 text-left text-sm text-warning-foreground" data-revert-mention>
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              {mentionText(mention.sections, sectionName)}
              {copy.checkUsage}
            </p>
          ) : null}
          <ErrorAlert text={error} />
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{copy.cancel}</AlertDialogClose>
          <BusyButton loading={busy} onClick={() => entry && onConfirm(entry)} data-confirm-revert>
            {copy.restoreAction}
          </BusyButton>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}

export function StyleCuration({
  styleId,
  version,
  originals,
  materials,
  sectionName,
  revertReason,
  onShow,
  onRevert,
}: {
  styleId: string
  version: number
  originals: FileSource
  materials: FileSource
  sectionName: (id: string) => string
  revertReason: string | null
  onShow: (side: FileSide, path: string) => void
  onRevert: (entry: CurationEntry, mention: CurationMention | undefined) => void
}) {
  const copy = useCopy(curationCopy)

  const [loaded, setLoaded] = useState<{ key: string; body: CurationResponse } | null>(null)
  const key = `${styleId}:${version}`
  useEffect(() => {
    const controller = new AbortController()
    fetchCuration(styleId, controller.signal)
      .then((body) => setLoaded({ key: `${styleId}:${version}`, body }))
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError')
          setLoaded({ key: `${styleId}:${version}`, body: { ok: false, error: caught.message } })
      })
    return () => controller.abort()
  }, [styleId, version])
  if (!loaded) return <Loading />
  const body = loaded.body
  if (!body.ok) return <Failure title={copy.recordFailed} error={body.error} />
  return (
    <div ref={keepFocus} tabIndex={-1} className={cn('outline-none', loaded.key !== key && 'opacity-64')}>
      <CurationList
        record={body.record}
        mentions={body.mentions}
        originals={originals}
        materials={materials}
        sectionName={sectionName}
        revertReason={revertReason}
        onShow={onShow}
        onRevert={(entry) =>
          onRevert(
            entry,
            body.mentions.find((item) => item.entry === entry.id),
          )
        }
      />
    </div>
  )
}
