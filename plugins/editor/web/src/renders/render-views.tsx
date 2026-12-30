import { ASSETS_PLUGIN_ID, type Engine, engineDirLabel, localized } from '@dfs/contracts'
import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@dfs/ui/components/ui/collapsible'
import { Progress } from '@dfs/ui/components/ui/progress'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import {
  Bot,
  Check,
  ChevronRight,
  CircleAlert,
  CircleStop,
  Download,
  FileText,
  Library,
  LoaderCircle,
  RotateCcw,
  Send,
  UserRound,
} from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { FailureDetail } from '@/components/failure-detail'
import { Hint } from '@/components/hint'
import { menuTarget } from '@/components/page-menu'
import { Detail } from '@/components/page-shell'
import { PathText, TextWithPath } from '@/components/path-text'
import { type Tone, ToneBadge } from '@/components/tone'
import { appUrl } from '@/lib/app-url'
import { embedded, openViewInHost, useHostVisible } from '@/lib/host'
import { WRAP_AT_PUNCTUATION } from '@/lib/text'
import { useArmed } from '@/lib/use-armed'
import { NOT_EMBEDDED_JUMP } from '@/viewer/viewer'
import { ViewerPlayer } from '@/viewer/viewer-player'
import {
  durationText,
  etaText,
  fpsText,
  framesText,
  jobStageText,
  loudnessText,
  qualityText,
  RESULT_LABELS,
  recordTitle,
  resolutionText,
  sizeText,
  whereText,
} from '../../../shared/render-text'
import {
  RENDER_STAGE_LABELS,
  type RenderJob,
  type RenderRecord,
  type RenderSettings,
  stageLabel,
} from '../../../shared/renders'
import { renderViewsCopy } from '../copy/renders/render-views'
import { cancelRender, HANDED_OFF, handOffFailure, renderLogUrl, storeRenderAgain } from './api'
import { ACTIVE_RENDER_KEY, NOT_EMBEDDED_HANDOFF, RENDER_MENU } from './render-menu'
import { byText, clockText, renderSourceOf, stageSteps, storeStatusOf } from './renders'

const RESULT_TONES: Record<RenderRecord['result'], Tone> = { done: 'success', failed: 'danger', canceled: 'muted' }
const LOG_LINES_SHOWN = 12

function ByIcon({ by }: { by: RenderRecord['by'] }) {
  const Icon = by === 'agent' ? Bot : UserRound
  return <Icon className="size-3.5 shrink-0" aria-hidden />
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-2 py-0.5 text-xs">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}

function SettingsRows({ engine, settings }: { engine: Engine | null; settings: RenderSettings | null }) {
  const copy = useCopy(renderViewsCopy)

  if (!engine || !settings) return null
  return (
    <>
      <InfoRow label={copy.resolutionSetting}>{resolutionText(settings)}</InfoRow>
      <InfoRow label={copy.fpsSetting}>{fpsText(engine, settings)}</InfoRow>
      <InfoRow label={copy.qualitySetting}>{qualityText(engine, settings)}</InfoRow>
      <InfoRow label={copy.loudnessSetting}>{loudnessText(settings)}</InfoRow>
    </>
  )
}

function LogTail({ lines }: { lines: readonly string[] }) {
  const copy = useCopy(renderViewsCopy)

  if (!lines.length) return <p className="text-muted-foreground text-xs">{copy.noLog}</p>
  return <FailureDetail detail={lines.slice(-LOG_LINES_SHOWN).join('\n')} label={copy.logTail} testId="render-log" />
}

function StageSteps({ job }: { job: RenderJob }) {
  const steps = stageSteps(job)
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" data-testid="render-stages">
      {steps.map(({ stage, step }, index) => (
        <li key={stage} className="flex items-center gap-2">
          <span
            className={cn(
              'inline-flex items-center gap-1',
              step === 'current' ? 'font-medium text-foreground' : 'text-muted-foreground',
            )}
            aria-current={step === 'current' ? 'step' : undefined}
            data-step={step}
          >
            {step === 'done' ? <Check className="size-3" /> : null}
            {step === 'current' ? <LoaderCircle className="size-3 animate-spin" /> : null}
            {localized(RENDER_STAGE_LABELS[stage])}
          </span>
          {index < steps.length - 1 ? <span className="h-px w-3 bg-border" aria-hidden /> : null}
        </li>
      ))}
    </ol>
  )
}

function Heading({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center gap-2">
      <h2 className="min-w-0 truncate font-semibold text-sm">{title}</h2>
      {children}
    </div>
  )
}

export function ActiveRender({ job, now }: { job: RenderJob; now: number }) {
  const copy = useCopy(renderViewsCopy)

  const confirm = useArmed()
  const [error, setError] = useState<string | null>(null)
  const elapsed = now - job.startedAt
  const eta = etaText(job.etaMs)
  const stop = async () => {
    if (!confirm.armed) {
      confirm.arm()
      return
    }
    confirm.disarm()
    setError(null)
    const result = await cancelRender().catch((caught: Error) => ({ ok: false as const, error: caught.message }))
    if (!result.ok) setError(result.error)
  }
  return (
    <section
      className="flex flex-col gap-3 border-b pb-4 last:border-b-0 last:pb-0"
      id="render-active"
      tabIndex={-1}
      data-testid="render-active"
      {...menuTarget(RENDER_MENU, ACTIVE_RENDER_KEY)}
    >
      <Heading title={copy.renderingTitle(job.round, job.name)}>
        <span className="flex shrink-0 items-center gap-1 text-muted-foreground text-xs">
          <ByIcon by={job.by} />
          {byText(job)}
        </span>
        <Hint label={job.phase === 'finishing' ? copy.finishing : null} className="ms-auto">
          <Button
            variant={confirm.armed ? 'destructive' : 'outline'}
            size="sm"
            className="ms-auto shrink-0"
            onClick={() => void stop()}
            disabled={job.phase !== 'rendering'}
            data-testid="render-cancel"
          >
            {job.phase === 'canceling' ? <Spinner /> : <CircleStop />}
            {job.phase === 'canceling' ? copy.stopping : confirm.armed ? confirm.label(copy.stop) : copy.stop}
          </Button>
        </Hint>
      </Heading>
      {error ? <p className="text-destructive-foreground text-xs">{error}</p> : null}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
          <span className="font-semibold text-base" data-testid="render-stage-text">
            {jobStageText(job)}
          </span>
          {job.stage === 'video' && job.frames !== null && job.total !== null ? (
            <span className="text-muted-foreground text-xs">{framesText(job.frames, job.total)}</span>
          ) : null}
          <span className="ms-auto text-xs" data-testid="render-time">
            {copy.elapsed(durationText(elapsed))}
            {eta ? <span className="text-muted-foreground">{copy.eta(eta)}</span> : null}
          </span>
        </div>
        {job.percent !== null && job.stage === 'video' ? (
          <Progress value={job.percent} aria-label={copy.frameProgress} data-testid="render-progress" />
        ) : null}
        <StageSteps job={job} />
      </div>
      <Collapsible>
        <CollapsibleTrigger
          render={
            <Button variant="ghost" size="xs" className="-ms-1.5 text-muted-foreground aria-expanded:*:rotate-90" />
          }
        >
          <ChevronRight />
          {copy.details}
        </CollapsibleTrigger>
        <CollapsiblePanel>
          <dl className="flex flex-col pt-2">
            <InfoRow label={copy.projectComposition}>{whereText(job)}</InfoRow>
            <SettingsRows engine={job.engine} settings={job.settings} />
            <InfoRow label={copy.video}>
              <PathText path={job.out} />
            </InfoRow>
            {job.note ? <InfoRow label={copy.roundNote}>{job.note}</InfoRow> : null}
            <InfoRow label={copy.startedAt}>{clockText(job.startedAt, now)}</InfoRow>
          </dl>
          <LogTail lines={job.logTail} />
        </CollapsiblePanel>
      </Collapsible>
    </section>
  )
}

function OpenInAssets({ record }: { record: RenderRecord }) {
  const copy = useCopy(renderViewsCopy)
  const [error, setError] = useState<string | null>(null)
  const assetId = record.store.assetId
  if (record.store.state !== 'stored' || !assetId) return null
  return (
    <>
      <Hint label={embedded ? null : NOT_EMBEDDED_JUMP()}>
        <Button
          variant="outline"
          size="sm"
          disabled={!embedded}
          onClick={() =>
            openViewInHost({ plugin: ASSETS_PLUGIN_ID, params: { asset: assetId } }).catch((caught: Error) =>
              setError(caught.message),
            )
          }
          data-testid="render-open-library"
        >
          <Library />
          {copy.openInAssets}
        </Button>
      </Hint>
      {error ? <span className="basis-full text-destructive-foreground text-xs">{error}</span> : null}
    </>
  )
}

function StoreRow({ record }: { record: RenderRecord }) {
  const copy = useCopy(renderViewsCopy)

  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const store = record.store
  const retry = async () => {
    setBusy(true)
    setError(null)
    const result = await storeRenderAgain(record.id).catch((caught: Error) => ({
      ok: false as const,
      error: caught.message,
    }))
    setBusy(false)
    if (!result.ok) setError(result.error)
  }
  const { status, problem, showPath, retry: canRetry } = storeStatusOf(record)
  const Icon = problem ? CircleAlert : status === 'stored' ? Check : Spinner
  const tone = problem
    ? 'text-warning-foreground'
    : status === 'stored'
      ? 'text-success-foreground'
      : 'text-muted-foreground'
  return (
    <div
      role="status"
      className="flex min-w-0 items-start gap-1.5 text-sm"
      data-testid={problem ? 'render-store-problem' : 'render-store-status'}
    >
      <Icon className={cn('mt-0.5 size-4 shrink-0', tone)} aria-hidden />
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <span className={cn('font-medium', tone)}>{copy[status]}</span>
        {store.state === 'failed' ? <span className="min-w-0 break-words">{store.error ?? copy.unknown}</span> : null}
        {showPath ? (
          <p className={cn('min-w-0 text-muted-foreground text-xs', WRAP_AT_PUNCTUATION)}>
            <TextWithPath
              text={record.outExists ? copy.inProject(record.out) : copy.gone(record.out)}
              path={record.out}
            />
          </p>
        ) : null}
        {canRetry ? (
          <Button variant="outline" size="xs" onClick={() => void retry()} disabled={busy}>
            {busy ? <Spinner /> : <RotateCcw />}
            {copy.storeAgain}
          </Button>
        ) : null}
        {error && error !== store.error && store.state === 'failed' ? (
          <p className="basis-full break-words text-destructive-foreground">{error}</p>
        ) : null}
      </div>
    </div>
  )
}

function DoneRecord({
  record,
  latest,
  changed,
  remote,
}: {
  record: RenderRecord
  latest: boolean
  changed: boolean | null
  remote: string | null
}) {
  const copy = useCopy(renderViewsCopy)

  const visible = useHostVisible()
  const source = remote ? null : renderSourceOf(record)
  const media = record.media
  return (
    <div className="flex flex-col gap-3">
      {remote ? null : <StoreRow record={record} />}
      {latest && changed ? (
        <p className={cn('text-warning-foreground text-xs', WRAP_AT_PUNCTUATION)}>{copy.stale}</p>
      ) : null}
      {remote ? (
        <figure className="flex flex-col gap-1.5" data-testid="remote-render-thumbnail">
          <img
            src={appUrl(`api/renders/${encodeURIComponent(record.id)}/thumbnail`)}
            alt={record.name}
            className="max-h-90 w-fit max-w-full rounded-md border bg-muted object-contain"
          />
          <figcaption className={cn('text-muted-foreground text-xs', WRAP_AT_PUNCTUATION)}>
            {copy.watchThere(remote)}
          </figcaption>
        </figure>
      ) : source ? (
        <ViewerPlayer
          key={source.url}
          kind="video"
          title={record.name}
          source={{
            url: source.url,
            originalUrl: source.url,
            original: true,
            canToggle: false,
            originalBlocked: copy.noPreview,
            note: source.note,
            notePath: source.notePath,
            waiting: null,
            compressed: null,
            gone: false,
          }}
          aspect={media?.width && media.height ? media.width / media.height : null}
          fps={media?.fps ?? 30}
          knownDuration={media?.duration ?? null}
          marks={[]}
          loop={null}
          loopCandidate={null}
          onLoop={() => {}}
          startOfHighlight={null}
          seek={null}
          visible={visible}
          waveformUrl={null}
          onOriginal={() => {}}
          wholeFile
        />
      ) : null}
      {source ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" render={<a href={source.download} download={`${record.name}.mp4`} />}>
            <Download />
            {copy.download}
          </Button>
          <OpenInAssets record={record} />
        </div>
      ) : null}
    </div>
  )
}

function FailedRecord({ record, onRetry }: { record: RenderRecord; onRetry: () => void }) {
  const copy = useCopy(renderViewsCopy)

  const [note, setNote] = useState<{ tone: 'info' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const handOff = async () => {
    setBusy(true)
    setNote(null)
    try {
      await handOffFailure(record)
      setNote({ tone: 'info', text: HANDED_OFF() })
    } catch (caught) {
      setNote({ tone: 'error', text: (caught as Error).message })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <Alert variant="error" data-testid="render-failure">
        <CircleAlert />
        <AlertTitle>
          {copy.failed}
          {record.failure?.stage ? ` · ${stageLabel(record.failure.stage)}` : ''}
        </AlertTitle>
        <AlertDescription>{record.failure?.reason ?? copy.unknown}</AlertDescription>
      </Alert>
      <div className="flex flex-wrap items-center gap-2">
        <Hint label={embedded ? null : NOT_EMBEDDED_HANDOFF}>
          <Button size="sm" onClick={() => void handOff()} disabled={!embedded || busy} data-testid="render-handoff">
            {busy ? <Spinner /> : <Send />}
            {copy.hand}
          </Button>
        </Hint>
        <Button variant="outline" size="sm" onClick={onRetry} data-testid="render-retry">
          <RotateCcw />
          {copy.retry}
        </Button>
        {record.hasLog ? (
          <Button
            variant="ghost"
            size="sm"
            render={<a href={renderLogUrl(record.id)} target="_blank" rel="noreferrer" />}
          >
            <FileText />
            {copy.fullLog}
          </Button>
        ) : null}
      </div>
      {note ? (
        <p
          className={cn(
            'text-xs',
            WRAP_AT_PUNCTUATION,
            note.tone === 'error' ? 'text-destructive-foreground' : 'text-muted-foreground',
          )}
        >
          {note.text}
        </p>
      ) : null}
      {record.logTail.length ? (
        <div className="flex flex-col gap-1">
          <p className="text-muted-foreground text-xs">
            {copy.logLast(Math.min(LOG_LINES_SHOWN, record.logTail.length))}
          </p>
          <Detail className="max-h-64">{record.logTail.slice(-LOG_LINES_SHOWN).join('\n')}</Detail>
        </div>
      ) : null}
    </div>
  )
}

export function RecordFacts({ record, now }: { record: RenderRecord; now: number }) {
  const copy = useCopy(renderViewsCopy)

  const media = record.media
  const done = record.result === 'done'
  return (
    <section className="flex flex-col gap-1.5" data-testid="render-facts">
      <Heading title={done ? copy.videoInfo : copy.runInfo}>
        <span className="ms-auto text-muted-foreground text-xs">{recordTitle(record)}</span>
      </Heading>
      <dl className="flex flex-col">
        {done ? (
          <>
            <InfoRow label={copy.duration}>
              {media?.duration !== null && media?.duration !== undefined
                ? durationText(media.duration * 1000)
                : copy.readFailed}
            </InfoRow>
            <InfoRow label={copy.resolution}>
              {media?.width && media.height
                ? `${media.width}×${media.height}${media.fps ? ` · ${media.fps} fps` : ''}`
                : copy.readFailed}
            </InfoRow>
            <InfoRow label={copy.size}>{media ? sizeText(media.size) : copy.readFailed}</InfoRow>
            <InfoRow label={copy.loudness}>
              {media?.lufs !== null && media?.lufs !== undefined
                ? `${media.lufs.toFixed(1)} LUFS${media.truePeak !== null ? copy.peak(media.truePeak.toFixed(1)) : ''}`
                : copy.silent}
            </InfoRow>
            <InfoRow label={copy.outName}>{record.name}.mp4</InfoRow>
          </>
        ) : (
          <InfoRow label={copy.target}>{copy.roundName(record.round, record.name)}</InfoRow>
        )}
        <InfoRow label={copy.projectComposition}>{whereText(record)}</InfoRow>
        <SettingsRows engine={record.engine} settings={record.settings} />
        <InfoRow label={copy.roundNote}>
          {record.note || <span className="text-muted-foreground">{copy.notFilled}</span>}
        </InfoRow>
        <InfoRow label={copy.by}>{byText(record)}</InfoRow>
        <InfoRow label={copy.finishedAt}>
          {copy.finishedTook(clockText(record.finishedAt, now), durationText(record.finishedAt - record.startedAt))}
        </InfoRow>
        {done ? (
          <InfoRow label={copy.pathInProject}>
            <TextWithPath text={record.outExists ? record.out : copy.goneOut(record.out)} path={record.out} />
          </InfoRow>
        ) : null}
      </dl>
    </section>
  )
}

export function RecordView({
  record,
  latest,
  changed,
  now,
  onRetry,
  remote = null,
}: {
  record: RenderRecord
  latest: boolean
  changed: boolean | null
  now: number
  onRetry: () => void
  remote?: string | null
}) {
  const copy = useCopy(renderViewsCopy)

  return (
    <section
      className="flex flex-col gap-3"
      id="render-record"
      tabIndex={-1}
      data-testid="render-record"
      data-result={record.result}
      {...menuTarget(RENDER_MENU, record.id)}
    >
      <Heading title={`${recordTitle(record)} · ${record.name}`}>
        <ToneBadge tone={RESULT_TONES[record.result]} className="shrink-0">
          {record.result === 'done' ? copy.rendered : localized(RESULT_LABELS[record.result])}
        </ToneBadge>
      </Heading>
      {record.result === 'done' ? (
        <DoneRecord record={record} latest={latest} changed={changed} remote={remote} />
      ) : record.result === 'failed' ? (
        <FailedRecord record={record} onRetry={onRetry} />
      ) : (
        <>
          <p className={cn('text-muted-foreground text-sm', WRAP_AT_PUNCTUATION)}>
            {clockText(record.finishedAt, now)} {copy.canceled}
          </p>
          <div>
            <Button variant="outline" size="sm" onClick={onRetry}>
              <RotateCcw />
              {copy.rerender}
            </Button>
          </div>
        </>
      )}
    </section>
  )
}

export function RenderHistory({
  records,
  selected,
  onSelect,
  now,
}: {
  records: readonly RenderRecord[]
  selected: string | null
  onSelect: (id: string) => void
  now: number
}) {
  const copy = useCopy(renderViewsCopy)

  return (
    <section className="flex flex-col gap-1.5" id="render-history" tabIndex={-1} data-testid="render-history">
      <Heading title={copy.records}>
        <span className="ms-auto shrink-0 text-muted-foreground text-xs">{copy.times(records.length)}</span>
      </Heading>
      {records.length === 0 ? (
        <p className="text-muted-foreground text-xs">{copy.noRecords}</p>
      ) : (
        <ul className="-mx-2 flex flex-col gap-0.5">
          {records.map((record) => (
            <li key={record.id}>
              <button
                type="button"
                onClick={() => onSelect(record.id)}
                className={cn(
                  'flex w-full flex-col gap-0.5 rounded-lg px-2 py-1.5 text-left outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring',
                  record.id === selected && 'bg-accent',
                )}
                aria-current={record.id === selected || undefined}
                data-testid="render-history-row"
                {...menuTarget(RENDER_MENU, record.id)}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {record.result === 'done' ? (
                    <span className="shrink-0 font-mono text-muted-foreground text-xs tabular-nums">
                      r{record.round}
                    </span>
                  ) : (
                    <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                      {copy.attempt(record.attempt)}
                    </span>
                  )}
                  <span
                    className={cn(
                      'min-w-0 truncate font-medium text-sm',
                      record.result !== 'done' && 'text-muted-foreground line-through',
                    )}
                  >
                    {record.name}
                  </span>
                  <ToneBadge tone={RESULT_TONES[record.result]} className="ml-auto shrink-0">
                    {record.result === 'done' ? copy.rendered : localized(RESULT_LABELS[record.result])}
                  </ToneBadge>
                </span>
                <span className="flex min-w-0 items-center gap-1 text-muted-foreground text-xs">
                  <ByIcon by={record.by} />
                  <span className="truncate">
                    {byText(record)}
                    {record.dir !== null ? ` · ${engineDirLabel(record.dir)}` : ''} ·{' '}
                    {clockText(record.finishedAt, now)} · {durationText(record.finishedAt - record.startedAt)}
                  </span>
                </span>
                {record.note ? <span className="truncate text-xs">{record.note}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
