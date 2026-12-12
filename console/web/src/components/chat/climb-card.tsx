import { CLIMB_SEVERITY_NAMES, copyOf, formatList, localized } from '@dfs/contracts'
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
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDown, GitCompare, ListChecks, Mountain, Play, RotateCw, Square, Trash2 } from 'lucide-react'
import { useContext, useState } from 'react'
import {
  activeRound,
  climbAction,
  countsLabel,
  roundName,
  scopeNames,
  statusLabel,
  trendMax,
  useClimb,
} from '@/lib/climbs'
import { useProviders } from '@/lib/providers'
import { openViewRequest } from '@/lib/view-bridge'
import type { CardItem } from '../../../../shared/api'
import {
  CLIMB_PART_PARAM,
  CLIMB_ROUND_STATUS_NAMES,
  CLIMB_SUMMARY_PART,
  type ClimbAgent,
  type ClimbRoundView,
  type ClimbView,
} from '../../../../shared/climbs'
import { climbCardCopy } from '../../copy/components/chat/climb-card'
import { useCopy } from '../../lib/language'
import { ClimbSetup } from './climb-setup'
import { ConversationProjectContext, ViewOwnerContext } from './markdown'
import { ImageLightbox, lightboxImages } from './tool-images'

type Tone = 'info' | 'warning' | 'success' | 'error' | 'outline'

function toneOf(climb: ClimbView): Tone {
  if (climb.status === 'running') return 'info'
  if (climb.status === 'interrupted') return 'warning'
  if (climb.status === 'stopped') return climb.stopReason === 'failed' ? 'error' : 'success'
  return 'outline'
}

const SEVERITY_TONE = { critical: 'error', major: 'warning', minor: 'outline' } as const
const SEVERITY_BAR = { critical: 'bg-destructive', major: 'bg-warning', minor: 'bg-muted-foreground/40' } as const

function useAgentName() {
  const providers = useProviders().response?.providers
  return (agent: ClimbAgent) => {
    const status = providers?.find((each) => each.id === agent.provider)
    const model = status?.models.find((each) => each.id === agent.model)?.name ?? agent.model
    return `${status?.name ?? agent.provider} · ${model}`
  }
}

function useRun(onClimb: (climb: ClimbView) => void) {
  const copy = useCopy(climbCardCopy)

  const [pending, setPending] = useState<string | null>(null)
  const run = async (label: string, work: () => Promise<ClimbView>) => {
    setPending(label)
    try {
      onClimb(await work())
      return true
    } catch (error) {
      toastManager.add({ title: copy.failedTitle(label), description: (error as Error).message, type: 'error' })
      return false
    } finally {
      setPending(null)
    }
  }
  return { pending, run }
}

function useOpenCompare(climb: ClimbView) {
  const copy = useCopy(climbCardCopy)

  const owner = useContext(ViewOwnerContext)
  const projectId = useContext(ConversationProjectContext)
  if (!climb.target.window || owner === null) return null
  const window = climb.target.window
  return () => {
    const outcome = openViewRequest(owner, {
      plugin: climb.target.plugin,
      window,
      key: climb.id,
      title: `${climb.title} · ${climb.target.result === 'proposal' ? copy.proposals : copy.compare}`,
      ...(projectId ? { project: projectId } : {}),
    })
    if (outcome) toastManager.add({ title: copy.openFailed, description: outcome, type: 'error' })
  }
}

function hasProposals(climb: ClimbView) {
  return (
    climb.target.result === 'proposal' &&
    (climb.status === 'stopped' || climb.status === 'interrupted') &&
    climb.rounds.some((round) => round.n > 0 && round.content)
  )
}

function Trend({ rounds, recommended }: { rounds: readonly ClimbRoundView[]; recommended: number | null }) {
  const judged = rounds.filter((round) => round.counts)
  if (!judged.length) return null
  const max = trendMax(judged)
  return (
    <div className="flex items-end gap-2 overflow-x-auto pb-0.5" data-climb-trend>
      {judged.map((round) => {
        const counts = round.counts as NonNullable<ClimbRoundView['counts']>
        return (
          <div key={round.n} className="flex w-12 shrink-0 flex-col items-center gap-1" title={countsLabel(counts)}>
            <div className="flex h-16 w-5 flex-col-reverse overflow-hidden rounded-sm bg-muted">
              {(['critical', 'major', 'minor'] as const).map((severity) =>
                counts[severity] ? (
                  <div
                    key={severity}
                    className={SEVERITY_BAR[severity]}
                    style={{ height: `${(counts[severity] / max) * 100}%` }}
                  />
                ) : null,
              )}
            </div>
            <span
              className={cn(
                'whitespace-nowrap text-[0.6875rem] tabular-nums',
                round.n === recommended ? 'font-medium text-foreground' : 'text-muted-foreground',
              )}
            >
              {roundName(round)}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function RoundDetail({
  climb,
  round,
  pending,
  run,
}: {
  climb: ClimbView
  round: ClimbRoundView
  pending: string | null
  run: ReturnType<typeof useRun>['run']
}) {
  const copy = useCopy(climbCardCopy)

  const [index, setIndex] = useState<number | null>(null)
  const [note, setNote] = useState(round.note ?? '')
  const images = lightboxImages(round.frames.map((frame) => ({ ...frame, caption: frame.label })))
  return (
    <div className="flex flex-col gap-2 px-3 pt-1 pb-3 text-sm" data-climb-round-detail={round.n}>
      {round.changes ? (
        <p className="select-text whitespace-pre-wrap text-muted-foreground text-xs">{round.changes}</p>
      ) : null}
      {round.error ? <p className="select-text text-destructive-foreground text-xs">{round.error}</p> : null}
      {round.issues?.length ? (
        <ul className="flex flex-col gap-1">
          {round.issues.map((issue) => (
            <li
              key={`${issue.severity}:${issue.scope}:${issue.at}:${issue.text}`}
              className="flex items-start gap-2 text-xs"
            >
              <Badge variant={SEVERITY_TONE[issue.severity]} size="sm" className="mt-px shrink-0">
                {copyOf(CLIMB_SEVERITY_NAMES)[issue.severity]}
              </Badge>
              <span className="min-w-0 select-text">
                {issue.scope || issue.at !== null ? (
                  <span className="text-muted-foreground">
                    {[issue.scope, issue.at !== null ? copy.seconds(issue.at) : null].filter(Boolean).join(' · ')}
                    {copy.colon}
                  </span>
                ) : null}
                {issue.text}
              </span>
            </li>
          ))}
        </ul>
      ) : round.issues ? (
        <p className="text-muted-foreground text-xs">{copy.noIssues}</p>
      ) : null}
      {round.review ? (
        <p className="select-text text-muted-foreground text-xs">
          {copy.overall}
          {round.review}
        </p>
      ) : null}
      {round.frames.length ? (
        <div className="flex gap-1.5 overflow-x-auto pb-1" data-climb-frames>
          {round.frames.map((frame, at) => (
            <button
              key={frame.hash}
              type="button"
              className="shrink-0 overflow-hidden rounded-md border outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              title={frame.label}
              onClick={() => setIndex(at)}
            >
              <img src={images[at]?.src} alt={frame.label} loading="lazy" className="h-20 w-auto bg-muted" />
            </button>
          ))}
        </div>
      ) : null}
      {round.content ? (
        <details className="text-xs" data-climb-content>
          <summary className="cursor-pointer text-muted-foreground">{copy.roundLook}</summary>
          <pre className="mt-1 max-h-60 select-text overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2 font-sans text-xs">
            {round.content}
          </pre>
        </details>
      ) : null}
      {round.failed !== null && round.report ? (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">
            {climb.target.result === 'proposal' ? copy.checks : copy.metricChecks}
            {copy.failedCount(round.failed)}
          </summary>
          <pre className="mt-1 max-h-60 select-text overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2 font-mono text-[0.6875rem]">
            {round.report}
          </pre>
        </details>
      ) : null}
      {climb.status !== 'closed' ? (
        <div className="flex items-start gap-1.5">
          <Textarea
            aria-label={copy.notes}
            placeholder={copy.notes}
            rows={1}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className="min-h-0 flex-1"
          />
          <Button
            variant="outline"
            size="sm"
            className="mt-0.5"
            disabled={pending !== null || note.trim() === (round.note ?? '')}
            onClick={() =>
              void run(copy.saveNotes, () => climbAction(climb.id, `rounds/${round.n}/note`, { text: note.trim() }))
            }
          >
            {copy.save}
          </Button>
        </div>
      ) : null}
      <ImageLightbox images={images} index={index} onIndex={setIndex} />
    </div>
  )
}

function RoundRow({
  climb,
  round,
  active,
  summary,
  pending,
  run,
}: {
  climb: ClimbView
  round: ClimbRoundView
  active: boolean
  summary: boolean
  pending: string | null
  run: ReturnType<typeof useRun>['run']
}) {
  const copy = useCopy(climbCardCopy)

  const [open, setOpen] = useState(false)
  const recommended = climb.recommended?.n === round.n
  const picked = climb.picked === round.n
  const canPick =
    summary &&
    climb.target.result === 'commit' &&
    round.n > 0 &&
    round.commit &&
    (climb.status === 'stopped' || climb.status === 'interrupted')
  return (
    <li className="border-t first:border-t-0" data-climb-round={round.n}>
      <div className="flex min-h-10 items-center gap-2 px-3 py-1.5">
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-start outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronDown
            aria-hidden="true"
            className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open ? '' : '-rotate-90')}
          />
          <span className="w-12 shrink-0 font-medium text-sm">{roundName(round)}</span>
          {active ? (
            <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
              <Spinner className="size-3" aria-hidden="true" />
              {copyOf(CLIMB_ROUND_STATUS_NAMES)[round.status]}
            </span>
          ) : round.counts ? (
            <span className="truncate text-muted-foreground text-xs tabular-nums">
              {countsLabel(round.counts)}
              {round.failed ? copy.checksFailed(round.failed) : ''}
            </span>
          ) : (
            <span className="text-muted-foreground text-xs">{copyOf(CLIMB_ROUND_STATUS_NAMES)[round.status]}</span>
          )}
        </button>
        {recommended ? (
          <Badge variant="success" size="sm" className="shrink-0">
            {copy.recommended}
          </Badge>
        ) : null}
        {picked ? (
          <Badge variant="info" size="sm" className="shrink-0">
            {climb.merged === round.n ? copy.merged : copy.picked}
          </Badge>
        ) : canPick && climb.picked === null ? (
          <Button
            variant="outline"
            size="xs"
            disabled={pending !== null}
            onClick={() => void run(copy.pickRound, () => climbAction(climb.id, 'pick', { round: round.n }))}
            data-climb-pick={round.n}
          >
            {copy.pickRound}
          </Button>
        ) : null}
      </div>
      {open ? <RoundDetail climb={climb} round={round} pending={pending} run={run} /> : null}
    </li>
  )
}

function CloseButton({
  climb,
  pending,
  run,
}: {
  climb: ClimbView
  pending: string | null
  run: ReturnType<typeof useRun>['run']
}) {
  const copy = useCopy(climbCardCopy)

  const [open, setOpen] = useState(false)
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <Button variant="outline" size="sm" disabled={pending !== null} onClick={() => setOpen(true)} data-climb-close>
        <Trash2 aria-hidden="true" />
        {copy.deleteOthers}
      </Button>
      <AlertDialogPopup className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg leading-7">{copy.deleteOthersTitle}</AlertDialogTitle>
          <AlertDialogDescription>
            {climb.worktree ? copy.worktreeGone(climb.worktree.branch) : ''}
            {climb.merged === null ? copy.notMerged : ''}
            {copy.cantUndo}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogClose render={<Button variant="ghost" />}>{copy.cancel}</AlertDialogClose>
          <Button
            variant="destructive"
            disabled={pending !== null}
            onClick={() =>
              void run(copy.remove, () => climbAction(climb.id, 'close')).then((ok) => ok && setOpen(false))
            }
          >
            {pending === copy.remove ? <Spinner aria-hidden="true" /> : null}
            {copy.remove}
          </Button>
        </AlertDialogFooter>
      </AlertDialogPopup>
    </AlertDialog>
  )
}

function ClimbBody({
  climb,
  summary,
  onClimb,
}: {
  climb: ClimbView
  summary: boolean
  onClimb: (climb: ClimbView) => void
}) {
  const copy = useCopy(climbCardCopy)

  const { pending, run } = useRun(onClimb)
  const agentName = useAgentName()
  const compare = useOpenCompare(climb)
  const active = activeRound(climb)
  const scope = scopeNames(climb)
  const dimensions = formatList(
    climb.settings.dimensions.map((id) => {
      const name = climb.target.dimensions.find((dimension) => dimension.id === id)?.name
      return name ? localized(name) : id
    }),
  )
  const canResume = climb.status === 'interrupted' || (climb.status === 'stopped' && climb.stopReason === 'failed')
  return (
    <>
      <dl className="grid gap-x-3 gap-y-0.5 border-t px-3 py-2 text-xs sm:grid-cols-[auto_minmax(0,1fr)]">
        <dt className="text-muted-foreground">{copy.dimensions}</dt>
        <dd className="min-w-0 truncate">{dimensions || copy.none}</dd>
        <dt className="text-muted-foreground">{copy.scope}</dt>
        <dd className="min-w-0 truncate">
          {scope.length ? formatList(scope) : copy.whole(localized(climb.target.name))}
        </dd>
        <dt className="text-muted-foreground">{copy.improveReview}</dt>
        <dd className="min-w-0 truncate">
          {agentName(climb.settings.improver)} · {agentName(climb.settings.reviewer)}
        </dd>
        <dt className="text-muted-foreground">{copy.maxRounds}</dt>
        <dd>{climb.settings.maxRounds}</dd>
      </dl>
      {summary ? (
        <div className="flex flex-col gap-2 border-t px-3 py-2">
          <Trend rounds={climb.rounds} recommended={climb.recommended?.n ?? null} />
          {climb.recommended ? (
            <p className="text-sm" data-climb-recommended={climb.recommended.n}>
              {copy.recommendedOf}
              {roundName(climb.recommended)}
              {copy.colon}
              <span className="text-muted-foreground">{climb.recommended.reason}</span>
            </p>
          ) : null}
        </div>
      ) : null}
      {climb.error ? (
        <p className="select-text border-t px-3 py-2 text-destructive-foreground text-xs">{climb.error}</p>
      ) : null}
      {climb.rounds.length ? (
        <ul className="border-t" data-climb-rounds>
          {climb.rounds.map((round) => (
            <RoundRow
              key={round.n}
              climb={climb}
              round={round}
              active={active?.n === round.n}
              summary={summary}
              pending={pending}
              run={run}
            />
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2 border-t px-3 py-2 empty:hidden">
        {compare && climb.target.result === 'commit' && climb.rounds.some((round) => round.frames.length) ? (
          <Button variant="outline" size="sm" onClick={compare} data-climb-compare>
            <GitCompare aria-hidden="true" />
            {copy.compareIn(localized(climb.target.pluginName))}
          </Button>
        ) : null}
        {compare && hasProposals(climb) ? (
          <Button variant="outline" size="sm" onClick={compare} data-climb-compare>
            <ListChecks aria-hidden="true" />
            {copy.proposalsIn(localized(climb.target.pluginName))}
          </Button>
        ) : null}
        {climb.status === 'running' ? (
          <Button
            variant="outline"
            size="sm"
            disabled={pending !== null}
            onClick={() => void run(copy.stop, () => climbAction(climb.id, 'stop'))}
            data-climb-stop
          >
            {pending === copy.stop ? <Spinner aria-hidden="true" /> : <Square aria-hidden="true" />}
            {copy.stop}
          </Button>
        ) : null}
        {canResume ? (
          <Button
            size="sm"
            disabled={pending !== null}
            onClick={() => void run(copy.resume, () => climbAction(climb.id, 'resume'))}
            data-climb-resume
          >
            {pending === copy.resume ? <Spinner aria-hidden="true" /> : <Play aria-hidden="true" />}
            {copy.resume}
          </Button>
        ) : null}
        {summary && climb.picked !== null && climb.status !== 'closed' ? (
          <CloseButton climb={climb} pending={pending} run={run} />
        ) : null}
      </div>
    </>
  )
}

export type ClimbMode = 'setup' | 'summary' | 'pane'

export function ClimbPanel({ id, mode }: { id: string; mode: ClimbMode }) {
  const copy = useCopy(climbCardCopy)

  const summary = mode !== 'setup'
  const { state, reload, apply } = useClimb(id)
  if (state.kind === 'loading')
    return (
      <div className="flex min-h-11 items-center gap-2 px-3 py-1.5 text-muted-foreground text-sm">
        <Spinner aria-hidden="true" />
        {copy.loading}
      </div>
    )
  if (state.kind === 'failed')
    return (
      <div className="flex min-h-11 items-center gap-2 px-3 py-1.5 text-sm">
        <span className="min-w-0 flex-1 text-destructive-foreground">
          {copy.loadFailed}
          {state.error}
        </span>
        <Button variant="outline" size="sm" onClick={reload}>
          <RotateCw aria-hidden="true" />
          {copy.retry}
        </Button>
      </div>
    )
  const { climb } = state
  return (
    <>
      <div className="flex min-h-11 items-center gap-2 px-3 py-1.5">
        <Mountain aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-medium text-sm">
          {mode === 'summary' ? copy.summaryTitle(climb.title) : climb.title}
        </span>
        <Badge variant={toneOf(climb)} size="sm" className="shrink-0 gap-1" data-climb-status={climb.status}>
          {climb.status === 'running' ? <Spinner className="size-3" aria-hidden="true" /> : null}
          {statusLabel(climb)}
        </Badge>
      </div>
      {climb.status === 'draft' && mode !== 'summary' ? (
        <ClimbSetup climb={climb} onClimb={apply} />
      ) : (
        <ClimbBody climb={climb} summary={summary} onClimb={apply} />
      )}
    </>
  )
}

export function ClimbCard({ item }: { item: CardItem }) {
  if (!item.key) return null
  const summary = item.params[CLIMB_PART_PARAM] === CLIMB_SUMMARY_PART
  return (
    <section
      aria-label={item.title}
      data-climb-card={summary ? 'summary' : 'setup'}
      className="my-1.5 overflow-hidden rounded-lg border bg-card text-card-foreground"
    >
      <ClimbPanel id={item.key} mode={summary ? 'summary' : 'setup'} />
    </section>
  )
}

export function ClimbPane({ id }: { id: string }) {
  return (
    <div data-climb-pane={id} className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-background">
      <div className="mx-auto w-full max-w-3xl p-4">
        <section className="overflow-hidden rounded-lg border bg-card text-card-foreground">
          <ClimbPanel id={id} mode="pane" />
        </section>
      </div>
    </div>
  )
}
