import { AreaFailure } from '@dfs/ui/components/area-failure'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { EmptyArea, EmptyIntro, LoadingArea } from '@dfs/ui/components/empty-area'
import { Notice } from '@dfs/ui/components/notice'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { EmptyContent } from '@dfs/ui/components/ui/empty'
import { Input } from '@dfs/ui/components/ui/input'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { focusStop, keepFocus } from '@dfs/ui/lib/keep-focus'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Check, ChevronRight, ExternalLink, Lightbulb, Pencil } from 'lucide-react'
import { useId, useState } from 'react'
import { BRIEF_LIMIT, type OutlineView, TITLE_LIMIT, type TopicView } from '../../../shared/api'
import { commonCopy } from '../copy/common'
import { topicCopy } from '../copy/topics'
import { saveTopic, selectOutline, useTopic, useTopics } from '../lib/api'
import { useDraft } from '../lib/draft'
import { go, type View } from '../lib/view-state'
import { HandOff, useAction } from '../parts'
import { TopicBar } from '../topic-bar'
import { OutlineEdit } from './outline-edit'
import { BriefDialog } from './topic-list'

interface BriefDraft {
  title: string
  brief: string
  base: { title: string; brief: string }
}

function BriefEditor({
  topic,
  draft,
  onDraft: setDraft,
  onSave,
}: {
  topic: TopicView
  draft: BriefDraft | null
  onDraft: (draft: BriefDraft | null) => void
  onSave: () => Promise<void>
}) {
  const copy = useCopy(topicCopy)
  const common = useCopy(commonCopy)
  const { busy, run } = useAction()
  const titleId = useId()
  const briefId = useId()
  const { title, brief } = draft ?? topic
  const set = (change: { title?: string; brief?: string }) => {
    const next = { title, brief, ...change }
    if (next.title === topic.title && next.brief === topic.brief) setDraft(null)
    else setDraft({ ...next, base: draft?.base ?? { title: topic.title, brief: topic.brief } })
  }
  const elsewhere = draft && (draft.base.title !== topic.title || draft.base.brief !== topic.brief)
  const save = () => run('save', copy.saveFailed, onSave)
  return (
    <section className="flex min-w-0 flex-col gap-3 [overflow-wrap:anywhere] @min-[680px]:@max-[1120px]:grid @min-[680px]:@max-[1120px]:grid-cols-2">
      {topic.lead ? (
        <div className="flex min-w-0 flex-col gap-1 text-sm">
          <p className="flex flex-wrap items-center justify-between gap-x-2 text-muted-foreground">
            <span>{topic.lead.source || copy.lead}</span>
            <Button size="xs" variant="ghost" render={<a href={topic.lead.url} target="_blank" rel="noreferrer" />}>
              <ExternalLink />
              {common.openSource}
            </Button>
          </p>
          <p className="font-medium">{topic.lead.title}</p>
          {topic.lead.angle ? <p className="text-muted-foreground">{topic.lead.angle}</p> : null}
        </div>
      ) : null}
      <div className="flex min-w-0 flex-col gap-1.5">
        <label htmlFor={titleId} className="font-medium text-sm">
          {copy.title}
        </label>
        <Input
          id={titleId}
          value={title}
          maxLength={TITLE_LIMIT}
          onChange={(event) => set({ title: event.target.value })}
          data-testid="topic-title"
        />
      </div>
      <div className="col-start-2 row-span-2 row-start-1 flex min-w-0 flex-col gap-1.5">
        <label htmlFor={briefId} className="font-medium text-sm">
          {copy.brief}
        </label>
        <Textarea
          id={briefId}
          value={brief}
          maxLength={BRIEF_LIMIT}
          placeholder={copy.briefHint}
          className="[&_textarea]:max-h-36 [&_textarea]:min-h-28 @min-[1120px]:[&_textarea]:max-h-[45svh] @min-[1120px]:[&_textarea]:min-h-40"
          onChange={(event) => set({ brief: event.target.value })}
          data-testid="topic-brief"
        />
      </div>
      {elsewhere ? (
        <Notice tone="warning" title={copy.changed}>
          <Button size="sm" variant="outline" onClick={() => setDraft(null)}>
            {copy.loadLatest}
          </Button>
        </Notice>
      ) : null}
      {draft ? (
        <div className="col-span-full flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
            {common.cancel}
          </Button>
          <BusyButton
            size="sm"
            loading={busy === 'save'}
            disabled={!title.trim() || (!brief.trim() && !topic.lead)}
            onClick={save}
            data-testid="topic-save"
          >
            {common.save}
          </BusyButton>
        </div>
      ) : null}
    </section>
  )
}

function OutlineCard({
  topic,
  version,
  onEdit,
  onChanged,
}: {
  topic: TopicView
  version: OutlineView
  onEdit: () => void
  onChanged: () => void
}) {
  const copy = useCopy(topicCopy)
  const { busy, run } = useAction()
  const chosen = topic.selected === version.id
  const { outline } = version
  const head = 'font-medium text-muted-foreground text-xs'
  return (
    <article
      {...focusStop}
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-xl border bg-card px-4 pb-4 text-sm leading-relaxed [overflow-wrap:anywhere] outline-none focus-visible:ring-2 focus-visible:ring-ring',
        chosen && 'border-success/60 ring-1 ring-success/30',
      )}
      id={`outline-${version.id}`}
      data-testid="outline"
      data-outline={version.id}
      data-chosen={chosen || undefined}
    >
      <header className="sticky top-0 z-10 flex flex-col gap-2 rounded-t-xl border-b bg-card py-3">
        <p className="flex flex-wrap min-h-5 items-center gap-1.5 text-muted-foreground text-xs">
          <span className="font-semibold text-foreground">{copy.number(version.number)}</span>
          {version.baseNumber ? <span>· {copy.edited(version.baseNumber)}</span> : null}
          <span>· {version.by === 'owner' ? copy.byOwner : copy.byAssistant}</span>
          {chosen ? (
            <Badge variant="success" className="ms-auto">
              {copy.chosen}
            </Badge>
          ) : null}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {chosen ? (
            <Button
              size="sm"
              onClick={() => go({ section: 'research', topic: topic.projectId })}
              data-testid="to-research"
            >
              {copy.toResearch}
            </Button>
          ) : (
            <BusyButton
              size="sm"
              variant={topic.selected ? 'outline' : 'default'}
              loading={busy === 'select'}
              onClick={() =>
                run('select', copy.selectFailed, async () => {
                  await selectOutline(topic, version.id)
                  onChanged()
                })
              }
              data-testid="select-outline"
            >
              <Check />
              {topic.selected ? copy.switchTo : copy.select}
            </BusyButton>
          )}
          <Button size="sm" variant="ghost" onClick={onEdit} data-testid="edit-outline">
            <Pencil />
            {copy.edit}
          </Button>
        </div>
      </header>
      <h3 className="font-semibold text-base leading-6">{outline.title}</h3>
      <div>
        <h4 className={head}>{copy.hook}</h4>
        <p className="whitespace-pre-wrap">{outline.hook}</p>
      </div>
      <div>
        <h4 className={head}>{copy.sections}</h4>
        <ol className="mt-1 flex list-decimal flex-col gap-3 ps-5 marker:text-muted-foreground">
          {outline.sections.map((section) => (
            <li key={section.point}>
              <p className="whitespace-pre-wrap">{section.point}</p>
              <p className="mt-1 whitespace-pre-wrap border-s-2 ps-2 text-muted-foreground">
                {copy.evidence} · {section.evidence}
              </p>
            </li>
          ))}
        </ol>
      </div>
      <div>
        <h4 className={head}>{copy.ending}</h4>
        <p className="whitespace-pre-wrap">{outline.ending}</p>
      </div>
    </article>
  )
}

function Outlines({ topic, onChanged }: { topic: TopicView; onChanged: () => void }) {
  const copy = useCopy(topicCopy)
  const [editing, setEditing] = useState<string | null>(null)
  const [earlier, setEarlier] = useState(false)
  const batches = [...new Set(topic.outlines.map((outline) => outline.batch))].sort((a, b) => b - a)
  const picked = topic.outlines.find((outline) => outline.id === topic.selected)?.batch
  const top = batches.filter((batch, at) => at === 0 || batch === picked)
  const rest = batches.filter((batch) => !top.includes(batch))
  const edited = topic.outlines.find((outline) => outline.id === editing)
  const group = (batch: number) => {
    const versions = topic.outlines.filter((outline) => outline.batch === batch)
    return (
      <section key={batch} className="flex flex-col gap-2" data-testid="outline-batch">
        {batches.length > 1 ? <h3 className="text-muted-foreground text-xs">{copy.batch(batch)}</h3> : null}
        <nav
          aria-label={copy.outlineTitle}
          className={cn(
            'flex flex-col divide-y',
            versions.length <= 3
              ? '@min-[780px]:hidden'
              : '@min-[780px]:grid @min-[780px]:grid-cols-3 @min-[780px]:gap-x-3',
          )}
        >
          {versions.map((version) => (
            <button
              key={version.id}
              type="button"
              className="flex cursor-pointer items-center gap-2 py-2 text-start text-sm hover:bg-accent focus-visible:outline-ring"
              onClick={() => {
                const card = document.getElementById(`outline-${version.id}`)
                card?.focus({ preventScroll: true })
                card?.scrollIntoView({ block: 'start' })
              }}
            >
              <span className="shrink-0 text-muted-foreground tabular-nums">{version.number}</span>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{version.outline.title}</span>
              {version.id === topic.selected ? <Badge variant="success">{copy.chosen}</Badge> : null}
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </button>
          ))}
        </nav>
        <div className="grid grid-cols-1 gap-3 @min-[780px]:grid-cols-3">
          {versions.map((version) => (
            <OutlineCard
              key={version.id}
              topic={topic}
              version={version}
              onEdit={() => setEditing(version.id)}
              onChanged={onChanged}
            />
          ))}
        </div>
      </section>
    )
  }
  return (
    <div className="@container flex min-w-0 flex-col gap-4">
      {top.map(group)}
      {rest.length ? (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setEarlier(!earlier)}>
          <ChevronRight className={cn(earlier && 'rotate-90')} />
          {copy.earlier(rest.length)}
        </Button>
      ) : null}
      {earlier ? rest.map(group) : null}
      {edited ? (
        <OutlineEdit
          key={edited.id}
          topic={topic}
          version={edited}
          onClose={() => {
            setEditing(null)
            onChanged()
          }}
        />
      ) : null}
    </div>
  )
}

export function MissingTopic({ view, projectName }: { view: View; projectName: string | null }) {
  const copy = useCopy(topicCopy)
  const common = useCopy(commonCopy)
  const { data, error, reload } = useTopics()
  const failure = error ?? data?.projectsError
  const [adding, setAdding] = useState(false)
  return (
    <>
      <TopicBar view={view} name={projectName} />
      <EmptyArea data-testid="no-topic">
        <EmptyIntro
          icon={<Lightbulb />}
          title={projectName === null ? copy.noProject : copy.noTopic}
          description={projectName === null ? undefined : copy.listEmptyText}
        />
        {failure && projectName !== null ? (
          <Notice tone="error" title={common.loadFailed} detail={failure}>
            <Button variant="outline" size="sm" onClick={reload}>
              {common.retry}
            </Button>
          </Notice>
        ) : null}
        <EmptyContent className="flex-row flex-wrap justify-center">
          {projectName === null ? null : (
            <Button size="lg" disabled={!data || !!failure} onClick={() => setAdding(true)}>
              {copy.newBrief}
            </Button>
          )}
          <Button size="lg" variant="outline" onClick={() => go({ section: 'leads', topic: view.topic })}>
            {copy.toLeads}
          </Button>
        </EmptyContent>
      </EmptyArea>
      {data ? (
        <BriefDialog open={adding} onClose={() => setAdding(false)} projects={data.projects} initial={view.topic} />
      ) : null}
    </>
  )
}

export function TopicPage({ view, project }: { view: View; project: string }) {
  const copy = useCopy(topicCopy)
  const common = useCopy(commonCopy)
  const { data, error, reload } = useTopic(project)
  const [draft, setDraft] = useDraft<BriefDraft>(`brief:${project}`)
  const topic = data?.topic ?? null
  const saveBrief = async () => {
    if (!topic || !draft) return
    await saveTopic(topic, { title: draft.title, brief: draft.brief })
    setDraft(null)
    reload()
  }
  if (data && !topic) return <MissingTopic view={view} projectName={data.projectName} />
  return (
    <>
      <TopicBar view={view} name={topic?.projectName ?? null}>
        {topic ? <HandOff topic={topic} kind="outlines" primary={!topic.outlines.length} before={saveBrief} /> : null}
      </TopicBar>
      {!topic ? (
        error ? (
          <AreaFailure title={common.loadFailed} message={error} onRetry={reload} testId="topic-failed" />
        ) : (
          <LoadingArea title={common.loading} />
        )
      ) : (
        <main ref={keepFocus} tabIndex={-1} className="@container min-h-0 flex-1 overflow-y-auto">
          <div className="grid grid-cols-1 items-start gap-4 p-4 @min-[1120px]:grid-cols-[clamp(15rem,21%,20rem)_minmax(0,1fr)]">
            <BriefEditor key={topic.projectId} topic={topic} draft={draft} onDraft={setDraft} onSave={saveBrief} />
            <section className="min-w-0 self-center" aria-label={copy.outlineTitle}>
              {topic.outlines.length ? (
                <Outlines topic={topic} onChanged={reload} />
              ) : (
                <EmptyArea>
                  <EmptyIntro icon={<Lightbulb />} title={copy.noOutlines} description={copy.noOutlinesHint} />
                </EmptyArea>
              )}
            </section>
          </div>
        </main>
      )}
    </>
  )
}
