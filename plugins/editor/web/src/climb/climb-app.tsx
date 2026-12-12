import {
  CLIMB_ROUND_STATUS_NAMES,
  CLIMB_SEVERITY_NAMES,
  CLIMB_STATUS_NAMES,
  type ClimbStatus,
  climbRoundName,
  copyOf,
  type HostClimb,
  type HostClimbIssue,
  type HostClimbRound,
} from '@dfs/contracts'
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from '@dfs/ui/components/ui/dialog'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { GitCompare, ImageOff } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AreaEmpty, AreaLoading } from '@/components/area-empty'
import { AreaFailure } from '@/components/area-failure'
import { CompactSelect } from '@/components/compact-select'
import { SegmentedChoice } from '@/components/segmented-choice'
import { ThemeToggle } from '@/components/theme-toggle'
import { type Tone, ToneBadge } from '@/components/tone'
import { climbMediaUrl, fetchClimbs } from '@/lib/api'
import { type Failure, failureOf, UNREACHABLE_TEXT } from '@/lib/failure'
import { embedded, onViewParams, useHostModal, useHostVisible } from '@/lib/host'
import { CLIMB_PARAM } from '../../../shared/climb'
import { climbAppCopy } from '../copy/climb/climb-app'
import {
  CLIMB_VIEW_NAME,
  type ClimbParams,
  climbParamsOf,
  countsOf,
  countsText,
  defaultPair,
  type FrameRow,
  frameRows,
  issuePlace,
  roundOptionText,
  rowOfIssue,
  SEVERITY_TONES,
  viewable,
} from './climb'
import { RoundPlayer, type SeekRequest, type Side } from './round-player'

const POLL_MS = 5000
const STATUS_TONES: Record<ClimbStatus, Tone> = {
  draft: 'muted',
  running: 'info',
  stopped: 'muted',
  interrupted: 'warning',
  closed: 'muted',
}

type Mode = 'frames' | 'play'
type Load = { kind: 'loading' } | { kind: 'failed'; failure: Failure } | { kind: 'ready'; climbs: HostClimb[] }

function Shell({ climb, children }: { climb: HostClimb | null; children: React.ReactNode }) {
  return (
    <div className="@container/climb flex h-view flex-col bg-background">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <GitCompare className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <h1 className="shrink-0 font-heading font-medium text-sm">{CLIMB_VIEW_NAME()}</h1>
        {climb ? (
          <span className="min-w-0 truncate text-muted-foreground text-sm" title={climb.title}>
            {climb.title}
          </span>
        ) : null}
        {climb ? (
          <ToneBadge tone={STATUS_TONES[climb.status]} className="shrink-0" data-testid="climb-status">
            {copyOf(CLIMB_STATUS_NAMES)[climb.status]}
          </ToneBadge>
        ) : null}
        {embedded ? null : (
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        )}
      </header>
      {children}
    </div>
  )
}

export function ClimbApp() {
  const copy = useCopy(climbAppCopy)

  const [params, setParams] = useState<ClimbParams>(() =>
    climbParamsOf(Object.fromEntries(new URLSearchParams(window.location.search))),
  )
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const visible = useHostVisible()
  const refresh = useCallback(() => {
    fetchClimbs()
      .then((response) => setLoad({ kind: 'ready', climbs: response.climbs }))
      .catch((error: unknown) =>
        setLoad((current) => (current.kind === 'ready' ? current : { kind: 'failed', failure: failureOf(error) })),
      )
  }, [])
  useEffect(refresh, [refresh])
  useEffect(
    () =>
      onViewParams((next) =>
        setParams((current) => climbParamsOf({ ...(current.climb ? { [CLIMB_PARAM]: current.climb } : {}), ...next })),
      ),
    [],
  )
  const climb = load.kind === 'ready' ? (load.climbs.find((entry) => entry.id === params.climb) ?? null) : null
  const running = climb?.status === 'running'
  useEffect(() => {
    if (!running || !visible) return
    const timer = setInterval(refresh, POLL_MS)
    return () => clearInterval(timer)
  }, [running, visible, refresh])
  useEffect(() => {
    if (visible) refresh()
  }, [visible, refresh])
  useEffect(() => {
    document.title = climb ? `${climb.title} · ${CLIMB_VIEW_NAME()}` : CLIMB_VIEW_NAME()
  }, [climb])

  if (load.kind === 'loading')
    return (
      <Shell climb={null}>
        <AreaLoading title={copy.loading} testId="climb-loading" />
      </Shell>
    )
  if (load.kind === 'failed')
    return (
      <Shell climb={null}>
        <AreaFailure
          title={copy.loadFailed}
          description={load.failure.text || UNREACHABLE_TEXT()}
          detail={load.failure.detail}
          onRetry={refresh}
          testId="climb-failure"
        />
      </Shell>
    )
  if (!climb)
    return (
      <Shell climb={null}>
        <AreaEmpty icon={<GitCompare />} title={copy.notFound} data-testid="climb-missing" />
      </Shell>
    )
  return (
    <Shell climb={climb}>
      <ClimbCompare key={climb.id} climb={climb} params={params} />
    </Shell>
  )
}

function useFocus() {
  const [focus, setFocus] = useState<{ label: string; nonce: number } | null>(null)
  const nonce = useRef(0)
  const pick = useCallback((label: string | null) => {
    if (!label) return
    nonce.current += 1
    setFocus({ label, nonce: nonce.current })
  }, [])
  return { focus, pick }
}

function ClimbCompare({ climb, params }: { climb: HostClimb; params: ClimbParams }) {
  const copy = useCopy(climbAppCopy)

  const rounds = useMemo(() => viewable(climb), [climb])
  const [pair, setPair] = useState(() => defaultPair(climb, params))
  const [mode, setMode] = useState<Mode>('frames')
  const [side, setSide] = useState<Side>('b')
  const [seek, setSeek] = useState<SeekRequest | null>(null)
  const [opened, setOpened] = useState<FrameRow | null>(null)
  const { focus, pick } = useFocus()
  const seekNonce = useRef(0)

  useEffect(() => {
    setPair((current) => {
      const next = defaultPair(climb, { a: params.a ?? current.a, b: params.b ?? current.b })
      return next.a === current.a && next.b === current.b ? current : next
    })
  }, [climb, params.a, params.b])

  const a = rounds.find((round) => round.n === pair.a) ?? null
  const b = rounds.find((round) => round.n === pair.b) ?? null
  const rows = useMemo(() => frameRows(a, b), [a, b])
  const options = rounds.map((round) => ({ value: String(round.n), label: roundOptionText(round, climb.recommended) }))

  const onIssue = (issue: HostClimbIssue) => {
    pick(rowOfIssue(rows, issue))
    if (issue.at !== null) {
      seekNonce.current += 1
      setSeek({ seconds: issue.at, nonce: seekNonce.current })
    }
  }

  if (!a || !b) return <AreaEmpty icon={<ImageOff />} title={copy.noFrames} data-testid="climb-empty" />

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex w-full max-w-[calc(75rem+--spacing(8))] flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <CompactSelect
            label={copy.left}
            value={String(a.n)}
            options={options}
            onChange={(value) => setPair((current) => ({ ...current, a: Number(value) }))}
            testId="climb-pick-a"
          />
          <CompactSelect
            label={copy.right}
            value={String(b.n)}
            options={options}
            onChange={(value) => setPair((current) => ({ ...current, b: Number(value) }))}
            testId="climb-pick-b"
          />
          <SegmentedChoice
            label={copy.view}
            value={mode}
            onChange={setMode}
            className="ml-auto"
            options={[
              { value: 'frames', label: copy.frames, testId: 'climb-mode-frames' },
              { value: 'play', label: copy.play, testId: 'climb-mode-play' },
            ]}
          />
        </div>
        <div className="grid grid-cols-2 gap-2 @3xl/climb:gap-4">
          <RoundSummary round={a} recommended={climb.recommended} testId="climb-round-a" />
          <RoundSummary round={b} recommended={climb.recommended} testId="climb-round-b" />
        </div>
        {mode === 'play' ? (
          <RoundPlayer key={`${a.n}:${b.n}`} climbId={climb.id} a={a} b={b} side={side} onSide={setSide} seek={seek} />
        ) : (
          <FrameGrid rows={rows} focus={focus} onOpen={setOpened} />
        )}
        {a.issues?.length || b.issues?.length ? (
          <div className="grid grid-cols-2 gap-2 @3xl/climb:gap-4">
            <IssueList round={a} onIssue={onIssue} testId="climb-issues-a" />
            <IssueList round={b} onIssue={onIssue} testId="climb-issues-b" />
          </div>
        ) : null}
      </div>
      <FrameDialog row={opened} a={a} b={b} onClose={() => setOpened(null)} />
    </main>
  )
}

function RoundSummary({
  round,
  recommended,
  testId,
}: {
  round: HostClimbRound
  recommended: number | null
  testId: string
}) {
  const copy = useCopy(climbAppCopy)

  const counts = countsOf(round)
  const status = round.status === 'done' ? null : copyOf(CLIMB_ROUND_STATUS_NAMES)[round.status]
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-lg border p-3" data-testid={testId}>
      <div className="flex flex-wrap items-center gap-1.5">
        <h2 className="font-medium text-sm">{climbRoundName(round.n)}</h2>
        {round.n === recommended ? <ToneBadge tone="success">{copy.recommended}</ToneBadge> : null}
        {status ? <ToneBadge tone="muted">{status}</ToneBadge> : null}
      </div>
      <p className="text-muted-foreground text-xs tabular-nums">{countsText(counts)}</p>
      {round.changes ? (
        <p className="line-clamp-4 whitespace-pre-line text-sm wrap-anywhere" title={round.changes}>
          {round.changes}
        </p>
      ) : null}
      {round.note ? (
        <p className="text-muted-foreground text-xs wrap-anywhere">
          {copy.notes}
          {round.note}
        </p>
      ) : null}
      {round.report ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground text-xs">{copy.overall}</summary>
          <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{round.report}</p>
        </details>
      ) : null}
    </section>
  )
}

function IssueList({
  round,
  onIssue,
  testId,
}: {
  round: HostClimbRound
  onIssue: (issue: HostClimbIssue) => void
  testId: string
}) {
  const copy = useCopy(climbAppCopy)

  return (
    <section className="flex min-w-0 flex-col gap-1" data-testid={testId}>
      <h2 className="px-1.5 font-medium text-sm">
        {climbRoundName(round.n)}
        {copy.issuesOf}
      </h2>
      {round.issues?.length ? (
        <ul className="flex flex-col gap-1">
          {round.issues.map((issue) => (
            <li key={`${issue.severity}:${issue.scope}:${issue.at}:${issue.text}`}>
              <button
                type="button"
                className="flex w-full flex-col items-start gap-0.5 rounded-md px-1.5 py-1 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                onClick={() => onIssue(issue)}
                data-testid="climb-issue"
              >
                <span className="flex flex-wrap items-center gap-1.5">
                  <ToneBadge tone={SEVERITY_TONES[issue.severity]}>
                    {copyOf(CLIMB_SEVERITY_NAMES)[issue.severity]}
                  </ToneBadge>
                  <span className="text-muted-foreground text-xs tabular-nums">{issuePlace(issue)}</span>
                </span>
                <span className="text-sm wrap-anywhere">{issue.text}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-1.5 text-muted-foreground text-sm">{round.issues ? copy.noIssues : copy.notReviewed}</p>
      )}
    </section>
  )
}

function FrameCell({ frame, onOpen }: { frame: FrameRow['a']; onOpen: () => void }) {
  const copy = useCopy(climbAppCopy)

  if (!frame)
    return (
      <div className="flex aspect-[9/16] max-h-96 items-center justify-center rounded-md border border-dashed text-muted-foreground text-xs">
        {copy.noFrame}
      </div>
    )
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex justify-center rounded-md border bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
      aria-label={copy.zoom(frame.label)}
    >
      <img src={climbMediaUrl(frame.hash)} alt={frame.label} loading="lazy" className="max-h-96 w-auto rounded-md" />
    </button>
  )
}

function FrameGrid({
  rows,
  focus,
  onOpen,
}: {
  rows: readonly FrameRow[]
  focus: { label: string; nonce: number } | null
  onOpen: (row: FrameRow) => void
}) {
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!focus) return
    const target = container.current?.querySelector(`[data-row="${CSS.escape(focus.label)}"]`)
    target?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [focus])
  return (
    <div ref={container} className="flex flex-col gap-3" data-testid="climb-frames">
      {rows.map((row) => (
        <div
          key={row.label}
          data-row={row.label}
          className={cn(
            'flex flex-col gap-1.5 rounded-lg p-1.5 transition-colors',
            focus?.label === row.label && 'bg-accent ring-2 ring-ring',
          )}
          data-testid="climb-frame-row"
        >
          <p className="text-muted-foreground text-xs tabular-nums">{row.label}</p>
          <div className="grid grid-cols-2 gap-2 @3xl/climb:gap-4">
            <FrameCell frame={row.a} onOpen={() => onOpen(row)} />
            <FrameCell frame={row.b} onOpen={() => onOpen(row)} />
          </div>
        </div>
      ))}
    </div>
  )
}

function FrameDialog({
  row,
  a,
  b,
  onClose,
}: {
  row: FrameRow | null
  a: HostClimbRound
  b: HostClimbRound
  onClose: () => void
}) {
  const copy = useCopy(climbAppCopy)

  useHostModal(row !== null, onClose)
  return (
    <Dialog open={row !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogPopup className="sm:max-w-5xl" data-testid="climb-frame-dialog">
        <DialogHeader>
          <DialogTitle className="text-base tabular-nums">{row?.label}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="grid grid-cols-2 gap-3">
            {(['a', 'b'] as const).map((side) => {
              const round = side === 'a' ? a : b
              const frame = row?.[side] ?? null
              return (
                <figure key={side} className="flex min-w-0 flex-col gap-1.5">
                  <figcaption className="text-muted-foreground text-xs">{climbRoundName(round.n)}</figcaption>
                  {frame ? (
                    <img
                      src={climbMediaUrl(frame.hash)}
                      alt={frame.label}
                      className="max-h-[70svh] w-auto rounded-md border"
                    />
                  ) : (
                    <div className="flex aspect-[9/16] items-center justify-center rounded-md border border-dashed text-muted-foreground text-xs">
                      {copy.noFrame}
                    </div>
                  )}
                </figure>
              )
            })}
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  )
}
