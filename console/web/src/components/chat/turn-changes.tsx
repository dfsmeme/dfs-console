import { bothOf, comma, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { PathText } from '@dfs/ui/components/path-text'
import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Card } from '@dfs/ui/components/ui/card'
import { Checkbox } from '@dfs/ui/components/ui/checkbox'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@dfs/ui/components/ui/collapsible'
import { Label } from '@dfs/ui/components/ui/label'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { cn } from '@dfs/ui/lib/utils'
import {
  Blocks,
  ChevronRight,
  FileMinus,
  FilePlus,
  FileSymlink,
  FileText,
  type LucideIcon,
  TriangleAlert,
  Undo2,
} from 'lucide-react'
import { memo, useEffect, useState } from 'react'
import { api } from '@/lib/api'
import { undoBlocker } from '@/lib/chat-menu'
import type { TimelineEntry } from '@/lib/thread-state'
import { filesText, shortSummary, turnHeadline } from '@/lib/turn-summary'
import type {
  PluginTurnChange,
  TurnFile,
  TurnFileStatus,
  TurnPatch,
  UndoConfirm,
  UndoConflict,
  UndoResponse,
} from '../../../../shared/api'
import { turnChangesCopy } from '../../copy/components/chat/turn-changes'
import { useCopy } from '../../lib/language'
import { CHAT_MENU_ROW, useChatMenu } from './chat-menu'
import { DiffBlock } from './diff-block'
import { DiffStatLabel } from './diff-stat-label'

type ChangesEntry = Extract<TimelineEntry, { kind: 'changes' }>

const STATUS_LABELS: Record<TurnFileStatus, { label: LocalizedText; className: string; icon: LucideIcon }> = {
  added: { label: bothOf(turnChangesCopy, 'added'), className: 'text-success-foreground', icon: FilePlus },
  modified: { label: bothOf(turnChangesCopy, 'modified'), className: 'text-muted-foreground/75', icon: FileText },
  deleted: { label: bothOf(turnChangesCopy, 'deleted'), className: 'text-destructive-foreground', icon: FileMinus },
  renamed: { label: bothOf(turnChangesCopy, 'renamed'), className: 'text-info-foreground', icon: FileSymlink },
}

const OWNER_EDITS_SHOWN = 3
const UNCERTAIN_LABEL = (): string => copyOf(turnChangesCopy).uncertain

function patchBody(patch: string) {
  const lines = patch.split('\n')
  const start = lines.findIndex((line) => line.startsWith('@@'))
  return (start < 0 ? lines : lines.slice(start)).join('\n').trimEnd()
}

function FilePatch({
  turnId,
  file,
  muted,
  uncertain,
}: {
  turnId: string
  file: TurnFile
  muted: boolean
  uncertain: boolean
}) {
  const copy = useCopy(turnChangesCopy)

  const [state, setState] = useState<{ patch: TurnPatch | null; error: string | null; loading: boolean }>({
    patch: null,
    error: null,
    loading: false,
  })
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (muted) setOpen(false)
  }, [muted])
  const toggle = (next: boolean) => {
    setOpen(next)
    if (!next || state.patch || state.loading) return
    setState({ patch: null, error: null, loading: true })
    api<TurnPatch>(`/api/turns/${encodeURIComponent(turnId)}/diff?path=${encodeURIComponent(file.path)}`)
      .then((patch) => setState({ patch, error: null, loading: false }))
      .catch((error: Error) => setState({ patch: null, error: error.message, loading: false }))
  }
  const status = STATUS_LABELS[file.status]
  const StatusIcon = status.icon
  const menu = useChatMenu({ kind: 'changed-file', path: file.path, open, toggle: () => toggle(!open) })
  return (
    <Collapsible render={<li />} open={open} onOpenChange={toggle} className="flex min-w-0 flex-col">
      <CollapsibleTrigger
        {...menu}
        title={`${localized(status.label)} ${file.path}`}
        className={cn(
          'group flex h-7 min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
          CHAT_MENU_ROW,
        )}
      >
        <ChevronRight
          className={cn('size-3 shrink-0 text-muted-foreground/70 transition-transform', open && 'rotate-90')}
        />
        <StatusIcon className={cn('size-3.5 shrink-0', status.className)} aria-label={localized(status.label)} />
        <span
          className={cn(
            'min-w-0 flex-1 truncate font-mono text-foreground/85 text-xs group-hover:text-foreground',
            muted && 'line-through',
          )}
        >
          {file.previousPath ? `${file.previousPath} → ${file.path}` : file.path}
        </span>
        {uncertain ? (
          <Badge variant="warning" size="sm" data-turn-uncertain>
            {UNCERTAIN_LABEL()}
          </Badge>
        ) : null}
        {file.additions === null || file.deletions === null ? (
          <span className="shrink-0 text-muted-foreground text-xs">{copy.binary}</span>
        ) : (
          <DiffStatLabel
            additions={file.additions}
            deletions={file.deletions}
            layout="inline"
            className="shrink-0 text-xs"
          />
        )}
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="pt-1 pb-1.5 pl-5">
          {state.loading ? (
            <Spinner className="size-3.5 text-muted-foreground" />
          ) : state.error ? (
            <span className="text-destructive-foreground text-xs">
              <ErrorText text={state.error} />
            </span>
          ) : state.patch?.binary ? (
            <span className="text-muted-foreground text-xs">{copy.binaryNoText}</span>
          ) : state.patch ? (
            <>
              <DiffBlock diff={patchBody(state.patch.patch) || copy.metaOnly} title={file.path} />
              {state.patch.truncated ? <span className="text-muted-foreground text-xs">{copy.truncated}</span> : null}
            </>
          ) : null}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  )
}

function ConflictList({ conflicts, onClose }: { conflicts: UndoConflict[]; onClose: () => void }) {
  const copy = useCopy(turnChangesCopy)

  return (
    <Alert variant="warning" aria-label={copy.cantUndo} className="px-3 py-2.5 text-xs">
      <TriangleAlert />
      <AlertTitle className="leading-relaxed">{copy.cantUndoDesc}</AlertTitle>
      <AlertDescription className="gap-1.5 text-foreground">
        <ul className="flex flex-col gap-1.5">
          {conflicts.map((conflict) => (
            <li key={`${conflict.path}:${conflict.lines?.start ?? 0}`} className="flex min-w-0 flex-col gap-0.5">
              <span className="min-w-0">
                <PathText path={conflict.path} />
                {conflict.lines ? (
                  <span className="text-muted-foreground">
                    {copy.lineRange(conflict.lines.start, conflict.lines.end)}
                  </span>
                ) : null}
                <span className="text-muted-foreground">
                  {copy.colon}
                  {conflict.reason}
                </span>
              </span>
              {conflict.excerpt ? (
                <pre className="whitespace-pre-wrap break-all rounded-md border bg-background px-2 py-1 font-mono text-[11px]">
                  {conflict.excerpt}
                </pre>
              ) : null}
            </li>
          ))}
        </ul>
        <div className="flex justify-end">
          <Button size="xs" variant="outline" onClick={onClose}>
            {copy.ok}
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  )
}

function LaterEdits({
  confirm,
  undoing,
  onCancel,
  onConfirm,
}: {
  confirm: UndoConfirm[]
  undoing: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const copy = useCopy(turnChangesCopy)

  return (
    <Alert variant="warning" aria-label={copy.changedAfter} className="px-3 py-2.5 text-xs" data-undo-later-edits>
      <TriangleAlert />
      <AlertTitle className="leading-relaxed">{copy.changedAfterDesc}</AlertTitle>
      <AlertDescription className="gap-1.5 text-foreground">
        <ul className="flex flex-col gap-1">
          {confirm.map((entry) => (
            <li key={entry.plugin} className="min-w-0 break-words">
              <span className="text-muted-foreground">
                {localized(entry.name)}
                {copy.colon}
              </span>
              {entry.items.join(copy.listSep)}
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-end gap-1.5">
          <Button size="xs" variant="ghost" onClick={onCancel} disabled={undoing}>
            {copy.cancel}
          </Button>
          <Button size="xs" variant="destructive" onClick={onConfirm} loading={undoing}>
            <Undo2 />
            {copy.undoAnyway}
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  )
}

function useUndo(turnId: string, uncertain: readonly string[]) {
  const [confirming, setConfirming] = useState(false)
  const [undoing, setUndoing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conflicts, setConflicts] = useState<UndoConflict[] | null>(null)
  const [later, setLater] = useState<UndoConfirm[] | null>(null)
  const [keep, setKeep] = useState<ReadonlySet<string>>(() => new Set(uncertain))
  const ask = () => {
    setConflicts(null)
    setLater(null)
    setError(null)
    setKeep(new Set(uncertain))
    setConfirming(true)
  }
  const toggleKeep = (path: string, kept: boolean) => {
    setKeep((current) => {
      const next = new Set(current)
      if (kept) next.add(path)
      else next.delete(path)
      return next
    })
  }
  const undo = (confirmed = false) => {
    setUndoing(true)
    setError(null)
    api<UndoResponse>(`/api/turns/${encodeURIComponent(turnId)}/undo`, {
      method: 'POST',
      body: { confirmed, keep: [...keep] },
    })
      .then((result) => {
        setLater(null)
        if (result.ok) return
        if (result.confirm?.length) setLater(result.confirm)
        else if (result.conflicts.length) setConflicts(result.conflicts)
        else setError(result.error)
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => {
        setConfirming(false)
        setUndoing(false)
      })
  }
  return {
    confirming,
    undoing,
    error,
    conflicts,
    later,
    keep,
    ask,
    toggleKeep,
    undo,
    cancel: () => {
      setConfirming(false)
      setLater(null)
    },
    dismiss: () => setConflicts(null),
  }
}

function pluginText(plugins: readonly PluginTurnChange[]) {
  return plugins.map(shortSummary).join(copyOf(turnChangesCopy).sep)
}

interface PluginGroup {
  id: string
  name: LocalizedText
  report: PluginTurnChange | null
  files: TurnFile[]
}

function pluginGroups(plugins: readonly PluginTurnChange[], files: readonly TurnFile[]) {
  const groups = new Map<string, PluginGroup>()
  for (const report of plugins) groups.set(report.plugin, { id: report.plugin, name: report.name, report, files: [] })
  for (const file of files) {
    if (!file.plugin) continue
    const group = groups.get(file.plugin.id) ?? { ...file.plugin, report: null, files: [] }
    group.files.push(file)
    groups.set(file.plugin.id, group)
  }
  return [...groups.values()]
}

function groupText(group: PluginGroup) {
  return [group.report ? shortSummary(group.report) : '', filesText(group.files.length)]
    .filter(Boolean)
    .join(copyOf(turnChangesCopy).sep)
}

function PluginChanges({
  turnId,
  group,
  undone,
  kept,
}: {
  turnId: string
  group: PluginGroup
  undone: boolean
  kept: ReadonlySet<string>
}) {
  const [open, setOpen] = useState(false)
  const items = group.report?.items ?? []
  const menu = useChatMenu({
    kind: 'changed-plugin',
    plugin: group.id,
    name: localized(group.name),
    open,
    toggle: () => setOpen(!open),
  })
  return (
    <Collapsible render={<li />} open={open} onOpenChange={setOpen} className="flex min-w-0 flex-col">
      <CollapsibleTrigger
        {...menu}
        className={cn(
          'group flex h-7 min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
          CHAT_MENU_ROW,
        )}
        data-turn-plugin-changes
      >
        <ChevronRight
          className={cn('size-3 shrink-0 text-muted-foreground/70 transition-transform', open && 'rotate-90')}
        />
        <Blocks className="size-3.5 shrink-0 text-muted-foreground/75" aria-hidden="true" />
        <span
          className={cn(
            'flex min-w-0 flex-1 items-baseline gap-2 text-foreground/85 group-hover:text-foreground',
            undone && 'line-through',
          )}
        >
          <span className="shrink-0">{localized(group.name)}</span>
          <span className="min-w-0 truncate text-muted-foreground">{groupText(group)}</span>
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="flex flex-col gap-1 pt-0.5 pb-1.5 pl-5">
          {items.length ? (
            <ul className="flex flex-col gap-0.5 px-1.5 text-muted-foreground leading-relaxed">
              {items.map((item) => (
                <li key={item} className="break-keep wrap-break-word">
                  {item}
                </li>
              ))}
            </ul>
          ) : null}
          {group.files.length ? (
            <ul className="flex flex-col">
              {group.files.map((file) => (
                <FilePatch
                  key={file.path}
                  turnId={turnId}
                  file={file}
                  muted={undone && !kept.has(file.path)}
                  uncertain={false}
                />
              ))}
            </ul>
          ) : null}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  )
}

function confirmText(files: number, plugins: readonly PluginTurnChange[]) {
  const data = pluginText(plugins)
  if (!files && !data) return copyOf(turnChangesCopy).markOnly
  const parts = [
    files ? copyOf(turnChangesCopy).filesRestore(files) : copyOf(turnChangesCopy).filesSame,
    data ? copyOf(turnChangesCopy).dataUndone(data) : '',
  ]
  return copyOf(turnChangesCopy).cantRestore(parts.filter(Boolean).join(comma()))
}

function KeepList({
  uncertain,
  keep,
  disabled,
  onChange,
}: {
  uncertain: readonly string[]
  keep: ReadonlySet<string>
  disabled: boolean
  onChange: (path: string, kept: boolean) => void
}) {
  const copy = useCopy(turnChangesCopy)

  return (
    <div className="flex flex-col gap-1" data-undo-keep>
      <span className="break-keep wrap-break-word text-muted-foreground leading-relaxed">{copy.uncertainFiles}</span>
      <ul className="flex flex-col gap-1">
        {uncertain.map((path) => (
          <li key={path} className="flex min-w-0">
            <Label className="min-w-0 cursor-pointer items-start gap-2 font-normal text-xs sm:text-xs">
              <Checkbox
                checked={keep.has(path)}
                disabled={disabled}
                onCheckedChange={(checked) => onChange(path, checked === true)}
                className="mt-px"
              />
              <span className="min-w-0">
                <PathText path={path} className="text-foreground/85" />
                <span className="ms-2 whitespace-nowrap text-muted-foreground">
                  {keep.has(path) ? copy.keep : copy.revert}
                </span>
              </span>
            </Label>
          </li>
        ))}
      </ul>
    </div>
  )
}

export const TurnChanges = memo(function TurnChanges({
  entry,
  undoable,
  running,
}: {
  entry: ChangesEntry
  undoable: boolean
  running: boolean
}) {
  const copy = useCopy(turnChangesCopy)

  const { files, ownerEdits, uncertain, plugins, undone, kept } = entry
  const undo = useUndo(entry.turnId, uncertain)
  const [open, setOpen] = useState(false)
  const menu = useChatMenu({
    kind: 'changes',
    title: turnHeadline(files.length, plugins),
    open,
    undo: undoBlocker(undoable, undone, running),
    toggle: () => setOpen(!open),
    ask: undo.ask,
  })
  if (!files.length && !plugins.length) return null
  const ownFiles = files.filter((file) => !file.plugin)
  const groups = pluginGroups(plugins, files)
  const canUndo = undoable && !undone
  const shownOwnerEdits = ownerEdits.slice(0, OWNER_EDITS_SHOWN)
  const uncertainPaths = new Set(uncertain)
  const keptPaths = new Set(kept)
  const restoring = files.filter((file) => !undo.keep.has(file.path)).length
  return (
    <Card render={<section aria-label={copy.turnChanges} />} className="rounded-xl text-xs shadow-none before:hidden">
      <Collapsible open={open} onOpenChange={setOpen}>
        <div
          {...menu}
          className={cn('flex min-h-9 items-center justify-between gap-2 rounded-t-xl px-1.5 py-1', CHAT_MENU_ROW)}
        >
          <CollapsibleTrigger
            className="group flex min-h-7 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1.5 text-left font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            data-turn-changes-toggle
          >
            <ChevronRight
              className={cn('size-3 shrink-0 text-muted-foreground/70 transition-transform', open && 'rotate-90')}
            />
            <span className={cn('min-w-0 truncate', undone && 'text-muted-foreground line-through')}>
              {turnHeadline(files.length, plugins)}
            </span>
            {undone ? <span className="shrink-0 font-normal text-muted-foreground">{copy.undone}</span> : null}
          </CollapsibleTrigger>
          {canUndo && !undo.confirming ? (
            <Button size="xs" variant="ghost" onClick={undo.ask} className="shrink-0 text-muted-foreground">
              <Undo2 />
              {copy.undoTurn}
            </Button>
          ) : null}
        </div>
        {canUndo && undo.confirming ? (
          <div className="mx-2 mb-2 flex flex-col gap-2 rounded-lg bg-muted px-2.5 py-2" data-undo-confirm>
            {uncertain.length ? (
              <KeepList uncertain={uncertain} keep={undo.keep} disabled={undo.undoing} onChange={undo.toggleKeep} />
            ) : null}
            <span className="break-keep wrap-break-word leading-relaxed">{confirmText(restoring, plugins)}</span>
            <div className="flex items-center justify-end gap-1.5">
              <Button size="xs" variant="ghost" onClick={undo.cancel} disabled={undo.undoing}>
                {copy.cancel}
              </Button>
              <Button size="xs" variant="destructive" onClick={() => undo.undo()} loading={undo.undoing}>
                <Undo2 />
                {copy.confirmUndo}
              </Button>
            </div>
          </div>
        ) : null}
        {canUndo && undo.later ? (
          <div className="px-2 pb-2">
            <LaterEdits
              confirm={undo.later}
              undoing={undo.undoing}
              onCancel={undo.cancel}
              onConfirm={() => undo.undo(true)}
            />
          </div>
        ) : null}
        {canUndo && undo.conflicts ? (
          <div className="px-2 pb-2">
            <ConflictList conflicts={undo.conflicts} onClose={undo.dismiss} />
          </div>
        ) : null}
        {canUndo && undo.error ? (
          <p className="break-keep wrap-break-word px-3 pb-2 text-destructive-foreground">
            <ErrorText text={undo.error} />
          </p>
        ) : null}
        <CollapsiblePanel>
          <ul className={cn('flex flex-col px-1.5 pb-1.5', undone && 'opacity-60 grayscale')}>
            {groups.map((group) => (
              <PluginChanges key={group.id} turnId={entry.turnId} group={group} undone={undone} kept={keptPaths} />
            ))}
            {ownFiles.map((file) => (
              <FilePatch
                key={file.path}
                turnId={entry.turnId}
                file={file}
                muted={undone && !keptPaths.has(file.path)}
                uncertain={uncertainPaths.has(file.path)}
              />
            ))}
          </ul>
          {ownerEdits.length && !undone ? (
            <p className="break-keep wrap-break-word px-3 pb-2.5 text-muted-foreground leading-relaxed">
              {copy.ownerEdits(ownerEdits.length)}
              {shownOwnerEdits.map((path, index) => (
                <PathText key={path} path={path} tail={index < shownOwnerEdits.length - 1 ? copy.listSep : undefined} />
              ))}
              {ownerEdits.length > OWNER_EDITS_SHOWN ? copy.andMore : ''}
            </p>
          ) : null}
        </CollapsiblePanel>
      </Collapsible>
    </Card>
  )
})
