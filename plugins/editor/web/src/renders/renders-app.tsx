import { copyOf } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { MonitorPlay } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AreaEmpty, AreaLoading } from '@/components/area-empty'
import { AreaFailure } from '@/components/area-failure'
import { Hint } from '@/components/hint'
import { PageShell } from '@/components/page-shell'
import { ThemeToggle } from '@/components/theme-toggle'
import { useEnginesState, useRendersEvent } from '@/lib/api'
import { type Failure, failureOf, UNREACHABLE_TEXT, UNREACHABLE_TITLE } from '@/lib/failure'
import { embedded, onViewParams } from '@/lib/host'
import { WRAP_AT_PUNCTUATION } from '@/lib/text'
import type { RenderRecord, RendersState } from '../../../shared/renders'
import { rendersAppCopy } from '../copy/renders/renders-app'
import { fetchRenders, useNow } from './api'
import { RenderMenu } from './render-menu'
import { ActiveRender, RecordView, RenderHistory } from './render-views'
import { recordOfRound, rendersParamsOf, withoutRendersParams } from './renders'
import { type StartInitial, StartRenderDialog } from './start-dialog'

type DialogState = { open: boolean; initial: StartInitial | null }

function startBlocker(state: RendersState) {
  if (state.active) return copyOf(rendersAppCopy).rendering(state.active.name)
  if (!state.targets.length) return copyOf(rendersAppCopy).noProject
  return null
}

function Renders({ state }: { state: RendersState }) {
  const copy = useCopy(rendersAppCopy)

  const project = useEnginesState()?.project ?? null
  const here = useMemo(() => (project ? { engine: project.engine, dir: project.dir } : null), [project])
  const [initial] = useState(() => rendersParamsOf(new URLSearchParams(window.location.search)))
  const [selected, setSelected] = useState<string | null>(() => recordOfRound(state.records, initial.round)?.id ?? null)
  const [follow, setFollow] = useState(initial.round === null)
  const [dialog, setDialog] = useState<DialogState>({ open: false, initial: null })
  const now = useNow(Boolean(state.active))
  const latestId = state.records[0]?.id ?? null

  useEffect(() => {
    const cleaned = withoutRendersParams(window.location.search)
    if (cleaned !== window.location.search)
      history.replaceState(history.state, '', `${window.location.pathname}${cleaned}${window.location.hash}`)
  }, [])

  useEffect(
    () =>
      onViewParams((params) => {
        const next = rendersParamsOf(params)
        if (next.round !== null) {
          setFollow(false)
          setSelected(recordOfRound(state.records, next.round)?.id ?? null)
        }
      }),
    [state.records],
  )

  useEffect(() => {
    if (follow) setSelected(latestId)
  }, [follow, latestId])

  const record = useMemo(
    () => state.records.find((entry) => entry.id === selected) ?? (follow ? state.records[0] : null) ?? null,
    [state.records, selected, follow],
  )
  const blocker = startBlocker(state)
  const retry = useCallback((target: RenderRecord) => {
    setDialog({
      open: true,
      initial: {
        target: target.engine && target.dir !== null ? { engine: target.engine, dir: target.dir } : null,
        composition: target.composition,
        name: target.name,
        note: target.note,
        settings: target.settings,
      },
    })
  }, [])
  const start = () => setDialog({ open: true, initial: null })
  const notices = state.remote ? (
    <p
      className={cn(
        'text-xs',
        state.remote.problem ? 'text-warning-foreground' : 'text-muted-foreground',
        WRAP_AT_PUNCTUATION,
      )}
      data-testid="renders-remote-note"
    >
      {state.remote.problem ?? copy.remoteNote(state.remote.machine)}
    </p>
  ) : !state.library ? (
    <p className={cn('text-muted-foreground text-xs', WRAP_AT_PUNCTUATION)}>{copy.noAssets}</p>
  ) : null
  const nothing = !state.active && state.records.length === 0

  return (
    <div className="@container/renders flex h-view flex-col bg-background">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <MonitorPlay className="size-4 shrink-0 text-muted-foreground" />
        <h1 className="font-heading font-medium text-sm">{copy.render}</h1>
        {!embedded ? <span className="min-w-0 truncate text-muted-foreground text-sm">{state.projectName}</span> : null}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {nothing ? null : (
            <Hint label={blocker}>
              <Button size="sm" onClick={start} disabled={Boolean(blocker)} data-testid="renders-start">
                <MonitorPlay />
                {copy.render}
              </Button>
            </Hint>
          )}
          {embedded ? null : <ThemeToggle />}
        </div>
      </header>
      {nothing ? (
        <main className="flex min-h-0 flex-1 flex-col">
          {notices ? <div className="flex flex-col gap-3 px-4 pt-4">{notices}</div> : null}
          <AreaEmpty icon={<MonitorPlay />} title={copy.noRecords} data-testid="renders-empty">
            <Hint label={blocker}>
              <Button size="lg" onClick={start} disabled={Boolean(blocker)} data-testid="renders-empty-start">
                <MonitorPlay />
                {copy.render}
              </Button>
            </Hint>
          </AreaEmpty>
        </main>
      ) : (
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="grid w-full max-w-[calc(75rem+--spacing(8))] gap-3 p-4 @3xl/renders:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)] @3xl/renders:gap-4">
            <div className="flex min-w-0 flex-col gap-3">
              {notices}
              {state.active ? <ActiveRender job={state.active} now={now} /> : null}
              {record ? (
                <RecordView
                  key={record.id}
                  record={record}
                  latest={record.id === state.records.find((entry) => entry.result === 'done')?.id}
                  changed={state.lastDone?.changed ?? null}
                  now={now}
                  onRetry={() => retry(record)}
                  remote={state.remote?.machine ?? null}
                />
              ) : state.active ? null : (
                <p
                  className={cn('text-muted-foreground text-sm', WRAP_AT_PUNCTUATION)}
                  data-testid="renders-unselected"
                >
                  {copy.noSelection}
                </p>
              )}
            </div>
            <aside className="min-w-0">
              <RenderHistory
                records={state.records}
                selected={record?.id ?? null}
                onSelect={(id) => {
                  setFollow(id === latestId)
                  setSelected(id)
                }}
                now={now}
              />
            </aside>
          </div>
        </main>
      )}
      <RenderMenu state={state} onRetry={retry} />
      <StartRenderDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((current) => ({ ...current, open }))}
        state={state}
        target={here}
        initial={dialog.initial}
        onStarted={() => setFollow(true)}
      />
    </div>
  )
}

export function RendersApp() {
  const copy = useCopy(rendersAppCopy)

  const pushed = useRendersEvent()
  const [fetched, setFetched] = useState<RendersState | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const load = useCallback(() => {
    setFailure(null)
    fetchRenders()
      .then(setFetched)
      .catch((error: unknown) => setFailure(failureOf(error)))
  }, [])
  useEffect(load, [load])
  const state = pushed ?? fetched
  useEffect(() => {
    if (state) document.title = copy.title(state.projectName)
  }, [state, copy.title])
  if (!state && failure)
    return (
      <PageShell icon={MonitorPlay} view={copy.render}>
        <AreaFailure
          title={UNREACHABLE_TITLE()}
          description={UNREACHABLE_TEXT()}
          detail={failure.detail}
          onRetry={load}
          testId="renders-failure"
        />
      </PageShell>
    )
  if (!state)
    return (
      <PageShell icon={MonitorPlay} view={copy.render}>
        <AreaLoading title={copy.loading} testId="renders-booting" />
      </PageShell>
    )
  return <Renders state={state} />
}
