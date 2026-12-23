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
    <section className="flex flex-col gap-3">
      {topic.lead ? (
        <div className="flex flex-col gap-1 rounded-xl border bg-card p-3 text-sm">
          <p className="flex items-center gap-2">
            <span className="text-muted-foreground">{copy.lead}</span>
            <span className="min-w-0 flex-1 truncate">{topic.lead.source}</span>
            <Button size="xs" variant="ghost" render={<a href={topic.lead.url} target="_blank" rel="noreferrer" />}>
              <ExternalLink />
              {common.openSource}
            </Button>
          </p>
          <p>{topic.lead.title}</p>
          {topic.lead.angle ? <p className="text-muted-foreground">{topic.lead.angle}</p> : null}
        </div>
      ) : null}
      <div className="flex flex-col gap-1.5">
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
      <div className="flex flex-col gap-1.5">
        <label htmlFor={briefId} className="font-medium text-sm">
          {copy.brief}
        </label>
        <Textarea
          id={briefId}
          value={brief}
          maxLength={BRIEF_LIMIT}
          placeholder={copy.briefHint}
          className="min-h-40"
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
        <div className="flex justify-end gap-2">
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
        'flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
        chosen && 'border-primary ring-1 ring-primary',
      )}
      data-testid="outline"
      data-outline={version.id}
      data-chosen={chosen || undefined}
    >
      <header className="flex flex-col gap-1">
        <p className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
          <span>{copy.number(version.number)}</span>
          {version.baseNumber ? <span>· {copy.edited(version.baseNumber)}</span> : null}
          <span>· {version.by === 'owner' ? copy.byOwner : copy.byAssistant}</span>
          {chosen ? (
            <Badge variant="success" className="ms-auto">
              {copy.chosen}
            </Badge>
          ) : null}
        </p>
        <h3 className="font-semibold text-base leading-6">{outline.title}</h3>
      </header>
      <div>
        <h4 className={head}>{copy.hook}</h4>
        <p className="whitespace-pre-wrap">{outline.hook}</p>
      </div>
      <div>
        <h4 className={head}>{copy.sections}</h4>
        <ol className="flex list-decimal flex-col gap-2 ps-5">
          {outline.sections.map((section) => (
            <li key={section.point}>
              <p className="whitespace-pre-wrap">{section.point}</p>
              <p className="whitespace-pre-wrap text-muted-foreground">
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
      <footer className="mt-auto flex items-center gap-1.5 pt-1">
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
            {copy.select}
          </BusyButton>
        )}
        <Button size="sm" variant="ghost" onClick={onEdit} data-testid="edit-outline">
          <Pencil />
          {copy.edit}
        </Button>
      </footer>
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
  const group = (batch: number) => (
    <section key={batch} className="flex flex-col gap-2" data-testid="outline-batch">
      {batches.length > 1 ? <h3 className="text-muted-foreground text-xs">{copy.batch(batch)}</h3> : null}
      <div className="grid grid-cols-1 gap-3 @min-[820px]:grid-cols-3">
        {topic.outlines
          .filter((outline) => outline.batch === batch)
          .map((version) => (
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
  const { data } = useTopics()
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
        <EmptyContent className="flex-row flex-wrap justify-center">
          {projectName === null ? null : (
            <Button size="lg" disabled={!data} onClick={() => setAdding(true)}>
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
          <div className="grid grid-cols-1 gap-4 p-4 @min-[1080px]:grid-cols-[minmax(17rem,20rem)_1fr]">
            <BriefEditor key={topic.projectId} topic={topic} draft={draft} onDraft={setDraft} onSave={saveBrief} />
            <section className="min-w-0" aria-label={copy.outlineTitle}>
              {topic.outlines.length ? (
                <Outlines topic={topic} onChanged={reload} />
              ) : (
                <p className="text-muted-foreground text-sm">{copy.noOutlines}</p>
              )}
            </section>
          </div>
        </main>
      )}
    </>
  )
}
