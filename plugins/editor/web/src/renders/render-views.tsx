import { ASSETS_PLUGIN_ID, type Engine, engineDirLabel, localized } from '@dfs/contracts'
import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import { Progress } from '@dfs/ui/components/ui/progress'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import {
  Bot,
  Check,
  CircleAlert,
  CircleStop,
  Download,
  FileText,
  Library,
  LoaderCircle,
  MonitorPlay,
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
import { SectionBody, SectionFrame, SectionHeader } from '@/components/section-frame'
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
import { byText, clockText, renderSourceOf, stageSteps } from './renders'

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
    <ol className="flex flex-wrap items-center gap-x-1 gap-y-1.5 text-xs" data-testid="render-stages">
      {steps.map(({ stage, step }, index) => (
        <li key={stage} className="flex items-center gap-1">
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5',
              step === 'current' && 'border-primary bg-primary/8 font-medium text-foreground',
              step === 'done' && 'text-muted-foreground',
              step === 'todo' && 'border-dashed text-muted-foreground/72',
            )}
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
    <SectionFrame data-testid="render-active" {...menuTarget(RENDER_MENU, ACTIVE_RENDER_KEY)}>
      <SectionHeader>
        <MonitorPlay className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate font-semibold text-xs">{copy.renderingTitle(job.round, job.name)}</span>
        <ToneBadge tone="info" className="ml-auto shrink-0">
          <ByIcon by={job.by} />
          {byText(job)}
        </ToneBadge>
      </SectionHeader>
      <SectionBody className="flex flex-col gap-3">
        <StageSteps job={job} />
        {job.percent !== null && job.stage === 'video' ? (
          <Progress value={job.percent} aria-label={copy.frameProgress} data-testid="render-progress" />
        ) : null}
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
          <span className="font-medium" data-testid="render-stage-text">
            {jobStageText(job)}
          </span>
          {job.stage === 'video' && job.frames !== null && job.total !== null ? (
            <span className="text-muted-foreground tabular-nums">{framesText(job.frames, job.total)}</span>
          ) : null}
        </div>
        <p className="text-sm tabular-nums" data-testid="render-time">
          {copy.elapsed(durationText(elapsed))}
          {eta ? <span className="text-muted-foreground">{copy.eta(eta)}</span> : null}
        </p>
        <dl className="flex flex-col">
          <InfoRow label={copy.projectComposition}>{whereText(job)}</InfoRow>
          <SettingsRows engine={job.engine} settings={job.settings} />
          <InfoRow label={copy.video}>
            <PathText path={job.out} />
          </InfoRow>
          {job.note ? <InfoRow label={copy.roundNote}>{job.note}</InfoRow> : null}
          <InfoRow label={copy.startedAt}>{clockText(job.startedAt, now)}</InfoRow>
        </dl>
        <div className="flex flex-wrap items-center gap-2">
          <Hint label={job.phase === 'finishing' ? copy.finishing : null}>
            <Button
              variant={confirm.armed ? 'destructive' : 'outline'}
              size="sm"
              onClick={() => void stop()}
              disabled={job.phase !== 'rendering'}
              data-testid="render-cancel"
            >
              {job.phase === 'canceling' ? <Spinner /> : <CircleStop />}
              {job.phase === 'canceling' ? copy.stopping : confirm.armed ? confirm.label(copy.stop) : copy.stop}
            </Button>
          </Hint>
          {error ? <span className="text-destructive-foreground text-xs">{error}</span> : null}
        </div>
        <LogTail lines={job.logTail} />
      </SectionBody>
    </SectionFrame>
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
  if (store.state === 'stored' && store.assetId) {
    const assetId = store.assetId
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="flex items-center gap-1 text-success-foreground">
          <Check className="size-3.5" />
          {copy.stored}
        </span>
        <Hint label={embedded ? null : NOT_EMBEDDED_JUMP()}>
          <Button
            variant="outline"
            size="xs"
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
        {error ? <span className="text-destructive-foreground">{error}</span> : null}
      </div>
    )
  }
  if (store.state === 'pending' || store.state === 'storing') {
    return (
      <p className="flex items-center gap-1.5 text-muted-foreground text-xs">
        <Spinner className="size-3.5" />
        {copy.storing}
      </p>
    )
  }
  return (
    <Alert variant="warning" data-testid="render-store-problem">
      <CircleAlert />
      <AlertTitle>{copy.storeFailed}</AlertTitle>
      <AlertDescription>
        <p>{store.error ?? copy.unknown}</p>
        <p className={WRAP_AT_PUNCTUATION}>
          <TextWithPath
            text={record.outExists ? copy.inProject(record.out) : copy.gone(record.out)}
            path={record.out}
          />
        </p>
        {record.outExists && store.state === 'failed' ? (
          <Button variant="outline" size="xs" className="mt-1.5" onClick={() => void retry()} disabled={busy}>
            {busy ? <Spinner /> : <RotateCcw />}
            {copy.storeAgain}
          </Button>
        ) : null}
        {error ? <p className="text-destructive-foreground">{error}</p> : null}
      </AlertDescription>
    </Alert>
  )
}

function DoneRecord({
  record,
  latest,
  changed,
  now,
  remote,
}: {
  record: RenderRecord
  latest: boolean
  changed: boolean | null
  now: number
  remote: string | null
}) {
  const copy = useCopy(renderViewsCopy)

  const visible = useHostVisible()
  const source = remote ? null : renderSourceOf(record)
  const media = record.media
  return (
    <div className="flex flex-col gap-3">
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
      ) : (
        <Alert variant="warning">
          <CircleAlert />
          <AlertDescription>
            <TextWithPath text={copy.cantPlay(record.out)} path={record.out} />
          </AlertDescription>
        </Alert>
      )}
      {latest && changed ? (
        <p className={cn('text-warning-foreground text-xs', WRAP_AT_PUNCTUATION)}>{copy.stale}</p>
      ) : null}
      <dl className="flex flex-col">
        <InfoRow label={copy.outName}>{record.name}.mp4</InfoRow>
        <InfoRow label={copy.projectComposition}>{whereText(record)}</InfoRow>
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
        <SettingsRows engine={record.engine} settings={record.settings} />
        <InfoRow label={copy.roundNote}>
          {record.note || <span className="text-muted-foreground">{copy.notFilled}</span>}
        </InfoRow>
        <InfoRow label={copy.by}>{byText(record)}</InfoRow>
        <InfoRow label={copy.finishedAt}>
          {copy.finishedTook(clockText(record.finishedAt, now), durationText(record.finishedAt - record.startedAt))}
        </InfoRow>
        <InfoRow label={copy.pathInProject}>
          <TextWithPath text={record.outExists ? record.out : copy.goneOut(record.out)} path={record.out} />
        </InfoRow>
      </dl>
      {remote ? null : <StoreRow record={record} />}
      {source ? (
        <div>
          <Button variant="outline" size="sm" render={<a href={source.download} download={`${record.name}.mp4`} />}>
            <Download />
            {copy.download}
          </Button>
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
      {record.logTail.length ? (
        <div className="flex flex-col gap-1">
          <p className="text-muted-foreground text-xs">
            {copy.logLast(Math.min(LOG_LINES_SHOWN, record.logTail.length))}
          </p>
          <Detail className="max-h-64 text-[11px]">{record.logTail.slice(-LOG_LINES_SHOWN).join('\n')}</Detail>
        </div>
      ) : null}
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
      <dl className="flex flex-col">
        <InfoRow label={copy.target}>{copy.roundName(record.round, record.name)}</InfoRow>
        <InfoRow label={copy.projectComposition}>{whereText(record)}</InfoRow>
        <SettingsRows engine={record.engine} settings={record.settings} />
        <InfoRow label={copy.roundNote}>
          {record.note || <span className="text-muted-foreground">{copy.notFilled}</span>}
        </InfoRow>
        <InfoRow label={copy.by}>{byText(record)}</InfoRow>
        <InfoRow label={copy.took}>{durationText(record.finishedAt - record.startedAt)}</InfoRow>
      </dl>
    </div>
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
    <SectionFrame data-testid="render-record" data-result={record.result} {...menuTarget(RENDER_MENU, record.id)}>
      <SectionHeader>
        <span className="min-w-0 truncate font-semibold text-xs">
          {recordTitle(record)} · {record.name}
        </span>
        <ToneBadge tone={RESULT_TONES[record.result]} className="ml-auto shrink-0">
          {localized(RESULT_LABELS[record.result])}
        </ToneBadge>
      </SectionHeader>
      <SectionBody>
        {record.result === 'done' ? (
          <DoneRecord record={record} latest={latest} changed={changed} now={now} remote={remote} />
        ) : record.result === 'failed' ? (
          <FailedRecord record={record} onRetry={onRetry} />
        ) : (
          <div className="flex flex-col gap-3">
            <p className={cn('text-muted-foreground text-sm', WRAP_AT_PUNCTUATION)}>
              {clockText(record.finishedAt, now)} {copy.canceled}
            </p>
            <dl className="flex flex-col">
              <InfoRow label={copy.projectComposition}>{whereText(record)}</InfoRow>
              <SettingsRows engine={record.engine} settings={record.settings} />
            </dl>
            <div>
              <Button variant="outline" size="sm" onClick={onRetry}>
                <RotateCcw />
                {copy.rerender}
              </Button>
            </div>
          </div>
        )}
      </SectionBody>
    </SectionFrame>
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
    <SectionFrame data-testid="render-history">
      <SectionHeader>
        <span className="font-semibold text-xs">{copy.records}</span>
        <span className="ml-auto shrink-0 text-muted-foreground text-xs">{copy.times(records.length)}</span>
      </SectionHeader>
      {records.length === 0 ? (
        <SectionBody>
          <p className="text-muted-foreground text-xs">{copy.noRecords}</p>
        </SectionBody>
      ) : (
        <ul className="flex flex-col divide-y">
          {records.map((record) => (
            <li key={record.id}>
              <button
                type="button"
                onClick={() => onSelect(record.id)}
                className={cn(
                  'flex w-full flex-col gap-0.5 px-3 py-2 text-left outline-none transition-colors hover:bg-accent/60 focus-visible:bg-accent',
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
                    {localized(RESULT_LABELS[record.result])}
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
    </SectionFrame>
  )
}
