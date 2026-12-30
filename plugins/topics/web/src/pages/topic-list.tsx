import { AreaFailure } from '@dfs/ui/components/area-failure'
import { BoardDialog } from '@dfs/ui/components/board-dialog'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { EmptyArea, EmptyIntro, LoadingArea } from '@dfs/ui/components/empty-area'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { EmptyContent } from '@dfs/ui/components/ui/empty'
import { Input } from '@dfs/ui/components/ui/input'
import { Textarea } from '@dfs/ui/components/ui/textarea'
import { useCopy } from '@dfs/ui/lib/language'
import { ChevronRight, Lightbulb, Plus } from 'lucide-react'
import { useState } from 'react'
import { BRIEF_LIMIT, type ProjectOption, TITLE_LIMIT, type TopicSummary } from '../../../shared/api'
import { commonCopy } from '../copy/common'
import { topicCopy } from '../copy/topics'
import { createTopic, useTopics } from '../lib/api'
import { useDraft } from '../lib/draft'
import { dateTime } from '../lib/text'
import { go, type View } from '../lib/view-state'
import { Bar, useAction } from '../parts'
import { ProjectChoice } from '../project-choice'

export function BriefDialog({
  open,
  onClose,
  projects,
  initial = null,
}: {
  open: boolean
  onClose: () => void
  projects: readonly ProjectOption[]
  initial?: string | null
}) {
  const copy = useCopy(topicCopy)
  const common = useCopy(commonCopy)
  const { busy, run } = useAction()
  const [project, setProject] = useState(initial)
  const [draft, setDraft] = useDraft<{ title: string; brief: string }>('new')
  const { title, brief } = draft ?? { title: '', brief: '' }
  const create = () =>
    run('create', copy.createFailed, async () => {
      if (!project) return
      await createTopic(project, title, brief)
      setDraft(null)
      onClose()
      go({ section: 'topics', topic: project })
    })
  return (
    <BoardDialog
      open={open}
      onClose={onClose}
      title={copy.newBrief}
      testId="new-brief"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {common.cancel}
          </Button>
          <BusyButton
            loading={busy === 'create'}
            disabled={!project || !title.trim() || !brief.trim()}
            onClick={create}
            data-testid="new-brief-submit"
          >
            {copy.create}
          </BusyButton>
        </>
      }
    >
      <ProjectChoice projects={projects} value={project} onChange={setProject} />
      <Input
        value={title}
        maxLength={TITLE_LIMIT}
        placeholder={copy.titleField}
        aria-label={copy.titleField}
        onChange={(event) => setDraft({ title: event.target.value, brief })}
        data-testid="new-brief-title"
      />
      <Textarea
        value={brief}
        maxLength={BRIEF_LIMIT}
        placeholder={copy.briefHint}
        aria-label={copy.brief}
        className="min-h-48 [&_textarea]:max-h-[45svh]"
        onChange={(event) => setDraft({ title, brief: event.target.value })}
        data-testid="new-brief-text"
      />
    </BoardDialog>
  )
}

function Row({ topic, view }: { topic: TopicSummary; view: View }) {
  const copy = useCopy(topicCopy)
  const state = topic.selected ? copy.selected : topic.outlines ? copy.unselected : copy.noOutlines
  return (
    <li>
      <button
        type="button"
        className="flex w-full cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 [overflow-wrap:anywhere] text-start outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => go({ ...view, topic: topic.projectId })}
        data-testid="topic-row"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-sm">{topic.title}</span>
          <span className="block text-muted-foreground text-xs">
            {[
              topic.projectName,
              topic.outlines ? copy.outlines(topic.outlines) : null,
              topic.materials ? copy.materials(topic.materials) : null,
              dateTime(topic.updatedAt),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        <Badge variant={topic.selected ? 'success' : topic.outlines ? 'warning' : 'secondary'}>{state}</Badge>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  )
}

export function TopicList({ view }: { view: View }) {
  const copy = useCopy(topicCopy)
  const common = useCopy(commonCopy)
  const { data, error, reload } = useTopics()
  const [adding, setAdding] = useState(false)
  const failure = error ?? data?.projectsError ?? null
  return (
    <>
      <Bar view={view}>
        <Button size="sm" onClick={() => setAdding(true)} disabled={!data || !!failure} data-testid="add-brief">
          <Plus />
          {copy.newBrief}
        </Button>
      </Bar>
      {failure ? (
        <AreaFailure title={common.loadFailed} message={failure} onRetry={reload} testId="topics-failed" />
      ) : !data ? (
        <LoadingArea title={common.loading} />
      ) : data.topics.length ? (
        <main className="min-h-0 flex-1 overflow-y-auto">
          <ul className="mx-auto max-w-[75rem] divide-y px-2 py-2" aria-label={copy.list}>
            {data.topics.map((topic) => (
              <Row key={topic.projectId} topic={topic} view={view} />
            ))}
          </ul>
        </main>
      ) : (
        <EmptyArea data-testid="no-topics">
          <EmptyIntro icon={<Lightbulb />} title={copy.listEmpty} description={copy.listEmptyText} />
          <EmptyContent className="flex-row flex-wrap justify-center">
            <Button size="lg" onClick={() => go({ ...view, section: 'leads' })}>
              {copy.toLeads}
            </Button>
          </EmptyContent>
        </EmptyArea>
      )}
      {data ? <BriefDialog open={adding} onClose={() => setAdding(false)} projects={data.projects} /> : null}
    </>
  )
}
