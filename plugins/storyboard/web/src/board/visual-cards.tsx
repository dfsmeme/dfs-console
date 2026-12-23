import type { VideoPlatform } from '@dfs/contracts'
import { formatList } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { Notice } from '@dfs/ui/components/notice'
import { Button } from '@dfs/ui/components/ui/button'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { assetMediaUrl, assetThumbnailUrl, fetchVisuals, postVisual } from '@/lib/api'
import { subscribeEvents } from '@/lib/events'
import type { PanelView } from '../../../shared/api'
import { type VisualAction, type VisualFile, type VisualView, visualActive } from '../../../shared/visuals'
import { visualsCopy } from '../copy/board/visuals'
import { panelTitle } from './format'
import { visualTitle, visualTone } from './visual-status'

type Copy = typeof visualsCopy.zh | typeof visualsCopy.en

const PLATFORM_NAMES: Record<VideoPlatform, string> = { fal: 'fal', heygen: 'HeyGen' }

const TERMS: Record<VideoPlatform, string> = {
  fal: 'https://fal.ai/legal/terms-of-service',
  heygen: 'https://www.heygen.com/terms',
}

function FileField({ file, copy }: { file: VisualFile; copy: Copy }) {
  return (
    <>
      <dt>{copy[file.role]}</dt>
      <dd className="flex min-w-0 flex-col gap-1">
        <span>
          {file.name}
          {file.seconds ? ` · ${copy.secondsOf(Math.round(file.seconds * 10) / 10)}` : null}
        </span>
        {file.role === 'audio' ? (
          <audio
            controls
            preload="none"
            src={assetMediaUrl(file.assetId)}
            aria-label={copy.listen(file.name)}
            className="h-8 w-full max-w-sm"
          >
            <track kind="captions" />
          </audio>
        ) : (
          <img
            src={assetThumbnailUrl(file.assetId, true)}
            alt={file.name}
            className="max-h-32 max-w-32 self-start rounded-md bg-muted object-contain"
          />
        )}
      </dd>
    </>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  )
}

function Asked({ job, copy }: { job: VisualView; copy: Copy }) {
  const names = [...job.files.map((file) => copy[file.role]), ...(job.prompt ? [copy.sendsPrompt] : [])]
  return (
    <>
      <dl className="grid min-w-0 grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm wrap-anywhere">
        <Field label={copy.purpose}>{job.purpose}</Field>
        <Field label={copy.platform}>
          <span className="font-medium">{PLATFORM_NAMES[job.platform]}</span> · {job.model}
          {job.test ? <span className="block text-warning-foreground">{copy.test}</span> : null}
        </Field>
        {job.files.map((file) => (
          <FileField key={file.role} file={file} copy={copy} />
        ))}
        {job.prompt ? <Field label={copy.prompt}>{job.prompt}</Field> : null}
        <Field label={copy.seconds}>
          {job.seconds === null ? copy.asAudio : copy.secondsOf(job.seconds)}
          {job.aspect ? ` · ${job.aspect}` : null}
        </Field>
      </dl>
      <p>
        {copy.sends(formatList(names))}
        <br />
        {copy[job.platform]}{' '}
        <a className="underline underline-offset-2" href={TERMS[job.platform]} target="_blank" rel="noreferrer">
          {copy.terms}
        </a>
      </p>
    </>
  )
}

function VisualCard({
  job,
  where,
  busy,
  onAct,
  onOpenPanel,
}: {
  job: VisualView
  where: string | null
  busy: VisualAction | null
  onAct: (action: VisualAction) => void
  onOpenPanel: () => void
}) {
  const copy = useCopy(visualsCopy)
  const button = (action: VisualAction, label: string, main = false) => (
    <BusyButton
      size="xs"
      variant={main ? 'default' : 'outline'}
      loading={busy === action}
      disabled={busy !== null}
      onClick={() => onAct(action)}
      data-testid={`visual-${action}`}
    >
      {label}
    </BusyButton>
  )
  const active = visualActive(job.state)
  return (
    <Notice tone={visualTone(job)} title={visualTitle(job, copy)} testId="visual-card">
      <p className="wrap-anywhere">{[where, job.what].filter(Boolean).join(' · ')}</p>
      {job.problem ? <p className="wrap-anywhere">{job.problem}</p> : null}
      {job.state === 'pending' ? <Asked job={job} copy={copy} /> : null}
      {active && !job.cancel && !job.canCancel ? <p>{copy.giveUpNote}</p> : null}
      {job.leftover ? <p>{copy.leftover}</p> : null}
      <span className="flex flex-wrap gap-1.5">
        {job.state === 'pending' ? (
          <>
            {button('approve', copy.approve, true)}
            {button('reject', copy.reject)}
          </>
        ) : null}
        {active && !job.cancel ? button('cancel', job.canCancel ? copy.cancel : copy.giveUp) : null}
        {job.state === 'pending' || active ? null : button('dismiss', copy.close)}
        {where ? (
          <Button size="xs" variant="ghost" onClick={onOpenPanel}>
            {copy.openPanel}
          </Button>
        ) : null}
      </span>
    </Notice>
  )
}

export function VisualCards({
  panels,
  onOpenPanel,
}: {
  panels: readonly PanelView[]
  onOpenPanel: (id: string) => void
}) {
  const copy = useCopy(visualsCopy)
  const [jobs, setJobs] = useState<readonly VisualView[]>([])
  const [busy, setBusy] = useState<{ id: string; action: VisualAction } | null>(null)
  const reload = useCallback(
    () =>
      fetchVisuals().then(
        (answer) => setJobs(answer.jobs),
        () => {},
      ),
    [],
  )
  useEffect(() => {
    void reload()
    return subscribeEvents(() => void reload())
  }, [reload])
  const act = async (id: string, action: VisualAction) => {
    if (busy) return
    setBusy({ id, action })
    try {
      setJobs((await postVisual(id, action)).jobs)
    } catch (error) {
      toastManager.add({ title: copy.failedAction, description: (error as Error).message, type: 'error' })
      await reload()
    } finally {
      setBusy(null)
    }
  }
  return jobs.map((job) => (
    <VisualCard
      key={job.id}
      job={job}
      where={panels.some((panel) => panel.id === job.panelId) ? panelTitle(panels, job.panelId) : null}
      busy={busy?.id === job.id ? busy.action : null}
      onAct={(action) => void act(job.id, action)}
      onOpenPanel={() => onOpenPanel(job.panelId)}
    />
  ))
}
