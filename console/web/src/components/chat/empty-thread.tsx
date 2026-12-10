import { localized } from '@dfs/contracts'
import { CornerDownLeft, type LucideIcon, MessageCircleQuestionMark, MessageSquare } from 'lucide-react'
import { pluginIcon } from '@/components/plugin-icon'
import { Button } from '@/components/ui/button'
import { ChatEmptyState } from '@/components/ui/chat/chat-states'
import { PROGRESS_EXAMPLE, useThreadExamples } from '@/lib/thread-examples'
import { emptyThreadCopy } from '../../copy/components/chat/empty-thread'
import { useCopy } from '../../lib/language'

function EmptyThreadTitle({ projectLabel }: { projectLabel: string | null }) {
  const copy = useCopy(emptyThreadCopy)

  if (!projectLabel) return copy.newThread
  const [before = '', after = ''] = copy.newIn.split('{project}')
  return (
    <>
      {before}
      <span className="inline-block wrap-anywhere" data-empty-thread-project>
        {projectLabel}
      </span>
      {after}
    </>
  )
}

function ExampleButton({
  icon: Icon,
  name,
  text,
  onExample,
}: {
  icon: LucideIcon
  name: string
  text: string
  onExample: (text: string) => void
}) {
  return (
    <li>
      <Button
        variant="outline"
        data-empty-example
        onClick={() => onExample(text)}
        className="group/example h-auto w-full justify-start gap-3 whitespace-normal px-3 py-2.5 text-left font-normal sm:h-auto"
      >
        <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-foreground text-sm">{name}</span>
          <span className="line-clamp-2 block break-keep wrap-break-word text-muted-foreground text-xs leading-snug">
            {text}
          </span>
        </span>
        <CornerDownLeft
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground opacity-0! transition-opacity group-hover/example:opacity-100! group-focus-visible/example:opacity-100!"
        />
      </Button>
    </li>
  )
}

export function EmptyThread({
  projectId,
  projectLabel,
  projectHint,
  onExample,
}: {
  projectId: string
  projectLabel: string | null
  projectHint?: string
  onExample: (text: string) => void
}) {
  const copy = useCopy(emptyThreadCopy)

  const examples = useThreadExamples(projectId)
  return (
    <ChatEmptyState
      icon={<MessageSquare />}
      title={
        <span className="font-semibold text-lg leading-7" title={projectHint}>
          <EmptyThreadTitle projectLabel={projectLabel} />
        </span>
      }
    >
      {examples ? (
        <ul className="flex w-full flex-col gap-2 text-left" aria-label={copy.examples}>
          {examples.map((example) => (
            <ExampleButton
              key={example.stage}
              icon={pluginIcon(example.icon)}
              name={localized(example.name)}
              text={localized(example.text)}
              onExample={onExample}
            />
          ))}
          <ExampleButton
            icon={MessageCircleQuestionMark}
            name={localized(PROGRESS_EXAMPLE.name)}
            text={localized(PROGRESS_EXAMPLE.text)}
            onExample={onExample}
          />
        </ul>
      ) : null}
    </ChatEmptyState>
  )
}
