import { localized } from '@dfs/contracts'
import { Badge } from '@dfs/ui/components/ui/badge'
import { ChatBubble } from '@dfs/ui/components/ui/chat/chat-bubble'
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from '@dfs/ui/components/ui/collapsible'
import { ChevronRight } from 'lucide-react'
import { ToolImages } from '@/components/chat/tool-images'
import { LoadingArea } from '@/components/empty-area'
import { ContentFrame } from '@/components/shell/app-shell'
import { threadTimelineCopy } from '@/copy/components/chat/thread-timeline'
import { localHistoryCopy } from '@/copy/pages/local-history-page'
import { workStepText, workStepTitle } from '@/lib/chat-menu'
import { formatDate } from '@/lib/format'
import { pickLabel, shownCards } from '@/lib/handoff'
import { useCopy } from '@/lib/language'
import { type TimelineEntry, useThreadEvents } from '@/lib/thread-state'
import { isWorkItem } from '@/lib/work-log'
import type { ThreadSummary, ToolImage } from '../../../shared/api'

function SavedImages({ images }: { images?: ToolImage[] }) {
  const local = images?.filter((image) => /^[0-9a-f]{64}$/.test(image.hash))
  return local?.length ? <ToolImages images={local} /> : null
}

function HistoryEntry({ entry }: { entry: TimelineEntry }) {
  const copy = useCopy(localHistoryCopy)
  const tx = useCopy(threadTimelineCopy)
  if (entry.kind === 'item') {
    const item = entry.item
    if (item.type === 'user') {
      const shown = shownCards(item)
      return (
        <ChatBubble align="end" className="ms-auto max-w-[90%]">
          {shown?.cards.map((card) => (
            <div className="border-s-2 border-muted-foreground ps-3" key={card.key}>
              <p className="font-medium">{card.title}</p>
              {card.text}
              <SavedImages images={card.images} />
            </div>
          ))}
          {item.pick && !shown ? pickLabel(item.pick) : null}
          {shown?.words ?? item.text}
          {!item.card ? <SavedImages images={item.images} /> : null}
          {item.steer === 'pending' || item.steer === 'dropped' ? (
            <span className="text-muted-foreground text-xs">{copy.unsent}</span>
          ) : null}
        </ChatBubble>
      )
    }
    if (item.type === 'assistant')
      return (
        <p>
          <span className="sr-only">{tx.agent}</span>
          {item.text}
        </p>
      )
    if (item.type === 'notice') return <p className="text-muted-foreground">{item.text}</p>
    if (item.type === 'plan')
      return <div>{[item.explanation, ...item.steps.map((step) => step.text)].filter(Boolean).join('\n')}</div>
    if (item.type === 'card') return <p className="text-muted-foreground">{item.title}</p>
    if (isWorkItem(item)) {
      const output =
        item.type === 'tool' || item.type === 'command'
          ? item.output
          : item.type === 'file_change'
            ? item.changes.map((change) => change.diff).join('\n')
            : null
      return (
        <Collapsible>
          <CollapsibleTrigger className="group flex max-w-full items-center gap-1 text-muted-foreground text-xs hover:text-foreground">
            <ChevronRight className="size-4 shrink-0 group-data-panel-open:rotate-90" />
            <span className="truncate">{workStepTitle(item)}</span>
          </CollapsibleTrigger>
          <CollapsiblePanel className="mt-2 rounded-lg bg-muted p-3 font-mono text-xs">
            {[workStepText(item), output].filter(Boolean).join('\n')}
            {item.type === 'tool' ? <SavedImages images={item.images} /> : null}
          </CollapsiblePanel>
        </Collapsible>
      )
    }
    return null
  }
  if (entry.kind === 'turn') {
    const event = entry.event
    return (
      <p className="text-muted-foreground">
        {event.type === 'interrupted' ? event.reason || copy.stopped : event.error}
      </p>
    )
  }
  if (entry.kind === 'approval') {
    const { request, resolution } = entry
    const label = resolution
      ? {
          accept: tx.approved,
          decline: tx.approvalDeclined,
          cancel: tx.approvalCancelled,
          expired: tx.approvalExpired,
        }[resolution.decision]
      : copy.noAnswer
    const subject =
      request.kind === 'question'
        ? request.questions.map((q) => q.question).join('\n')
        : request.kind === 'tool'
          ? [request.name, request.input].join('\n')
          : request.kind === 'file_change'
            ? request.changes.map((c) => c.path).join('\n')
            : request.kind === 'permissions'
              ? request.permissions
              : request.command
    const answers = resolution?.answers?.flatMap((answer) => [...answer.picked, answer.other, answer.note]) ?? []
    return (
      <p className="text-muted-foreground">
        {[label, subject, ...answers, resolution?.feedback].filter(Boolean).join('\n')}
      </p>
    )
  }
  const paths = entry.kind === 'changes' ? entry.files.map((file) => file.path) : entry.paths
  const plugins = entry.plugins.map((plugin) => plugin.summary || localized(plugin.name))
  return (
    <p className="text-muted-foreground">
      {[entry.kind === 'changes' ? copy.changes : copy.undone, ...paths, ...plugins].join('\n')}
    </p>
  )
}

export function LocalHistoryPage({ session }: { session: ThreadSummary }) {
  const copy = useCopy(localHistoryCopy)
  const { thread, loaded } = useThreadEvents(session.id, true, session.historyThrough)
  return (
    <ContentFrame crumbs={[{ label: copy.title, to: '/' }, { label: session.title }]}>
      <div className="min-h-0 flex-1 overflow-y-auto" data-local-history-thread={session.id}>
        <article className="mx-auto flex max-w-3xl flex-col gap-5 px-5 py-6 text-sm leading-6 [overflow-wrap:anywhere] sm:px-8">
          <header className="space-y-2 border-b pb-4">
            <div className="flex items-center gap-3 text-muted-foreground text-xs">
              <Badge variant="outline">{copy.readOnly}</Badge>
              {formatDate(session.updatedAt)}
            </div>
            <h1 className="font-heading font-semibold text-xl">{session.title}</h1>
            <p className="text-muted-foreground">{copy.detail}</p>
          </header>
          {!loaded ? (
            <LoadingArea title={copy.loading} />
          ) : !thread.entries.length ? (
            <p>{copy.empty}</p>
          ) : (
            <div className="flex flex-col gap-5 whitespace-pre-wrap">
              {thread.entries.map((entry) => (
                <HistoryEntry key={entry.key} entry={entry} />
              ))}
            </div>
          )}
        </article>
      </div>
    </ContentFrame>
  )
}
