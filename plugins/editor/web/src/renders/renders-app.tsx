import { copyOf } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { MonitorPlay } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AreaEmpty, AreaLoading } from '@/components/area-empty'
import { AreaFailure } from '@/components/area-failure'
import { Hint } from '@/components/hint'
import { PageShell, ViewBar } from '@/components/page-shell'
import { useRendersEvent } from '@/lib/api'
import { type Failure, failureOf, UNREACHABLE_TEXT, UNREACHABLE_TITLE } from '@/lib/failure'
import { embedded, onViewParams } from '@/lib/host'
import { WRAP_AT_PUNCTUATION } from '@/lib/text'
import type { PublishSection } from '../../../shared/publishing'
import { currentRender, latestRender, type RenderRecord, type RendersState } from '../../../shared/renders'
import { rendersAppCopy } from '../copy/renders/renders-app'
import { PublishingSections } from '../publishing/publishing'
import { fetchRenders, useNow } from './api'
import { RenderMenu } from './render-menu'
import { ActiveRender, RecordFacts, RecordView, RenderHistory } from './render-views'
import { latestDone, recordOfRound, rendersParamsOf, withoutRendersParams } from './renders'
import { type StartInitial, StartRenderDialog } from './start-dialog'

type DialogState = { open: boolean; initial: StartInitial | null }

function startBlocker(state: RendersState) {
  if (state.active) return copyOf(rendersAppCopy).rendering(state.active.name)
  if (!state.targets.length) return copyOf(rendersAppCopy).noProject
  return null
}

function Renders({ state }: { state: RendersState }) {
  const copy = useCopy(rendersAppCopy)

  const [initial] = useState(() => rendersParamsOf(new URLSearchParams(window.location.search)))
  const wanted = ({ round, section }: ReturnType<typeof rendersParamsOf>) =>
    section && round === null ? latestDone(state.records) : recordOfRound(state.records, round)
  const [selected, setSelected] = useState<string | null>(() => wanted(initial)?.id ?? null)
  const [follow, setFollow] = useState(initial.round === null && !(initial.section && wanted(initial)))
  const [focus, setFocus] = useState<{ section: PublishSection } | null>(
    initial.section ? { section: initial.section } : null,
  )
  const [dialog, setDialog] = useState<DialogState>({ open: false, initial: null })
  const now = useNow(Boolean(state.active))
  const latestId = latestRender(state)?.id ?? null

  useEffect(() => {
    const cleaned = withoutRendersParams(window.location.search)
    if (cleaned !== window.location.search)
      history.replaceState(history.state, '', `${window.location.pathname}${cleaned}${window.location.hash}`)
  }, [])

  useEffect(
    () =>
      onViewParams((params) => {
        const next = rendersParamsOf(params)
        const target = next.section && next.round === null ? latestDone(state.records) : null
        if (next.round !== null || target) {
          setFollow(false)
          setSelected((target ?? recordOfRound(state.records, next.round))?.id ?? null)
        }
        if (next.section) setFocus({ section: next.section })
      }),
    [state.records],
  )

  useEffect(() => {
    if (follow) setSelected(latestId)
  }, [follow, latestId])

  const record = useMemo(
    () => state.records.find((entry) => entry.id === selected) ?? (follow ? latestRender(state) : null) ?? null,
    [state, selected, follow],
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
  const environment = state.remote ? (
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
  const notices =
    focus && !state.remote && !latestDone(state.records) ? (
      <>
        <p className={cn('text-sm', WRAP_AT_PUNCTUATION)} data-testid="publishing-needs-film">
          {copy.publishNeedsFilm}
        </p>
        {environment}
      </>
    ) : (
      environment
    )

  return (
    <div className="@container/renders flex h-view flex-col bg-background">
      <ViewBar icon={MonitorPlay} view={copy.render}>
        {!embedded ? <span className="min-w-0 truncate text-muted-foreground text-sm">{state.projectName}</span> : null}
        {nothing ? null : (
          <Hint label={blocker} className="ms-auto">
            <Button
              size="sm"
              className="ms-auto shrink-0"
              onClick={start}
              disabled={Boolean(blocker)}
              data-testid="renders-start"
            >
              <MonitorPlay />
              {copy.render}
            </Button>
          </Hint>
        )}
      </ViewBar>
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
        <main className="min-h-0 flex-1 overflow-y-auto @3xl/renders:overflow-hidden">
          <div className="grid w-full @3xl/renders:h-full @3xl/renders:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]">
            <div className="flex min-w-0 flex-col gap-4 p-4 @3xl/renders:overflow-y-auto">
              {notices}
              {state.active ? <ActiveRender job={state.active} now={now} /> : null}
              {record ? (
                <RecordView
                  key={record.id}
                  record={record}
                  latest={
                    record.id ===
                    state.records.find((entry) => entry.result === 'done' && currentRender(entry, state.targets[0]))?.id
                  }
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
              {record?.result === 'done' && !state.remote ? (
                <PublishingSections key={`publishing-${record.id}`} record={record} now={now} focus={focus} />
              ) : null}
            </div>
            <aside className="flex min-w-0 flex-col gap-4 border-t p-4 @3xl/renders:overflow-y-auto @3xl/renders:border-s @3xl/renders:border-t-0">
              {record ? <RecordFacts record={record} now={now} /> : null}
              <RenderHistory
                records={state.records}
                selected={record?.id ?? null}
                onSelect={(id) => {
                  setFollow(id === latestId)
                  setSelected(id)
                  setFocus(null)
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
        target={state.targets[0] ?? null}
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
