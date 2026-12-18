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
import { cn } from '@dfs/ui/lib/utils'
import { ChevronDown, FolderKanban, TriangleAlert } from 'lucide-react'
import { refreshProjectList, remoteSessionProblem, useCachedProjectList, useDraftAccess } from '@/lib/projects'
import { remoteMachineName, remoteProjectName } from '@/lib/remote-project-label'
import { navigate } from '@/lib/router'
import { projectPath } from '@/lib/routes'
import type { ProjectSummary } from '../../../../shared/api'
import { projectHint, projectLabel, shownTitle } from '../../../../shared/project-title'
import { remoteProjectsCopy } from '../../copy/components/projects/remote-projects'
import { newThreadMenuCopy } from '../../copy/components/shell/new-thread-menu'
import { useCopy } from '../../lib/language'
import { ProjectBadge } from './project-badge'
import { useShell } from './shell-context'

export const NEW_THREAD_LABEL = (): string => copyOf(newThreadMenuCopy).newThread

function ProjectChoiceLabel({ project, status }: { project: ProjectSummary; status: string }) {
  const { remote } = project
  const label = projectLabel(project)
  const name = shownTitle(project) ? project.name : null
  if (!remote)
    return (
      <span className="min-w-0 flex-1 truncate">
        {label}
        {name ? <span className="ms-2 text-muted-foreground text-xs">{name}</span> : null}
      </span>
    )
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5 wrap-anywhere">
      <span>
        {remoteProjectName(label, remote)}
        {name ? <span className="ms-2 text-muted-foreground text-xs">{remoteProjectName(name, remote)}</span> : null}
      </span>
      <span className="text-muted-foreground text-xs">{remoteMachineName(remote)}</span>
      <span className="flex flex-wrap items-center gap-x-2 text-xs">
        {remote.fingerprint ? <span className="font-mono">{remote.fingerprint}</span> : null}
        <span>{status}</span>
      </span>
    </span>
  )
}

interface ChoiceProps {
  purpose: 'draft' | 'navigate'
  current?: string | null
  onChoose: (project: ProjectSummary) => void
}

function ProjectChoice({ project, purpose, current, onChoose }: ChoiceProps & { project: ProjectSummary }) {
  const copy = useCopy(remoteProjectsCopy)
  const access = useDraftAccess(project.id)
  const problem = project.remote ? remoteSessionProblem(project.remote, access.grant) : null
  const disabled = Boolean(project.problem) || (purpose === 'draft' && (!access.grant || problem !== null))
  return (
    <MenuItem
      disabled={disabled}
      onClick={() => {
        if (disabled || (purpose === 'draft' && !access.current())) return
        onChoose(project)
      }}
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
      <ProjectChoiceLabel project={project} status={copy.status[problem ?? 'online']} />
    </MenuItem>
  )
}

export function ProjectChoices({
  projects,
  loading,
  ...choice
}: ChoiceProps & { projects: readonly ProjectSummary[]; loading: boolean }) {
  const copy = useCopy(newThreadMenuCopy)
  return (
    <MenuGroup>
      <MenuGroupLabel>{copy.chooseProject}</MenuGroupLabel>
      {loading ? <p className="px-2 py-1.5 text-muted-foreground text-sm">{copy.loading}</p> : null}
      {!loading && projects.length === 0 ? (
        <p className="break-keep px-2 py-1.5 text-muted-foreground text-sm">{copy.noProjects}</p>
      ) : null}
      {projects.map((project) => (
        <ProjectChoice key={project.id} project={project} {...choice} />
      ))}
    </MenuGroup>
  )
}

export function ProjectSwitcher({ current }: { current: ProjectSummary | null }) {
  const copy = useCopy(newThreadMenuCopy)
  const list = useCachedProjectList()
  const { closeDrawer } = useShell()
  const go = (path: string) => {
    closeDrawer()
    navigate(path)
  }
  return (
    <Menu
      onOpenChange={(open) => {
        if (open) refreshProjectList().catch(() => {})
      }}
    >
      <MenuTrigger
        title={current ? projectHint(current) : copy.chooseProject}
        data-project-switcher
        className="flex h-9 min-w-0 flex-1 items-center gap-1.5 rounded-lg px-1.5 font-semibold text-foreground text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring"
      >
        {current ? (
          <ProjectBadge project={current} className="size-6 shrink-0 rounded-md max-[1199px]:hidden" />
        ) : (
          <FolderKanban className="size-4" />
        )}
        <span className="truncate">{current ? projectLabel(current) : copy.allProjects}</span>
        <ChevronDown className="size-3 shrink-0" />
      </MenuTrigger>
      <MenuPopup align="start" className="w-[min(20rem,calc(100vw-2rem))]">
        <ProjectChoices
          purpose="navigate"
          projects={list?.projects ?? []}
          loading={!list}
          current={current?.id}
          onChoose={(p) => go(projectPath(p.id))}
        />
        <MenuSeparator />
        <MenuItem data-sidebar-item="projects" onClick={() => go('/')}>
          <FolderKanban />
          {copy.allProjects}
        </MenuItem>
      </MenuPopup>
    </Menu>
  )
}
