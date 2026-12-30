import { copyOf, formatList } from '@dfs/contracts'
import { AreaFailure } from '@dfs/ui/components/area-failure'
import { BoardDialog } from '@dfs/ui/components/board-dialog'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { EmptyArea, EmptyIntro, LoadingArea } from '@dfs/ui/components/empty-area'
import { Notice } from '@dfs/ui/components/notice'
import { SegmentedChoice } from '@dfs/ui/components/segmented-choice'
import { Button } from '@dfs/ui/components/ui/button'
import { EmptyContent } from '@dfs/ui/components/ui/empty'
import { focusStop, keepFocus } from '@dfs/ui/lib/keep-focus'
import { useCopy } from '@dfs/ui/lib/language'
import { Check, ChevronRight, ExternalLink, Lightbulb, RefreshCw, Rss } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Lead, LeadsResponse } from '../../../shared/api'
import { commonCopy } from '../copy/common'
import { leadsCopy } from '../copy/leads'
import { collectNow, confirmLead, enableSources, screenWaiting, skipLead, useLeads, useTopics } from '../lib/api'
import { whilePresent } from '../lib/presence'
import { dateTime } from '../lib/text'
import { go, type View } from '../lib/view-state'
import { Bar, useAction } from '../parts'
import { ProjectChoice } from '../project-choice'
import { SourcesDialog } from './sources'

const SHOWS = ['recommended', 'pending', 'filtered', 'confirmed', 'skipped'] as const
type Show = (typeof SHOWS)[number]

function showOf(lead: Lead): Show {
  return lead.state === 'new' ? lead.verdict : lead.state
}

function ConfirmDialog({ lead, onClose }: { lead: Lead | null; onClose: () => void }) {
  const copy = useCopy(leadsCopy)
  const common = useCopy(commonCopy)
  const { data, error, reload } = useTopics()
  const { busy, run } = useAction()
  const [project, setProject] = useState<string | null>(null)
  const confirm = async () => {
    if (!lead || !project) return
    await run('confirm', copy.confirmFailed, async () => {
      const { projectId } = await confirmLead(lead.id, project)
      onClose()
      go({ section: 'topics', topic: projectId })
    })
  }
  return (
    <BoardDialog
      open={lead !== null}
      onClose={onClose}
      title={copy.confirmTitle}
      width="sm"
      testId="confirm-lead"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {common.cancel}
          </Button>
          <BusyButton
            loading={busy === 'confirm'}
            disabled={!project}
            onClick={confirm}
            data-testid="confirm-lead-submit"
          >
            {copy.confirm}
          </BusyButton>
        </>
      }
    >
      <p className="font-medium text-sm [overflow-wrap:anywhere]">{lead?.title}</p>
      {error || data?.projectsError ? (
        <Notice tone="error" title={common.loadFailed} detail={error ?? data?.projectsError}>
          <Button variant="outline" size="sm" onClick={reload}>
            {common.retry}
          </Button>
        </Notice>
      ) : null}
      <ProjectChoice projects={data?.projects ?? []} value={project} onChange={setProject} />
    </BoardDialog>
  )
}

function LeadCard({ lead, onConfirm, onChanged }: { lead: Lead; onConfirm: () => void; onChanged: () => void }) {
  const copy = useCopy(leadsCopy)
  const common = useCopy(commonCopy)
  const { busy, run } = useAction()
  const [first] = lead.sources
  const more = lead.sources.length - 1
  const skip = (skipped: boolean) =>
    run('skip', skipped ? copy.skipFailed : copy.restoreFailed, async () => {
      await skipLead(lead.id, skipped)
      onChanged()
    })
  return (
    <li
      {...focusStop}
      className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card px-4 pt-3 pb-2 [overflow-wrap:anywhere] outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-testid="lead"
      data-lead={lead.id}
    >
      <div className="flex flex-col gap-0.5">
        <h3 className="font-semibold text-base leading-6">{lead.title}</h3>
        <div className="flex flex-wrap items-start gap-x-2 text-muted-foreground text-xs">
          <time>{dateTime(lead.publishedAt ?? lead.foundAt)}</time>
          {more > 0 ? (
            <details className="group min-w-0">
              <summary className="flex cursor-pointer items-center gap-1 hover:text-foreground">
                {first?.name} · {copy.moreSources(more)}
                <ChevronRight className="size-3 shrink-0 group-open:rotate-90" />
              </summary>
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {lead.sources.map((source) => (
                  <li key={source.id + source.url}>
                    <a
                      className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground"
                      href={source.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {source.name}
                      <ExternalLink className="size-3 shrink-0" />
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <span>{first?.name}</span>
          )}
        </div>
      </div>
      {lead.summary ? <p className="line-clamp-2 text-muted-foreground text-sm">{lead.summary}</p> : null}
      {lead.reason || lead.angle ? (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
          {lead.reason ? (
            <>
              <dt className="text-muted-foreground">
                {lead.verdict === 'filtered' ? copy.filteredReason : copy.reason}
              </dt>
              <dd>{lead.reason}</dd>
            </>
          ) : null}
          {lead.angle ? (
            <>
              <dt className="text-muted-foreground">{copy.angle}</dt>
              <dd>{lead.angle}</dd>
            </>
          ) : null}
        </dl>
      ) : null}
      <div className="mt-auto flex flex-wrap items-center gap-1.5 py-1">
        {lead.state === 'confirmed' && lead.projectId ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => go({ section: 'topics', topic: lead.projectId })}
            data-testid="open-topic"
          >
            {copy.openTopic}
          </Button>
        ) : lead.state === 'skipped' ? (
          <BusyButton size="sm" variant="outline" loading={busy === 'skip'} onClick={() => skip(false)}>
            {copy.restore}
          </BusyButton>
        ) : (
          <>
            <Button size="sm" onClick={onConfirm} data-testid="confirm-lead-open">
              <Check />
              {copy.confirm}
            </Button>
            <BusyButton
              size="sm"
              variant="ghost"
              loading={busy === 'skip'}
              onClick={() => skip(true)}
              data-testid="skip-lead"
            >
              {copy.skip}
            </BusyButton>
          </>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="ms-auto"
          render={<a href={lead.url} target="_blank" rel="noreferrer" />}
        >
          <ExternalLink />
          {common.openSource}
        </Button>
      </div>
    </li>
  )
}

function runText(data: LeadsResponse) {
  const copy = copyOf(leadsCopy)
  const { run, unscreened } = data
  if (!run || run.stage) return ''
  return [
    copy.lastRun(dateTime(run.finishedAt ?? run.startedAt), run.added, run.repeated),
    unscreened ? copy.waitingScreen(unscreened) : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

function useScreenOnVisit(data: LeadsResponse | null) {
  const asked = useRef('')
  const waiting = data !== null && data.unscreened > 0 && !data.run?.stage && !data.run?.screenError
  const round = waiting ? `${data.run?.finishedAt ?? 0} ${data.unscreened}` : ''
  useEffect(() => {
    if (!round) return
    return whilePresent(() => {
      if (asked.current === round) return
      asked.current = round
      void screenWaiting().catch(() => {})
    })
  }, [round])
}

export function LeadsPage({ view }: { view: View }) {
  const copy = useCopy(leadsCopy)
  const common = useCopy(commonCopy)
  const { data, error, reload } = useLeads()
  const { busy, run } = useAction()
  useScreenOnVisit(data)
  const [show, setShow] = useState<Show>('recommended')
  const [managing, setManaging] = useState(false)
  const [confirming, setConfirming] = useState<Lead | null>(null)
  const enabled = data?.sources.some((source) => source.enabled) ?? false
  const stage = data?.run?.stage ?? null
  const shown = data?.leads.filter((lead) => showOf(lead) === show) ?? []
  const counts = (each: Show) => data?.leads.filter((lead) => showOf(lead) === each).length ?? 0
  const presets = data?.sources.filter((source) => source.preset) ?? []
  const collect = () =>
    run('collect', copy.collectFailed, async () => {
      await collectNow()
      reload()
    })
  const failures = data?.sources.filter((source) => source.enabled && source.error) ?? []
  return (
    <>
      <Bar view={view}>
        {data ? (
          <>
            <Button variant="outline" size="sm" onClick={() => setManaging(true)} data-testid="sources">
              <Rss />
              {copy.sources}
            </Button>
            <BusyButton
              size="sm"
              loading={busy === 'collect' || stage !== null}
              disabled={!enabled}
              onClick={collect}
              data-testid="collect"
            >
              <RefreshCw />
              {copy.collect}
            </BusyButton>
          </>
        ) : null}
      </Bar>
      {!data ? (
        error ? (
          <AreaFailure title={common.loadFailed} message={error} onRetry={reload} testId="leads-failed" />
        ) : (
          <LoadingArea title={common.loading} />
        )
      ) : !enabled && !data.leads.length ? (
        <EmptyArea data-testid="no-sources">
          <EmptyIntro
            icon={<Lightbulb />}
            title={copy.emptyTitle}
            description={copy.emptyText(formatList(presets.map((source) => source.name)))}
          />
          <EmptyContent className="flex-row flex-wrap justify-center">
            <BusyButton
              size="lg"
              loading={busy === 'enable'}
              onClick={() =>
                run('enable', copy.changeFailed, async () => {
                  await enableSources(
                    presets.map((source) => source.id),
                    true,
                  )
                  await collectNow()
                  reload()
                })
              }
              data-testid="enable-presets"
            >
              {copy.enablePresets}
            </BusyButton>
            <Button size="lg" variant="outline" onClick={() => setManaging(true)}>
              {copy.sources}
            </Button>
          </EmptyContent>
        </EmptyArea>
      ) : (
        <main ref={keepFocus} className="@container min-h-0 flex-1 overflow-y-auto" tabIndex={-1}>
          <div className="flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <SegmentedChoice<Show>
                value={show}
                label={copy.show}
                className="max-w-full flex-wrap justify-start"
                options={SHOWS.map((each) => ({
                  value: each,
                  label: `${copy.shows[each]} ${counts(each)}`,
                  testId: `show-${each}`,
                }))}
                onChange={setShow}
              />
              <p className="text-muted-foreground text-xs" role="status" data-testid="run-state">
                {stage ? copy.stages[stage] : runText(data)}
              </p>
            </div>
            {data.run?.screenError && !stage ? (
              <Notice tone="error" title={copy.screenFailed(data.run.screenError)} testId="screen-failed">
                <BusyButton
                  size="sm"
                  variant="outline"
                  loading={busy === 'screen'}
                  onClick={() =>
                    run('screen', copy.screenAgain, async () => {
                      await screenWaiting()
                      reload()
                    })
                  }
                  data-testid="screen-again"
                >
                  {copy.screenAgain}
                </BusyButton>
              </Notice>
            ) : null}
            {failures.length && !stage ? (
              <Notice tone="warning" title={copy.sourceFailed(failures.length)} testId="sources-failed">
                <p>{formatList(failures.map((source) => source.name))}</p>
              </Notice>
            ) : null}
            {shown.length ? (
              <ul className="grid grid-cols-1 gap-3 @min-[760px]:grid-cols-2 @min-[1240px]:grid-cols-3">
                {shown.map((lead) => (
                  <LeadCard key={lead.id} lead={lead} onConfirm={() => setConfirming(lead)} onChanged={reload} />
                ))}
              </ul>
            ) : (
              <EmptyArea>
                <EmptyIntro icon={<Lightbulb />} title={data.leads.length ? copy.noneInShow : copy.noneText} />
              </EmptyArea>
            )}
          </div>
        </main>
      )}
      <SourcesDialog
        open={managing}
        onClose={() => setManaging(false)}
        sources={data?.sources ?? []}
        onChanged={reload}
      />
      <ConfirmDialog key={confirming?.id ?? ''} lead={confirming} onClose={() => setConfirming(null)} />
    </>
  )
}
