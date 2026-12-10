import { copyOf } from '@dfs/contracts'
import { CheckIcon, MessageSquareDashed, RotateCw } from 'lucide-react'
import { Fragment, type ReactElement } from 'react'
import { ErrorText } from '@/components/error-text'
import { ProjectBadge } from '@/components/shell/project-badge'
import { Menu, MenuGroup, MenuGroupLabel, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@/components/ui/menu'
import { formatRelative } from '@/lib/format'
import type { ThreadGroup } from '@/lib/thread-groups'
import { threadStatusBadge } from '@/lib/thread-switcher'
import { shortTitle } from '@/lib/thread-title'
import { cn } from '@/lib/utils'
import type { ThreadState } from '../../../../shared/api'
import { projectHint, projectLabel } from '../../../../shared/project-title'
import { threadSwitcherCopy } from '../../copy/components/chat/thread-switcher'
import { useCopy } from '../../lib/language'
import { PROVIDER_NAMES, ProviderIcon } from './provider-icons'

const TONE_CLASSES = {
  info: { text: 'text-info-foreground', dot: 'bg-info' },
  warning: { text: 'text-warning-foreground', dot: 'bg-warning' },
}

export function StatusDot({
  tone,
  pulse,
  className,
}: {
  tone: 'info' | 'warning'
  pulse?: boolean
  className?: string
}) {
  return (
    <span aria-hidden="true" className={cn('relative flex size-2 shrink-0', className)}>
      {pulse ? (
        <span className={cn('absolute inset-0 animate-ping rounded-full opacity-60', TONE_CLASSES[tone].dot)} />
      ) : null}
      <span className={cn('relative size-2 rounded-full', TONE_CLASSES[tone].dot)} />
    </span>
  )
}

export function ThreadStatusPill({ state }: { state: ThreadState }) {
  const badge = threadStatusBadge(state)
  if (!badge) return null
  return (
    <span className={cn('flex shrink-0 items-center gap-1.5 text-xs', TONE_CLASSES[badge.tone].text)}>
      <StatusDot tone={badge.tone} pulse={badge.pulse} />
      {badge.label}
    </span>
  )
}

function DraftMenuItem({ selected, onSelect }: { selected: boolean; onSelect: () => void }) {
  const copy = useCopy(threadSwitcherCopy)

  return (
    <MenuItem
      onClick={onSelect}
      data-thread-menu-item="new"
      aria-current={selected ? 'true' : undefined}
      className={cn('items-start gap-2 py-1.5', selected && 'bg-accent')}
    >
      <MessageSquareDashed aria-hidden="true" className="mt-0.5 size-3.5" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn('truncate', selected && 'font-medium')}>{copy.newThread}</span>
        <span className="truncate text-muted-foreground text-xs">{copy.unsent}</span>
      </span>
      {selected ? <CheckIcon className="mt-0.5 size-3.5 shrink-0" /> : null}
    </MenuItem>
  )
}

export const THREAD_LIST_FAILED = (): string => copyOf(threadSwitcherCopy).listFailed

export function GroupedThreadMenu({
  groups,
  currentId,
  currentDraft,
  emptyHint,
  failure,
  onRetry,
  onSelect,
  onSelectDraft,
  trigger,
  side = 'bottom',
}: {
  groups: ThreadGroup[] | null
  currentId: string | null
  currentDraft: string | null
  emptyHint: string
  failure: string | null
  onRetry: () => void
  onSelect: (threadId: string) => void
  onSelectDraft: (projectId: string) => void
  trigger: ReactElement
  side?: 'bottom' | 'right'
}) {
  const copy = useCopy(threadSwitcherCopy)

  const shown = groups?.filter((group) => group.threads.length || group.draft) ?? null
  return (
    <Menu>
      <MenuTrigger render={trigger} />
      <MenuPopup align="start" side={side} className="w-[min(22rem,calc(100vw-2rem))]">
        {shown === null && !failure ? (
          <p className="px-2 py-1.5 text-muted-foreground text-sm">{copy.loading}</p>
        ) : null}
        {shown === null && failure ? (
          <>
            <p className="px-2 py-1.5 text-muted-foreground text-sm" data-thread-list-failed>
              {THREAD_LIST_FAILED()}
              <ErrorText text={failure} />
            </p>
            <MenuItem closeOnClick={false} onClick={onRetry}>
              <RotateCw aria-hidden="true" />
              {copy.retry}
            </MenuItem>
          </>
        ) : null}
        {shown?.length === 0 ? <p className="px-2 py-1.5 text-muted-foreground text-sm">{emptyHint}</p> : null}
        {shown?.map((group, index) => (
          <Fragment key={group.project.id}>
            {index > 0 ? <MenuSeparator /> : null}
            <MenuGroup data-thread-menu-group={group.project.id}>
              <MenuGroupLabel className="flex items-center gap-2" title={projectHint(group.project)}>
                <ProjectBadge project={group.project} className="size-4 rounded-sm text-[8px]" />
                <span className="truncate">{projectLabel(group.project)}</span>
              </MenuGroupLabel>
              {group.draft ? (
                <DraftMenuItem
                  selected={group.project.id === currentDraft}
                  onSelect={() => onSelectDraft(group.project.id)}
                />
              ) : null}
              {group.threads.map((thread) => {
                const selected = thread.id === currentId
                return (
                  <MenuItem
                    key={thread.id}
                    onClick={() => onSelect(thread.id)}
                    aria-current={selected ? 'true' : undefined}
                    className={cn('items-start gap-2 py-1.5', selected && 'bg-accent')}
                  >
                    <ProviderIcon provider={thread.provider} className="mt-0.5 size-3.5" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className={cn('truncate', selected && 'font-medium')} title={thread.title}>
                        {shortTitle(thread.title)}
                      </span>
                      <span className="flex min-w-0 items-center gap-2 text-muted-foreground text-xs">
                        <span className="truncate">
                          {PROVIDER_NAMES[thread.provider]} · {formatRelative(thread.updatedAt)}
                        </span>
                        <ThreadStatusPill state={thread.state} />
                      </span>
                    </span>
                    {selected ? <CheckIcon className="mt-0.5 size-3.5 shrink-0" /> : null}
                  </MenuItem>
                )
              })}
            </MenuGroup>
          </Fragment>
        ))}
      </MenuPopup>
    </Menu>
  )
}
