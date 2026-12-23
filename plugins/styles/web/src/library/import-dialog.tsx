import { copyOf, STYLE_NAME_LIMIT } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { Button } from '@dfs/ui/components/ui/button'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from '@dfs/ui/components/ui/dialog'
import { Field, FieldDescription, FieldLabel } from '@dfs/ui/components/ui/field'
import { Input } from '@dfs/ui/components/ui/input'
import { Progress } from '@dfs/ui/components/ui/progress'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Tabs, TabsList, TabsTab } from '@dfs/ui/components/ui/tabs'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { useCopy } from '@dfs/ui/lib/language'
import { FileArchive, Folder } from 'lucide-react'
import { Fragment, useRef, useState } from 'react'
import { FileDropArea } from '@/components/file-drop-area'
import { cancelImport, importFolder, importPackage, resolveImport } from '@/lib/api'
import { useHostModal } from '@/lib/host'
import { navigate, styleView } from '@/lib/view-state'
import {
  type DraftDetail,
  type ImportChoice,
  type ImportResult,
  PACKAGE_BYTES_LIMIT,
  type Skipped,
  type StyleDetail,
} from '../../../shared/api'
import { formatBytes } from '../../../shared/bytes'
import { nameFromFile } from '../../../shared/package-name'
import { importDialogCopy } from '../copy/library/import-dialog'
import { startCuration } from './curating'
import { ErrorAlert } from './error-alert'

export const PACKAGE_TOO_BIG = (): string => copyOf(importDialogCopy).tooBig(PACKAGE_BYTES_LIMIT / 1_000_000)

export const FOLDER_HINT = (): string => copyOf(importDialogCopy).pathHint
export const HANDING_TEXT = (): string => copyOf(importDialogCopy).handing

export type SourceKind = 'zip' | 'folder'

type Phase =
  | { kind: 'idle' }
  | { kind: 'sending'; share: number }
  | { kind: 'handing' }
  | { kind: 'ask'; token: string; existing: StyleDetail; choice: ImportChoice | null }
  | { kind: 'done'; style: StyleDetail; skipped: Skipped[] }
  | { kind: 'handed'; draft: DraftDetail; skipped: Skipped[] }

export function folderTail(path: string) {
  return (
    path
      .trim()
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() ?? ''
  )
}

export function packageProblem(file: { name: string; size: number }) {
  if (!/\.zip$/i.test(file.name)) return copyOf(importDialogCopy).needZip
  return file.size > PACKAGE_BYTES_LIMIT ? PACKAGE_TOO_BIG() : null
}

export function SkippedList({ skipped }: { skipped: readonly Skipped[] }) {
  const copy = useCopy(importDialogCopy)

  return (
    <ul className="m-0 flex max-h-60 list-none flex-col gap-1 overflow-auto p-0 text-sm" data-skipped={skipped.length}>
      {skipped.map((item) => (
        <li key={`${item.path}:${item.reason}`} className="min-w-0 wrap-anywhere">
          <span className="font-mono text-xs">{item.path}</span>
          <span className="text-muted-foreground">
            {copy.colon}
            {item.reason}
          </span>
        </li>
      ))}
    </ul>
  )
}

export function SourceField({
  kind,
  file,
  path,
  busy,
  onKind,
  onPick,
  onPath,
}: {
  kind: SourceKind
  file: File | null
  path: string
  busy: boolean
  onKind: (kind: SourceKind) => void
  onPick: (file: File) => void
  onPath: (path: string) => void
}) {
  const copy = useCopy(importDialogCopy)

  const input = useRef<HTMLInputElement>(null)
  return (
    <Field className="items-stretch">
      <Tabs value={kind} onValueChange={(next) => onKind(next as SourceKind)}>
        <TabsList aria-label={copy.from} data-source-kind={kind}>
          <TabsTab value="zip" disabled={busy} data-source="zip">
            <FileArchive />
            {copy.zip}
          </TabsTab>
          <TabsTab value="folder" disabled={busy} data-source="folder">
            <Folder />
            {copy.folder}
          </TabsTab>
        </TabsList>
      </Tabs>
      {kind === 'zip' ? (
        <FileDropArea
          accept=".zip,application/zip"
          disabled={busy}
          onFiles={([next]) => next && onPick(next)}
          className="flex min-w-0 items-center gap-2"
        >
          <Button variant="outline" disabled={busy} onClick={() => input.current?.click()} data-pick-package>
            <FileArchive />
            {file ? copy.change : copy.chooseZip}
          </Button>
          {file ? (
            <span className="min-w-0 flex-1 truncate text-sm" title={file.name} data-package-file>
              {file.name}
              <span className="text-muted-foreground"> · {formatBytes(file.size)}</span>
            </span>
          ) : null}
          <input
            ref={input}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            data-package-input
            onChange={(event) => {
              const next = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (next) onPick(next)
            }}
          />
        </FileDropArea>
      ) : (
        <>
          <Input
            value={path}
            readOnly={busy}
            placeholder={copy.folderPlaceholder}
            aria-label={copy.folderPath}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => onPath(event.currentTarget.value)}
            data-folder-path
          />
          <FieldDescription>{FOLDER_HINT()}</FieldDescription>
        </>
      )}
    </Field>
  )
}

export function SendingProgress({ phase }: { phase: { kind: 'sending'; share: number } | { kind: 'handing' } }) {
  const copy = useCopy(importDialogCopy)

  if (phase.kind === 'handing')
    return (
      <p className="flex items-center gap-2 text-muted-foreground text-sm" data-import-handing>
        <Spinner className="size-4" />
        {HANDING_TEXT()}
      </p>
    )
  return (
    <div className="flex flex-col gap-1.5" data-import-progress>
      <Progress value={phase.share < 1 ? Math.round(phase.share * 100) : null} aria-label={copy.importing} />
      <p className="text-muted-foreground text-xs">
        {phase.share < 1 ? copy.uploading(Math.floor(phase.share * 100)) : copy.saving}
      </p>
    </div>
  )
}

export function versionTitle(choice: ImportChoice, before: number, after: number) {
  if (choice === 'new') return copyOf(importDialogCopy).imported
  return after === before ? copyOf(importDialogCopy).sameContent : copyOf(importDialogCopy).savedAs(after)
}

function AsVersion({
  reason,
  busy,
  disabled,
  onClick,
}: {
  reason: string | null
  busy: boolean
  disabled: boolean
  onClick: () => void
}) {
  const copy = useCopy(importDialogCopy)

  const button = (
    <BusyButton loading={busy} disabled={disabled || reason !== null} onClick={onClick} data-import-as="version">
      {copy.asNewVersion}
    </BusyButton>
  )
  if (!reason) return button
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex" />}>{button}</TooltipTrigger>
      <TooltipPopup>{reason}</TooltipPopup>
    </Tooltip>
  )
}

export function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const copy = useCopy(importDialogCopy)

  const [kind, setKind] = useState<SourceKind>('zip')
  const [file, setFile] = useState<File | null>(null)
  const [path, setPath] = useState('')
  const [name, setName] = useState('')
  const [named, setNamed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const sending =
    phase.kind === 'sending' || phase.kind === 'handing' || (phase.kind === 'ask' && phase.choice !== null)

  const reset = () => {
    setKind('zip')
    setFile(null)
    setPath('')
    setName('')
    setNamed(false)
    setError(null)
    setPhase({ kind: 'idle' })
  }
  const close = () => {
    if (sending) return
    if (phase.kind === 'ask') void cancelImport(phase.token).catch(() => {})
    onOpenChange(false)
    reset()
  }
  useHostModal(open, (reason) => {
    if (reason === 'escape') close()
  })

  const pick = (next: File) => {
    const problem = packageProblem(next)
    setError(problem)
    if (problem) return
    setFile(next)
    if (!named) setName(nameFromFile(next.name))
  }

  const typePath = (next: string) => {
    setPath(next)
    setError(null)
    if (!named) setName(folderTail(next))
  }

  const openDraft = (draft: DraftDetail) => {
    onOpenChange(false)
    reset()
    void navigate(styleView(draft.id, 'originals'))
  }

  const hand = (draft: DraftDetail, skipped: Skipped[]) => {
    setPhase({ kind: 'handing' })
    startCuration(draft)
      .then((next) => {
        toastManager.add({ type: 'success', title: copy.handed, description: next.thread?.title ?? next.name })
        if (!skipped.length) return openDraft(next)
        setPhase({ kind: 'handed', draft: next, skipped })
      })
      .catch(failed)
  }

  const openStyle = (style: StyleDetail) => {
    onOpenChange(false)
    reset()
    void navigate(styleView(style.id))
  }

  const finish = (result: ImportResult, title: (style: StyleDetail) => string) => {
    if (!result.ok) {
      setPhase({ kind: 'idle' })
      return setError(copy.importFailed(result.error))
    }
    if ('token' in result)
      return setPhase({ kind: 'ask', token: result.token, existing: result.existing, choice: null })
    if ('draft' in result) return hand(result.draft, result.skipped)
    toastManager.add({ type: 'success', title: title(result.style), description: result.style.name })
    if (!result.skipped.length) return openStyle(result.style)
    setPhase({ kind: 'done', style: result.style, skipped: result.skipped })
  }
  const failed = (caught: Error) => {
    setPhase({ kind: 'idle' })
    setError(copy.importFailedWhy(caught.message))
  }

  const send = () => {
    setError(null)
    if (kind === 'folder') {
      setPhase({ kind: 'sending', share: 1 })
      importFolder(path.trim(), name.trim())
        .then((result) => finish(result, () => copy.imported))
        .catch(failed)
      return
    }
    if (!file) return
    setPhase({ kind: 'sending', share: 0 })
    importPackage(file, name.trim(), (share) => setPhase({ kind: 'sending', share }))
      .then((result) => finish(result, () => copy.imported))
      .catch(failed)
  }

  const choose = (choice: ImportChoice) => {
    if (phase.kind !== 'ask') return
    setError(null)
    setPhase({ ...phase, choice })
    const before = phase.existing.version
    resolveImport(phase.token, choice, before)
      .then((result) => finish(result, (style) => versionTitle(choice, before, style.version)))
      .catch(failed)
  }

  const done = phase.kind === 'done' ? phase : null
  const handed = phase.kind === 'handed' ? phase : null
  const asking = phase.kind === 'ask' ? phase : null
  const ready = kind === 'zip' ? file !== null : path.trim() !== ''
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogPopup showCloseButton={false} className="sm:max-w-lg" data-import-dialog={phase.kind}>
        <DialogHeader>
          <DialogTitle>
            {done
              ? copy.importedName(done.style.name)
              : handed
                ? copy.handedName(handed.draft.name)
                : asking
                  ? copy.exists(asking.existing.name)
                  : copy.title}
          </DialogTitle>
          {done || handed ? (
            <DialogDescription data-skipped-title>
              {copy.skipped((done ?? handed)?.skipped.length ?? 0)}
            </DialogDescription>
          ) : null}
          {asking ? (
            <DialogDescription data-import-existing={asking.existing.version}>
              {copy.sameId}
              {asking.existing.deleted ? copy.deletedSuffix : copy.currentVersion(asking.existing.version)}
            </DialogDescription>
          ) : null}
        </DialogHeader>
        {asking && !asking.choice && !error ? null : (
          <DialogPanel className="flex flex-col gap-4">
            {done || handed ? (
              <SkippedList skipped={(done ?? handed)?.skipped ?? []} />
            ) : asking ? (
              <>
                {asking.choice ? (
                  <p className="flex items-center gap-2 text-muted-foreground text-sm" data-import-resolving>
                    <Spinner className="size-4" />
                    {copy.importingDots}
                  </p>
                ) : null}
                <ErrorAlert text={error} />
              </>
            ) : (
              <>
                <SourceField
                  kind={kind}
                  file={file}
                  path={path}
                  busy={sending}
                  onKind={(next) => {
                    setKind(next)
                    setError(null)
                  }}
                  onPick={pick}
                  onPath={typePath}
                />
                <Field className="items-stretch">
                  <FieldLabel>{copy.name}</FieldLabel>
                  <Input
                    value={name}
                    readOnly={sending}
                    maxLength={STYLE_NAME_LIMIT}
                    autoComplete="off"
                    onChange={(event) => {
                      setName(event.currentTarget.value)
                      setNamed(true)
                    }}
                    data-import-name
                  />
                </Field>
                {phase.kind === 'sending' || phase.kind === 'handing' ? <SendingProgress phase={phase} /> : null}
                <ErrorAlert text={error} />
              </>
            )}
          </DialogPanel>
        )}
        <DialogFooter>
          {done ? (
            <Button autoFocus onClick={() => openStyle(done.style)} data-open-imported>
              {copy.open}
            </Button>
          ) : handed ? (
            <Button autoFocus onClick={() => openDraft(handed.draft)} data-open-imported>
              {copy.open}
            </Button>
          ) : asking ? (
            <Fragment key="ask">
              <Button variant="ghost" autoFocus disabled={sending} onClick={close}>
                {copy.cancel}
              </Button>
              <BusyButton
                variant="outline"
                loading={asking.choice === 'new'}
                disabled={sending}
                onClick={() => choose('new')}
                data-import-as="new"
              >
                {copy.saveAsNew}
              </BusyButton>
              <AsVersion
                reason={asking.existing.deleted ? copy.deleted : null}
                busy={asking.choice === 'version'}
                disabled={sending}
                onClick={() => choose('version')}
              />
            </Fragment>
          ) : (
            <>
              <Button variant="ghost" disabled={sending} onClick={close}>
                {copy.cancel}
              </Button>
              <BusyButton loading={sending} disabled={!ready || !name.trim()} onClick={send} data-confirm-import>
                {copy.import}
              </BusyButton>
            </>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
