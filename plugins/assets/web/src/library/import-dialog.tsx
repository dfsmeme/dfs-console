import { copyOf } from '@dfs/contracts'
import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { CommandDialog, CommandDialogPopup, CommandFooter } from '@dfs/ui/components/ui/command'
import { DialogTitle } from '@dfs/ui/components/ui/dialog'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { CircleAlert, CircleCheck, Copy, FileX, Info, OctagonX } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { PathText } from '@/components/path-text'
import { ProgressLine } from '@/components/progress-line'
import { cancelImport, markImportSeen, useImportJob } from '@/lib/api'
import { useHostModal } from '@/lib/host'
import type { ImportJob } from '../../../shared/api'
import { addCopy } from '../copy/library/add'
import { importDialogCopy } from '../copy/library/import-dialog'
import { sourcesCopy } from '../copy/library/sources'
import { AddAssets, type AddOptions } from './add-assets'
import {
  hasUnseenImportResult,
  type ImportSectionTone,
  importProgress,
  importResultSections,
  importSummary,
  isImportRunning,
  opensOnImportJob,
} from './import-result'
import { PaletteHeader, PalettePanel } from './palette'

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
        label={job.archive ? copyOf(sourcesCopy).archive : copy.progress}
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
              section.tone === 'imported' && !job.archive
                ? 'text-foreground wide:columns-2'
                : 'font-mono text-muted-foreground',
            )}
          >
            {section.items.map((item) => (
              <li key={item.key} className="break-inside-avoid break-keep wrap-break-word pb-0.5 last:pb-0">
                {section.tone === 'imported' && !job.archive ? item.text : <PathText path={item.text} />}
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
  onRetry,
  onSource,
  onClose,
}: {
  job: ImportJob
  onResultShown: (id: string) => void
  onAgain: () => void
  onRetry: () => void
  onSource?: () => void
  onClose: () => void
}) {
  const copy = useCopy(importDialogCopy)
  const source = useCopy(sourcesCopy)
  const title = job.archive ? source.archive : copyOf(addCopy).title

  const running = isImportRunning(job)
  const back = job.archive && (job.skipped.length || job.state !== 'done') ? onSource : undefined
  useEffect(() => {
    if (!running) onResultShown(job.id)
  }, [running, job.id, onResultShown])
  return (
    <>
      <DialogTitle className="sr-only">{title}</DialogTitle>
      <PaletteHeader title={title} description={<PathText path={job.dir} />} />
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
            {!job.archive ? (
              <Button variant="outline" onClick={onAgain}>
                {copyOf(addCopy).add}
              </Button>
            ) : null}
            <Button variant="ghost" onClick={onClose}>
              {copy.background}
            </Button>
            <Button variant="outline" onClick={() => void cancelImport()}>
              {copy.stop}
            </Button>
          </>
        ) : (
          <>
            {!job.operation && (job.state !== 'done' || job.skipped.some((item) => item.kind === 'problem')) ? (
              <Button variant="outline" onClick={onRetry}>
                {copyOf(addCopy).retry}
              </Button>
            ) : null}
            {!job.archive ? (
              <Button variant="outline" onClick={onAgain}>
                {copy.importOther}
              </Button>
            ) : null}
            <Button variant={back ? 'outline' : 'default'} onClick={onClose}>
              {copy.done}
            </Button>
            {back ? (
              <Button
                onClick={() => {
                  onClose()
                  back()
                }}
              >
                {source.back}
              </Button>
            ) : null}
          </>
        )}
      </CommandFooter>
    </>
  )
}

function ImportBody({
  job,
  options,
  onSource,
  onResultShown,
  onLeaveResult,
  onClose,
}: {
  job: ImportJob | null
  options: AddOptions
  onSource?: () => void
  onResultShown: (id: string) => void
  onLeaveResult: () => void
  onClose: () => void
}) {
  const [retry, setRetry] = useState<Pick<ImportJob, 'dir' | 'projectId'>>()
  const [browsing, setBrowsing] = useState(() => !!options.device || !!options.ids || !opensOnImportJob(job))
  if (job !== null && !browsing) {
    return (
      <JobView
        job={job}
        onSource={onSource}
        onResultShown={onResultShown}
        onRetry={() => {
          onLeaveResult()
          setRetry({ dir: job.dir, projectId: job.projectId })
          setBrowsing(true)
        }}
        onAgain={() => {
          setRetry(undefined)
          onLeaveResult()
          setBrowsing(true)
        }}
        onClose={onClose}
      />
    )
  }
  return (
    <>
      <DialogTitle className="sr-only">{copyOf(addCopy).title}</DialogTitle>
      <AddAssets
        options={retry ? { ...options, projectId: retry.projectId } : options}
        retryDir={retry?.dir}
        importing={isImportRunning(job)}
        onStarted={() => setBrowsing(false)}
      />
    </>
  )
}

export function ImportDialog({
  open,
  options,
  onSource,
  onOpenChange,
}: {
  open: boolean
  options: AddOptions
  onSource?: () => void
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
        <ImportBody
          job={job}
          options={options}
          onSource={onSource}
          onResultShown={onResultShown}
          onLeaveResult={leaveResult}
          onClose={() => change(false)}
        />
      </CommandDialogPopup>
    </CommandDialog>
  )
}
