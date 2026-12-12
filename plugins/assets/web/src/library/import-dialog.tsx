import { copyOf, hostBaseName } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { CommandDialog, CommandDialogPopup, CommandFooter } from '@dfs/ui/components/ui/command'
import { DialogTitle } from '@dfs/ui/components/ui/dialog'
import { Input } from '@dfs/ui/components/ui/input'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import {
  CircleAlert,
  CircleCheck,
  Copy,
  FileX,
  Folder,
  FolderInput,
  FolderOpen,
  Info,
  OctagonX,
  TriangleAlert,
} from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { PathText } from '@/components/path-text'
import { ProgressLine } from '@/components/progress-line'
import { browse, cancelImport, markImportSeen, startImport, useImportJob } from '@/lib/api'
import { platformOfPath } from '@/lib/browse-path'
import { embedded, pickDirectoryInHost, useHostModal } from '@/lib/host'
import type { BrowseResponse, ImportEstimate, ImportJob } from '../../../shared/api'
import { importDialogCopy } from '../copy/library/import-dialog'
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
import { PaletteHeader, PalettePanel } from './palette'

const PICK_FIRST = (): string => copyOf(importDialogCopy).chooseFirst
const TITLE = (): string => copyOf(importDialogCopy).importFolder
const NO_MEDIA = (): string => copyOf(importDialogCopy).noMedia

type BrowseOk = Extract<BrowseResponse, { ok: true }>

function hasMedia(dir: BrowseOk) {
  return dir.media > 0 || dir.more
}

function CurrentDirectory({ dir, busy, onImport }: { dir: BrowseOk; busy: boolean; onImport: () => void }) {
  const copy = useCopy(importDialogCopy)

  const name = dir.dir === dir.home ? '~' : hostBaseName(dir.dir, platformOfPath(dir.dir))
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

function useFolder(dir: string | null) {
  const [folder, setFolder] = useState<BrowseResponse | null>(null)
  useEffect(() => {
    setFolder(null)
    if (!dir) return
    const controller = new AbortController()
    browse(dir, controller.signal)
      .then(setFolder)
      .catch((caught: Error) => {
        if (!controller.signal.aborted) setFolder({ ok: false, error: caught.message })
      })
    return () => controller.abort()
  }, [dir])
  return folder
}

function PickView({
  projectId,
  onStarted,
  onClose,
}: {
  projectId: string | null
  onStarted: () => void
  onClose: () => void
}) {
  const copy = useCopy(importDialogCopy)

  const [dir, setDir] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [large, setLarge] = useState<ImportEstimate | null>(null)
  const folder = useFolder(dir)
  const asked = useRef(false)

  const pick = useCallback(
    async (first: boolean) => {
      setPicking(true)
      setError(null)
      try {
        const path = await pickDirectoryInHost({
          purpose: 'read',
          title: TITLE(),
          confirmLabel: copy.next,
          start: dir ?? undefined,
        })
        if (path) setDir(path)
        else if (first) onClose()
      } catch (caught) {
        setError((caught as Error).message)
      } finally {
        setPicking(false)
      }
    },
    [copy.next, dir, onClose],
  )

  useEffect(() => {
    if (!embedded || asked.current) return
    asked.current = true
    void pick(true)
  }, [pick])

  const start = (path: string, confirmed = false) => {
    if (busy) return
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

  return (
    <>
      <PaletteHeader title={TITLE()} description={dir ? <PathText path={dir} /> : undefined} />
      {embedded ? null : (
        <form
          className="px-3 pb-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (typed.trim()) setDir(typed.trim())
          }}
        >
          <Input
            value={typed}
            aria-label={copy.folderPath}
            placeholder={copy.placeholder}
            onChange={(event) => setTyped(event.currentTarget.value)}
            className="font-mono"
          />
        </form>
      )}
      <PalettePanel panelClassName="mt-1.5" className="flex flex-col gap-2 p-2" data-import-picked>
        {!dir ? (
          <p className="flex items-center gap-2 px-2 py-3 text-muted-foreground text-sm">
            {picking ? <Spinner className="size-4" /> : null}
            {picking ? copy.picking : PICK_FIRST()}
          </p>
        ) : !folder ? (
          <p role="status" className="flex items-center gap-2 px-2 py-3 text-muted-foreground text-sm">
            <Spinner className="size-4" />
            {copy.reading}
          </p>
        ) : !folder.ok ? (
          <p className="px-2 py-3 text-muted-foreground text-sm">
            <ErrorText text={folder.error} />
          </p>
        ) : (
          <CurrentDirectory dir={folder} busy={busy} onImport={() => start(folder.dir)} />
        )}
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
        {embedded ? (
          <Button variant="outline" disabled={picking} onClick={() => void pick(false)} data-import-pick>
            <FolderOpen />
            {dir ? copy.changeFolder : copy.pick}
          </Button>
        ) : null}
        {folder?.ok && !hasMedia(folder) ? <span className="text-muted-foreground text-xs">{NO_MEDIA()}</span> : null}
      </CommandFooter>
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
  return <PickView projectId={projectId} onStarted={() => setBrowsing(false)} onClose={onClose} />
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
