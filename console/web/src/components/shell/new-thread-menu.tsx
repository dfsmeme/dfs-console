import { copyOf } from '@dfs/contracts'
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from '@dfs/ui/components/ui/menu'
import { SidebarMenuButton, useSidebar } from '@dfs/ui/components/ui/sidebar'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDown, FolderKanban, SquarePen, TriangleAlert } from 'lucide-react'
import type { ReactElement } from 'react'
import { defaultProject } from '@/lib/default-project'
import { refreshProjectList, useCachedProjectList } from '@/lib/projects'
import { navigate } from '@/lib/router'
import { draftPath } from '@/lib/routes'
import { useThreadFilter } from '@/lib/thread-filter'
import type { ProjectSummary } from '../../../../shared/api'
import { projectHint, projectLabel, shownTitle } from '../../../../shared/project-title'
import { newThreadMenuCopy } from '../../copy/components/shell/new-thread-menu'
import { useCopy } from '../../lib/language'
import { ProjectBadge } from './project-badge'
import { useShell } from './shell-context'
import type { SidebarActive } from './sidebar'
import { isDraftListed, useSidebarThreads } from './thread-list'

export const NEW_THREAD_LABEL = (): string => copyOf(newThreadMenuCopy).newThread

function preventBaseUIHandler(event: object) {
  ;(event as { preventBaseUIHandler?: () => void }).preventBaseUIHandler?.()
}

export function ProjectChoices({
  projects,
  loading,
  onChoose,
  current,
}: {
  projects: readonly ProjectSummary[]
  loading: boolean
  onChoose: (project: ProjectSummary) => void
  current?: string | null
}) {
  const copy = useCopy(newThreadMenuCopy)
  return (
    <MenuGroup>
      <MenuGroupLabel>{copy.chooseProject}</MenuGroupLabel>
      {loading ? <p className="px-2 py-1.5 text-muted-foreground text-sm">{copy.loading}</p> : null}
      {!loading && projects.length === 0 ? (
        <p className="break-keep px-2 py-1.5 text-muted-foreground text-sm">{copy.noProjects}</p>
      ) : null}
      {projects.map((project) => (
        <MenuItem
          key={project.id}
          disabled={Boolean(project.problem)}
          onClick={() => onChoose(project)}
          title={project.problem ?? `${projectHint(project)}\n${project.dir}`}
          aria-current={project.id === current ? 'true' : undefined}
          className={cn(project.id === current && 'bg-accent')}
          data-new-thread-project={project.id}
        >
          {project.problem ? (
            <TriangleAlert className="text-warning-foreground" />
          ) : (
            <ProjectBadge project={project} className="size-6 rounded-[5px] text-[10px]" />
          )}
          <span className="min-w-0 flex-1 truncate">
            {projectLabel(project)}
            {shownTitle(project) ? <span className="ms-2 text-muted-foreground text-xs">{project.name}</span> : null}
          </span>
        </MenuItem>
      ))}
    </MenuGroup>
  )
}

export function NewThreadButton({ active }: { active: SidebarActive }) {
  const copy = useCopy(newThreadMenuCopy)
  const list = useCachedProjectList()
  const { closeDrawer, showChat } = useShell()
  const sidebar = useSidebar()
  const railed = sidebar.state === 'collapsed' && !sidebar.isMobile
  const [filter] = useThreadFilter(list?.projects ?? null)
  const { listedDrafts, currentDraft } = useSidebarThreads(active)
  const current = active?.kind === 'conversation' ? active.projectId : null
  const target = defaultProject(list?.projects ?? null, filter, current)
  const highlighted = currentDraft !== null && !isDraftListed(listedDrafts, currentDraft)
  const go = (path: string, chat: boolean) => {
    closeDrawer()
    if (chat) showChat(true)
    navigate(path)
  }
  const start = () => (target ? go(draftPath(target.id), true) : go('/', false))
  const label = target ? copy.newThreadIn(projectLabel(target)) : NEW_THREAD_LABEL()
  const popup = (
    <MenuPopup align="start" side={railed ? 'right' : 'bottom'} className="w-[min(20rem,calc(100vw-2rem))]">
      <ProjectChoices
        projects={list?.projects ?? []}
        loading={list === null}
        onChoose={(project) => go(draftPath(project.id), true)}
      />
      <MenuSeparator />
      <MenuItem onClick={() => go('/', false)}>
        <FolderKanban />
        {copy.allProjects}
      </MenuItem>
    </MenuPopup>
  )
  const onOpenChange = (open: boolean) => {
    if (open) refreshProjectList().catch(() => {})
  }

  if (railed) {
    return (
      <Menu onOpenChange={onOpenChange}>
        <MenuTrigger
          openOnHover
          delay={300}
          render={<SidebarMenuButton className="data-popup-open:bg-sidebar-accent" />}
          aria-label={label}
          data-new-thread
          onClick={(event) => {
            preventBaseUIHandler(event)
            start()
          }}
        >
          <SquarePen aria-hidden="true" />
        </MenuTrigger>
        {popup}
      </Menu>
    )
  }

  const badge: ReactElement | null = target ? (
    <ProjectBadge project={target} className="h-3.5 w-4 shrink-0 rounded-[4px] font-semibold text-[7.5px]" />
  ) : null
  return (
    <div className="flex min-w-0 items-center gap-0.5">
      <SidebarMenuButton
        isActive={highlighted}
        className="min-w-0 flex-1 font-medium"
        onClick={start}
        aria-label={label}
        title={target ? projectHint(target) : undefined}
        data-new-thread
      >
        <SquarePen aria-hidden="true" />
        <span className="min-w-0 truncate">{NEW_THREAD_LABEL()}</span>
        {badge ? (
          <span className="flex min-w-0 items-center gap-1 text-muted-foreground text-xs">
            <span aria-hidden="true">·</span>
            {badge}
          </span>
        ) : null}
      </SidebarMenuButton>
      <Menu onOpenChange={onOpenChange}>
        <MenuTrigger
          aria-label={copy.chooseProject}
          title={copy.chooseProject}
          data-new-thread-menu
          className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-hidden ring-sidebar-ring transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 data-popup-open:bg-sidebar-accent"
        >
          <ChevronDown aria-hidden="true" className="size-4" />
        </MenuTrigger>
        {popup}
      </Menu>
    </div>
  )
}
