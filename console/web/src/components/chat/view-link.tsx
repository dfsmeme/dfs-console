import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import { type ReactNode, useState } from 'react'
import { pluginIcon } from '@/components/plugin-icon'
import { useGlobalPlugins } from '@/lib/global-plugins'
import { useProjectEntry } from '@/lib/project-plugins'
import { useCachedProjectList } from '@/lib/projects'
import { useThreads } from '@/lib/threads'
import { openViewRequest } from '@/lib/view-bridge'
import { THREADS_NOT_READY, type ViewLink as ViewLinkTarget, viewLinkIcon, viewLinkProblem } from '@/lib/view-open'
import { CHAT_MENU_LINK, useChatMenu } from './chat-menu'
import { CHIP, InlineIcon, OPEN_CHIP, plainText } from './file-link'

export function useViewLinkFacts() {
  const { threads } = useThreads()
  const list = useCachedProjectList()
  return {
    projectOfThread: (threadId: string) =>
      threads ? (threads.find((thread) => thread.id === threadId)?.projectId ?? null) : undefined,
    projectExists: (projectId: string) =>
      list ? list.projects.some((project) => project.id === projectId) : undefined,
  }
}

export function ViewLink({
  href,
  link,
  owner,
  projectId,
  children,
}: {
  href: string
  link: ViewLinkTarget
  owner: string
  projectId: string | null
  children?: ReactNode
}) {
  const globals = useGlobalPlugins()
  const { plugins } = useProjectEntry(projectId)
  const [hint, setHint] = useState<string | null>(null)
  const [hovered, setHovered] = useState(false)
  const { request } = link
  const problem = link.problem ?? (request ? viewLinkProblem(request, projectId, plugins, globals) : null)
  const Icon = pluginIcon(viewLinkIcon(request, [...(globals ?? []), ...(plugins ?? [])]))
  const shown = hint ?? (problem && hovered ? problem : null)
  const menu = useChatMenu({ kind: 'view-link', href, label: plainText(children) ?? '', problem })

  return (
    <Tooltip
      open={shown !== null}
      onOpenChange={(open) => {
        setHovered(open)
        if (!open) setHint(null)
      }}
    >
      <TooltipTrigger
        render={
          <a
            href={href}
            data-view-link={problem ? 'missing' : 'open'}
            {...menu}
            aria-disabled={problem ? true : undefined}
            className={cn(
              CHIP,
              CHAT_MENU_LINK,
              problem ? 'cursor-default text-muted-foreground decoration-muted-foreground/50' : OPEN_CHIP,
            )}
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
              event.preventDefault()
              if (problem) {
                setHint(problem)
                return
              }
              if (!request) {
                setHint(THREADS_NOT_READY())
                return
              }
              const error = openViewRequest(owner, request)
              if (error) setHint(error)
            }}
          />
        }
      >
        <InlineIcon icon={Icon} className={problem ? 'text-muted-foreground' : undefined} />
        {children}
      </TooltipTrigger>
      <TooltipPopup side="top" className="max-w-[min(32rem,90vw)]">
        {shown}
      </TooltipPopup>
    </Tooltip>
  )
}
