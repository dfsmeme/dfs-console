import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { useSidebar } from '@dfs/ui/components/ui/sidebar'
import { cn } from '@dfs/ui/lib/utils'
import { Filter, FolderKanban, SquarePen } from 'lucide-react'
import { useCallback } from 'react'
import { labelBesideBadge } from '@/lib/project-badge'
import { useDraftAccess } from '@/lib/projects'
import { navigate } from '@/lib/router'
import { draftPath } from '@/lib/routes'
import { setThreadFilter } from '@/lib/thread-filter'
import { projectMenuCopy } from '../../copy/components/shell/project-menu'
import { useCopy } from '../../lib/language'
import { ProjectBadge } from './project-badge'
import { useShell } from './shell-context'

export function useShowProjectThreads() {
  const { isMobile, setOpen, setOpenMobile } = useSidebar()
  return useCallback(
    (projectId: string) => {
      setThreadFilter(projectId)
      if (isMobile) setOpenMobile(true)
      else setOpen(true)
    },
    [isMobile, setOpen, setOpenMobile],
  )
}

export function ProjectMenu({
  projectId,
  label,
  hint,
  compact = false,
  className,
}: {
  projectId: string
  label: string
  hint?: string
  compact?: boolean
  className?: string
}) {
  const copy = useCopy(projectMenuCopy)
  const access = useDraftAccess(projectId)
  const showThreads = useShowProjectThreads()
  const { showChat } = useShell()
  return (
    <Menu>
      <MenuTrigger
        aria-label={copy.menu(label)}
        title={hint}
        data-project-menu-trigger={projectId}
        className={cn(
          'flex min-w-0 shrink cursor-pointer items-center gap-1.5 rounded-md px-1 py-0.5 text-muted-foreground text-sm outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent',
          className,
        )}
      >
        <ProjectBadge
          project={{ id: projectId, name: label }}
          className="h-3.5 w-4 shrink-0 rounded-[4px] text-[7.5px]"
        />
        {compact ? null : <span className="min-w-0 truncate">{labelBesideBadge(label)}</span>}
      </MenuTrigger>
      <MenuPopup align="start" className="w-[min(16rem,calc(100vw-2rem))]">
        <MenuItem onClick={() => showThreads(projectId)} data-project-menu-item="only-project">
          <Filter />
          {copy.onlyProject}
        </MenuItem>
        <MenuItem
          disabled={!access.grant}
          onClick={() => {
            if (!access.current()) return
            showChat(true)
            navigate(draftPath(projectId))
          }}
          data-project-menu-item="new-thread"
        >
          <SquarePen />
          {copy.newThread}
        </MenuItem>
        <MenuItem onClick={() => navigate('/')} data-project-menu-item="all-projects">
          <FolderKanban />
          {copy.allProjects}
        </MenuItem>
      </MenuPopup>
    </Menu>
  )
}
