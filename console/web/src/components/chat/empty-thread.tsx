import { localized } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { ChatEmptyState } from '@dfs/ui/components/ui/chat/chat-states'
import { Menu, MenuPopup, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { ChevronDown, CornerDownLeft, type LucideIcon, MessageCircleQuestionMark, MessageSquare } from 'lucide-react'
import { pluginIcon } from '@/components/plugin-icon'
import { ProjectChoices } from '@/components/shell/new-thread-menu'
import { refreshProjectList, useCachedProjectList } from '@/lib/projects'
import { PROGRESS_EXAMPLE, useThreadExamples } from '@/lib/thread-examples'
import { emptyThreadCopy } from '../../copy/components/chat/empty-thread'
import { useCopy } from '../../lib/language'

function ProjectSwitch({
  projectId,
  projectLabel,
  onMove,
}: {
  projectId: string
  projectLabel: string
  onMove?: (projectId: string) => void
}) {
  const copy = useCopy(emptyThreadCopy)
  const list = useCachedProjectList()
  if (!onMove) {
    return (
      <span className="inline-block wrap-anywhere" data-empty-thread-project>
        {projectLabel}
      </span>
    )
  }
  return (
    <Menu
      onOpenChange={(open) => {
        if (open) refreshProjectList().catch(() => {})
      }}
    >
      <MenuTrigger
        aria-label={copy.switchProject(projectLabel)}
        data-empty-thread-project
        className="inline-flex cursor-pointer items-center gap-0.5 rounded-md px-1 wrap-anywhere underline decoration-muted-foreground/50 decoration-dotted underline-offset-4 outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent"
      >
        {projectLabel}
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      </MenuTrigger>
      <MenuPopup align="center" className="w-[min(20rem,calc(100vw-2rem))]">
        <ProjectChoices
          purpose="draft"
          projects={list?.projects ?? []}
          loading={list === null}
          current={projectId}
          onChoose={(project) => onMove(project.id)}
        />
      </MenuPopup>
    </Menu>
  )
}

function EmptyThreadTitle({
  projectId,
  projectLabel,
  onMove,
}: {
  projectId: string
  projectLabel: string | null
  onMove?: (projectId: string) => void
}) {
  const copy = useCopy(emptyThreadCopy)

  if (!projectLabel) return copy.newThread
  const [before = '', after = ''] = copy.newIn.split('{project}')
  return (
    <>
      {before}
      <ProjectSwitch projectId={projectId} projectLabel={projectLabel} onMove={onMove} />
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
        className="group/example h-auto w-full justify-start gap-3 whitespace-normal px-3 py-2.5 text-left font-normal sm:h-auto [@media(max-height:740px)]:py-2"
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
  onMove,
}: {
  projectId: string
  projectLabel: string | null
  projectHint?: string
  onExample: (text: string) => void
  onMove?: (projectId: string) => void
}) {
  const copy = useCopy(emptyThreadCopy)

  const examples = useThreadExamples(projectId)
  return (
    <ChatEmptyState
      icon={<MessageSquare />}
      title={
        <span className="font-semibold text-base leading-7" title={projectHint}>
          <EmptyThreadTitle projectId={projectId} projectLabel={projectLabel} onMove={onMove} />
        </span>
      }
    >
      {examples ? (
        <ul
          className="flex w-full flex-col gap-2 text-left [@media(max-height:740px)]:gap-1.5"
          aria-label={copy.examples}
        >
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
