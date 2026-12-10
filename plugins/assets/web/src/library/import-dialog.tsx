import { copyOf } from '@dfs/contracts'
import {
  CircleAlert,
  CircleCheck,
  Copy,
  CornerLeftUp,
  FileX,
  Folder,
  FolderInput,
  FolderOpen,
  Info,
  OctagonX,
  TriangleAlert,
} from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { ErrorText } from '@/components/error-text'
import { PathText } from '@/components/path-text'
import { ProgressLine } from '@/components/progress-line'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { CommandDialog, CommandDialogPopup, CommandFooter } from '@/components/ui/command'
import { DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { browse, cancelImport, markImportSeen, startImport, useImportJob } from '@/lib/api'
import {
  appendSegment,
  browseDirectoryPath,
  browseLeaf,
  filterBrowseEntries,
  isBrowseQuery,
  parentPath,
  tabCompletion,
} from '@/lib/browse-path'
import { useHostModal } from '@/lib/host'
import { cn } from '@/lib/utils'
import type { BrowseResponse, ImportEstimate, ImportJob } from '../../../shared/api'
import { importDialogCopy } from '../copy/library/import-dialog'
import { useCopy } from '../lib/language'
import {
  directoryMediaText,
  hasUnseenImportResult,
  type ImportSectionTone,
  importProgress,
  importResultSections,
  importSummary,
  isImportRunning,
  largeImportText,
  opensOnImportJob,
} from './import-result'
import {
  KbdHint,
  PaletteFooter,
  PaletteGroupLabel,
  PaletteHeader,
  PaletteInput,
  PaletteItem,
  PalettePanel,
  primaryModifierLabel,
} from './palette'

const START_PATH = ''
const HOME_PATH = '~/'
const PICK_FIRST = (): string => copyOf(importDialogCopy).chooseFirst
const TITLE = (): string => copyOf(importDialogCopy).importFolder
const NO_MEDIA = (): string => copyOf(importDialogCopy).noMedia

type Listing = { path: string; result: BrowseResponse } | null
type BrowseOk = Extract<BrowseResponse, { ok: true }>

function isPrimaryModifier(event: KeyboardEvent) {
  return event.metaKey || event.ctrlKey
}

function useListing(directory: string) {
  const [listing, setListing] = useState<Listing>(null)
  const [pending, setPending] = useState(false)
  useEffect(() => {
    if (!directory) return
    const controller = new AbortController()
    setPending(true)
    const timer = setTimeout(() => {
      browse(directory, controller.signal)
        .then((result) => setListing({ path: directory, result }))
        .catch((error: Error) => {
          if (!controller.signal.aborted) setListing({ path: directory, result: { ok: false, error: error.message } })
        })
        .finally(() => {
          if (!controller.signal.aborted) setPending(false)
        })
    }, 80)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [directory])
  return { listing, pending }
}

function baseName(path: string) {
  return path.replace(/\/+$/, '').split('/').pop() || path
}

function hasMedia(dir: BrowseOk) {
  return dir.media > 0 || dir.more
}

function CurrentDirectory({ dir, busy, onImport }: { dir: BrowseOk; busy: boolean; onImport: () => void }) {
  const copy = useCopy(importDialogCopy)

  const name = dir.dir === dir.home ? '~' : baseName(dir.dir)
  const importable = hasMedia(dir)
  return (
    <Alert
      role="group"
      aria-label={name}
      variant={importable ? 'info' : 'default'}
      className={cn('mb-1', !importable && 'bg-muted/72')}
      data-current-directory={importable ? 'media' : 'empty'}
    >
      {importable ? <FolderInput /> : <Folder />}
      <AlertTitle className={cn('truncate', !importable && 'text-muted-foreground')}>{name}</AlertTitle>
      <AlertDescription className="text-xs">{directoryMediaText(dir.media, dir.more)}</AlertDescription>
      {importable ? (
        <AlertAction>
          <Button
            size="sm"
            disabled={busy}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onImport}
            data-start-import
          >
            {busy ? copy.starting : copy.importThis}
          </Button>
        </AlertAction>
      ) : null}
    </Alert>
  )
}

function LargeImportConfirm({
  estimate,
  busy,
  error,
  onBack,
  onConfirm,
}: {
  estimate: ImportEstimate
  busy: boolean
  error: string | null
  onBack: () => void
  onConfirm: () => void
}) {
  const copy = useCopy(importDialogCopy)

  const text = largeImportText(estimate)
  return (
    <>
      <PaletteHeader title={TITLE()} description={<PathText path={estimate.dir} />} />
      <PalettePanel panelClassName="mt-1.5" className="flex flex-col gap-3 p-2" data-import-confirm>
        <Alert variant="warning">
          <TriangleAlert />
          <AlertTitle>{text.title}</AlertTitle>
          <AlertDescription>
            <p className="font-medium text-foreground tabular-nums" data-import-estimate>
              {text.size}
            </p>
            <p>{text.note}</p>
          </AlertDescription>
        </Alert>
        {error ? (
          <Alert variant="error" data-inline-alert="error">
            <CircleAlert />
            <AlertTitle className="font-normal [overflow-wrap:anywhere]">
              <ErrorText text={error} />
            </AlertTitle>
          </Alert>
        ) : null}
      </PalettePanel>
      <CommandFooter className="justify-end">
        <Button variant="outline" autoFocus onClick={onBack} data-import-back>
          {copy.changeFolder}
        </Button>
        <Button loading={busy} onClick={onConfirm} data-import-confirm-start>
          {text.confirm}
        </Button>
      </CommandFooter>
    </>
  )
}

function BrowseView({ projectId, onStarted }: { projectId: string | null; onStarted: () => void }) {
  const copy = useCopy(importDialogCopy)

  const [query, setQuery] = useState(START_PATH)
  const [highlighted, setHighlighted] = useState(-1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [large, setLarge] = useState<ImportEstimate | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const suggesting = query.trim() === ''
  const browsing = isBrowseQuery(query)
  const base = suggesting ? HOME_PATH : query
  const directory = browsing ? browseDirectoryPath(query) : suggesting ? HOME_PATH : ''
  const leaf = browsing ? browseLeaf(query) : ''
  const { listing, pending } = useListing(directory)
  const current = listing?.path === directory ? listing.result : null
  const entries = current?.ok ? filterBrowseEntries(current.entries, leaf) : []
  const resolvedDir = current?.ok ? current.dir : null
  const up = browsing && directory ? parentPath(directory, resolvedDir) : null
  const rows = [...(up ? [{ kind: 'up' as const }] : []), ...entries.map((entry) => ({ kind: 'dir' as const, entry }))]
  const modifier = primaryModifierLabel()
  const hasHighlight = highlighted >= 0 && highlighted < rows.length
  const inside = browsing && current?.ok && leaf === '' ? current : null
  const importable = inside ? hasMedia(inside) : false

  useEffect(() => {
    if (large) return
    const input = inputRef.current
    if (!input) return
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }, [large])

  const change = (next: string) => {
    setQuery(next)
    setHighlighted(-1)
    setError(null)
  }

  const start = (path: string, confirmed = false) => {
    if (busy) return
    if (!isBrowseQuery(path)) {
      setError(path.trim() ? copy.needAbsolute : PICK_FIRST())
      return
    }
    setBusy(true)
    setError(null)
    startImport(path, projectId, confirmed)
      .then((result) => {
        if (result.ok) onStarted()
        else if (result.large) setLarge(result.large)
        else setError(result.error)
      })
      .catch((caught: Error) => setError(caught.message))
      .finally(() => setBusy(false))
  }

  const submitTyped = () => {
    if (inside && !importable) {
      setError(NO_MEDIA())
      return
    }
    start(inside ? inside.dir : query.trim())
  }

  const descend = (index: number) => {
    const row = rows[index]
    if (!row) return
    if (row.kind === 'up' && up) change(up)
    else if (row.kind === 'dir') change(appendSegment(base, row.entry.name))
    inputRef.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (isPrimaryModifier(event)) submitTyped()
      else if (hasHighlight) descend(highlighted)
      else if (inside && importable) start(inside.dir)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      setHighlighted((index) => Math.min(index + 1, rows.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlighted((index) => Math.max(index - 1, -1))
    } else if (event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault()
      if (hasHighlight) {
        descend(highlighted)
        return
      }
      if (suggesting) {
        change(HOME_PATH)
        return
      }
      const completion = tabCompletion(entries, leaf)
      if (completion?.complete) change(appendSegment(query, completion.name))
      else if (completion) change(`${directory}${completion.name}`)
    }
  }

  if (large) {
    return (
      <LargeImportConfirm
        estimate={large}
        busy={busy}
        error={error}
        onBack={() => {
          setLarge(null)
          setError(null)
        }}
        onConfirm={() => start(large.dir, true)}
      />
    )
  }

  const status =
    !browsing && !suggesting ? (
      <p className="px-2 py-3 text-muted-foreground text-sm">{copy.pathStart}</p>
    ) : current && !current.ok ? (
      <p className="px-2 py-3 text-muted-foreground text-sm">
        <ErrorText text={current.error} />
      </p>
    ) : !current && pending ? (
      <p role="status" className="flex items-center gap-2 px-2 py-3 text-muted-foreground text-sm">
        <Spinner className="size-4" />
        {copy.reading}
      </p>
    ) : null

  const enterLabel = hasHighlight ? copy.enter : importable ? copy.import : null

  return (
    <>
      <PaletteHeader title={TITLE()} />
      <PaletteInput
        inputRef={inputRef}
        startAddon={<FolderOpen />}
        placeholder={copy.placeholder}
        aria-label={copy.folderPath}
        value={query}
        onChange={(event) => change(event.currentTarget.value)}
        onKeyDown={onKeyDown}
      />
      {error ? (
        <div className="px-3 pb-2">
          <Alert variant="error" data-inline-alert="error">
            <CircleAlert />
            <AlertTitle className="font-normal [overflow-wrap:anywhere]">
              <ErrorText text={error} />
            </AlertTitle>
          </Alert>
        </div>
      ) : null}
      <PalettePanel panelClassName="max-h-[min(28rem,60vh)]" className="p-2" data-import-browser>
        {inside ? <CurrentDirectory dir={inside} busy={busy} onImport={() => start(inside.dir)} /> : null}
        {status}
        {rows.length > 0 ? (
          <>
            <PaletteGroupLabel>{suggesting ? copy.home : copy.subfolders}</PaletteGroupLabel>
            <div
              role="listbox"
              aria-label={suggesting ? copy.homeFolders : copy.subfolders}
              data-import-suggestions={suggesting || undefined}
            >
              {rows.map((row, index) =>
                row.kind === 'up' ? (
                  <PaletteItem
                    key="up"
                    active={index === highlighted}
                    icon={<CornerLeftUp />}
                    title=".."
                    onHover={() => setHighlighted(index)}
                    onSelect={() => descend(index)}
                  />
                ) : (
                  <PaletteItem
                    key={row.entry.path}
                    active={index === highlighted}
                    icon={<Folder />}
                    title={row.entry.name}
                    onHover={() => setHighlighted(index)}
                    onSelect={() => descend(index)}
                  />
                ),
              )}
            </div>
          </>
        ) : current?.ok && !status ? (
          <p className="px-2 py-3 text-muted-foreground text-sm">{leaf ? copy.noMatchingSub : copy.noSub}</p>
        ) : null}
        {current?.ok && current.truncated ? (
          <p className="px-2 py-2 text-muted-foreground text-xs">{copy.firstThousand}</p>
        ) : null}
      </PalettePanel>
      <PaletteFooter>
        {enterLabel ? <KbdHint keys={['Enter']} label={enterLabel} /> : null}
        {hasHighlight && importable ? <KbdHint keys={[`${modifier} Enter`]} label={copy.importTyped} /> : null}
        <KbdHint keys={['Tab']} label={hasHighlight ? copy.enter : suggesting ? copy.fillHome : copy.complete} />
      </PaletteFooter>
    </>
  )
}

function JobProgress({ job }: { job: ImportJob }) {
  const copy = useCopy(importDialogCopy)

  const progress = importProgress(job)
  return (
    <div className="flex flex-col gap-2" data-import-progress>
      <p className="flex items-center gap-2 font-medium text-sm">
        <Spinner className="size-4 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1">{progress.headline}</span>
        {progress.percent ? <span className="text-muted-foreground tabular-nums">{progress.percent}</span> : null}
      </p>
      <ProgressLine
        value={progress.fraction}
        tone={job.state === 'waiting' ? 'warning' : 'primary'}
        label={copy.progress}
      />
      {progress.detail ? <p className="text-muted-foreground text-xs tabular-nums">{progress.detail}</p> : null}
      {job.current ? (
        <p className="truncate font-mono text-muted-foreground text-xs" title={job.current}>
          {job.current}
        </p>
      ) : null}
    </div>
  )
}

const SUMMARY_ICONS = { success: CircleCheck, warning: CircleAlert, error: OctagonX, info: Info }

function JobSummary({ job }: { job: ImportJob }) {
  const summary = importSummary(job)
  const Icon = SUMMARY_ICONS[summary.tone]
  return (
    <Alert variant={summary.tone} data-import-summary={summary.tone}>
      <Icon />
      <AlertTitle className="[overflow-wrap:anywhere]">{summary.title}</AlertTitle>
      {summary.lines.length ? (
        <AlertDescription>
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {summary.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </AlertDescription>
      ) : null}
    </Alert>
  )
}

const SECTION_ICONS: Record<ImportSectionTone, ReactNode> = {
  problem: <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />,
  imported: <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />,
  duplicate: <Copy className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />,
  'not-media': <FileX className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />,
}

function JobResult({ job }: { job: ImportJob }) {
  const sections = importResultSections(job)
  if (!sections.length) return null
  return (
    <div className="flex flex-col gap-4 pt-1">
      {sections.map((section) => (
        <section key={section.key} className="flex flex-col gap-1.5" data-import-section={section.tone}>
          <h3
            className={cn(
              'flex items-start gap-1.5 break-keep wrap-break-word font-medium text-sm',
              section.tone === 'problem' ? 'text-warning-foreground' : 'text-foreground',
            )}
          >
            {SECTION_ICONS[section.tone]}
            {section.title}
          </h3>
          <ul
            className={cn(
              'm-0 list-none gap-x-4 p-0 ps-5 text-xs',
              section.tone === 'imported' ? 'text-foreground wide:columns-2' : 'font-mono text-muted-foreground',
            )}
          >
            {section.items.map((item) => (
              <li key={item.key} className="break-inside-avoid break-keep wrap-break-word pb-0.5 last:pb-0">
                {section.tone === 'imported' ? item.text : <PathText path={item.text} />}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function JobView({
  job,
  onResultShown,
  onAgain,
  onClose,
}: {
  job: ImportJob
  onResultShown: (id: string) => void
  onAgain: () => void
  onClose: () => void
}) {
  const copy = useCopy(importDialogCopy)

  const running = isImportRunning(job)
  useEffect(() => {
    if (!running) onResultShown(job.id)
  }, [running, job.id, onResultShown])
  return (
    <>
      <PaletteHeader title={TITLE()} description={<PathText path={job.dir} />} />
      <PalettePanel
        panelClassName="mt-1.5 max-h-[min(32rem,65vh)]"
        className="flex flex-col gap-3 p-4"
        data-import-job={job.state}
      >
        {running ? <JobProgress job={job} /> : <JobSummary job={job} />}
        {running ? null : <JobResult job={job} />}
      </PalettePanel>
      <CommandFooter className="justify-end">
        {running ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              {copy.background}
            </Button>
            <Button variant="outline" onClick={() => void cancelImport()}>
              {copy.stop}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={onAgain}>
              {copy.importOther}
            </Button>
            <Button onClick={onClose}>{copy.done}</Button>
          </>
        )}
      </CommandFooter>
    </>
  )
}

function ImportBody({
  job,
  projectId,
  onResultShown,
  onLeaveResult,
  onClose,
}: {
  job: ImportJob | null
  projectId: string | null
  onResultShown: (id: string) => void
  onLeaveResult: () => void
  onClose: () => void
}) {
  const [browsing, setBrowsing] = useState(() => !opensOnImportJob(job))
  if (job !== null && !browsing) {
    return (
      <JobView
        job={job}
        onResultShown={onResultShown}
        onAgain={() => {
          onLeaveResult()
          setBrowsing(true)
        }}
        onClose={onClose}
      />
    )
  }
  return <BrowseView projectId={projectId} onStarted={() => setBrowsing(false)} />
}

export function ImportDialog({
  open,
  projectId,
  onOpenChange,
}: {
  open: boolean
  projectId: string | null
  onOpenChange: (open: boolean) => void
}) {
  const job = useImportJob()
  const shownResult = useRef<string | null>(null)
  const onResultShown = useCallback((id: string) => {
    shownResult.current = id
  }, [])
  const leaveResult = () => {
    if (hasUnseenImportResult(job) && shownResult.current === job.id) void markImportSeen(job.id).catch(() => {})
    shownResult.current = null
  }
  const change = (next: boolean) => {
    if (!next) leaveResult()
    onOpenChange(next)
  }
  useHostModal(open, () => change(false))
  return (
    <CommandDialog open={open} onOpenChange={change}>
      <CommandDialogPopup className="max-h-full" data-import-dialog>
        <DialogTitle className="sr-only">{TITLE()}</DialogTitle>
        <ImportBody
          job={job}
          projectId={projectId}
          onResultShown={onResultShown}
          onLeaveResult={leaveResult}
          onClose={() => change(false)}
        />
      </CommandDialogPopup>
    </CommandDialog>
  )
}
