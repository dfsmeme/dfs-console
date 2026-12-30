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
import { Check, ChevronDown, FolderKanban, Search, TriangleAlert } from 'lucide-react'
import { useMemo } from 'react'
import { Kbd } from '@/components/key-hint'
import { primaryModifierLabel } from '@/components/projects/palette'
import { useAttentionNow } from '@/lib/attention-clock'
import { refreshProjectList, remoteSessionProblem, useCachedProjectList, useDraftAccess } from '@/lib/projects'
import { remoteMachineName, remoteProjectName } from '@/lib/remote-project-label'
import { navigate } from '@/lib/router'
import { projectPath } from '@/lib/routes'
import { type ProjectThreadCount, projectThreadCounts } from '@/lib/thread-list'
import { useThreads } from '@/lib/threads'
import type { ProjectSummary } from '../../../../shared/api'
import { projectHint, projectLabel, shownTitle } from '../../../../shared/project-title'
import { remoteProjectsCopy } from '../../copy/components/projects/remote-projects'
import { newThreadMenuCopy } from '../../copy/components/shell/new-thread-menu'
import { sidebarCopy } from '../../copy/components/shell/sidebar'
import { useCopy } from '../../lib/language'
import { ProjectBadge } from './project-badge'
import { useShell } from './shell-context'
import { ThreadStatus } from './thread-list'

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
  counts?: ReadonlyMap<string, ProjectThreadCount>
  onChoose: (project: ProjectSummary) => void
}

function ProjectChoice({ project, purpose, current, counts, onChoose }: ChoiceProps & { project: ProjectSummary }) {
  const copy = useCopy(remoteProjectsCopy)
  const access = useDraftAccess(project.id)
  const problem = project.remote ? remoteSessionProblem(project.remote, access.grant) : null
  const chosen = project.id === current
  const threads = counts?.get(project.id)
  const disabled = Boolean(project.problem) || (purpose === 'draft' && (!access.grant || problem !== null))
  return (
    <MenuItem
      disabled={disabled}
      onClick={() => {
        if (disabled || (purpose === 'draft' && !access.current())) return
        onChoose(project)
      }}
      title={project.problem ?? `${projectHint(project)}\n${project.dir}`}
      aria-current={chosen ? 'true' : undefined}
      className={cn(chosen && 'font-medium')}
      data-new-thread-project={project.id}
    >
      {project.problem ? (
        <TriangleAlert className="text-warning-foreground" />
      ) : (
        <ProjectBadge project={project} className="h-6 w-8 rounded-md" />
      )}
      <ProjectChoiceLabel project={project} status={copy.status[problem ?? 'online']} />
      {threads?.urgent ? (
        <span className="flex shrink-0 items-center gap-1.5 font-normal text-muted-foreground text-xs tabular-nums">
          <ThreadStatus kind={threads.urgent} />
          {threads.urgentCount}
        </span>
      ) : null}
      {current === undefined ? null : (
        <Check aria-hidden="true" className={cn('size-4 shrink-0', !chosen && 'invisible')} />
      )}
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

export function ProjectSwitcher({ current, onFind }: { current: ProjectSummary | null; onFind: () => void }) {
  const copy = useCopy(newThreadMenuCopy)
  const tx = useCopy(sidebarCopy)
  const { threads } = useThreads()
  const now = useAttentionNow(threads)
  const counts = useMemo(() => projectThreadCounts(threads, now), [threads, now])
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
        className="flex h-9 min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2 font-semibold text-foreground text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring"
      >
        {current ? (
          <ProjectBadge project={current} className="h-7 w-8 rounded-md max-[1199px]:hidden" />
        ) : (
          <FolderKanban className="size-4" />
        )}
        <span className="min-w-0 flex-1 truncate text-start">{current ? projectLabel(current) : copy.allProjects}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
      </MenuTrigger>
      <MenuPopup align="start" className="w-[min(20rem,calc(100vw-2rem))]">
        <ProjectChoices
          purpose="navigate"
          projects={list?.projects ?? []}
          loading={!list}
          current={current?.id ?? null}
          counts={counts}
          onChoose={(p) => go(projectPath(p.id))}
        />
        <MenuSeparator />
        <MenuItem data-find-projects onClick={onFind}>
          <Search />
          <span className="flex-1">{tx.find}</span>
          <Kbd>{primaryModifierLabel()} K</Kbd>
        </MenuItem>
        <MenuItem data-sidebar-item="projects" onClick={() => go('/')}>
          <FolderKanban />
          {copy.allProjects}
        </MenuItem>
      </MenuPopup>
    </Menu>
  )
}
