import { copyOf } from '@dfs/contracts'
import { FolderKanban, SquarePen, TriangleAlert } from 'lucide-react'
import { Menu, MenuGroup, MenuGroupLabel, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@/components/ui/menu'
import { SidebarMenuButton, useSidebar } from '@/components/ui/sidebar'
import { refreshProjectList, useCachedProjectList } from '@/lib/projects'
import { navigate } from '@/lib/router'
import { draftPath } from '@/lib/routes'
import { projectHint, projectLabel, shownTitle } from '../../../../shared/project-title'
import { newThreadMenuCopy } from '../../copy/components/shell/new-thread-menu'
import { useCopy } from '../../lib/language'
import { ProjectBadge } from './project-badge'
import { useShell } from './shell-context'

export const NEW_THREAD_LABEL = (): string => copyOf(newThreadMenuCopy).newThread

export function NewThreadMenu() {
  const copy = useCopy(newThreadMenuCopy)

  const list = useCachedProjectList()
  const { closeDrawer, showChat } = useShell()
  const sidebar = useSidebar()
  const railed = sidebar.state === 'collapsed' && !sidebar.isMobile
  const go = (path: string, chat: boolean) => {
    closeDrawer()
    if (chat) showChat(true)
    navigate(path)
  }
  const projects = list?.projects ?? []
  return (
    <Menu
      onOpenChange={(open) => {
        if (open) refreshProjectList().catch(() => {})
      }}
    >
      <MenuTrigger
        render={
          <SidebarMenuButton tooltip={NEW_THREAD_LABEL()} className="font-medium data-popup-open:bg-sidebar-accent" />
        }
        aria-label={NEW_THREAD_LABEL()}
        data-new-thread-menu
      >
        <SquarePen aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{NEW_THREAD_LABEL()}</span>
      </MenuTrigger>
      <MenuPopup align="start" side={railed ? 'right' : 'bottom'} className="w-[min(20rem,calc(100vw-2rem))]">
        <MenuGroup>
          <MenuGroupLabel>{copy.chooseProject}</MenuGroupLabel>
          {list === null ? <p className="px-2 py-1.5 text-muted-foreground text-sm">{copy.loading}</p> : null}
          {list !== null && projects.length === 0 ? (
            <p className="break-keep px-2 py-1.5 text-muted-foreground text-sm">{copy.noProjects}</p>
          ) : null}
          {projects.map((project) => (
            <MenuItem
              key={project.id}
              disabled={Boolean(project.problem)}
              onClick={() => go(draftPath(project.id), true)}
              title={project.problem ?? `${projectHint(project)}\n${project.dir}`}
              data-new-thread-project={project.id}
            >
              {project.problem ? (
                <TriangleAlert className="text-warning-foreground" />
              ) : (
                <ProjectBadge project={project} className="size-6 rounded-md text-[10px]" />
              )}
              <span className="min-w-0 flex-1 truncate">
                {projectLabel(project)}
                {shownTitle(project) ? (
                  <span className="ms-2 text-muted-foreground text-xs">{project.name}</span>
                ) : null}
              </span>
            </MenuItem>
          ))}
        </MenuGroup>
        <MenuSeparator />
        <MenuItem onClick={() => go('/', false)}>
          <FolderKanban />
          {copy.allProjects}
        </MenuItem>
      </MenuPopup>
    </Menu>
  )
}
