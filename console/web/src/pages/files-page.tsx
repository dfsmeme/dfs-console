import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { Folder, FolderTree, FolderX } from 'lucide-react'
import { useEffect } from 'react'
import { EmptyArea, LoadingArea } from '@/components/empty-area'
import { FilesBrowser } from '@/components/files/files-browser'
import { MissingContent } from '@/components/missing-page'
import { ContentFrame } from '@/components/shell/app-shell'
import { useViewOpen } from '@/components/use-view-open'
import { useGlobalPlugins } from '@/lib/global-plugins'
import { knowProjectPlugins, useProjectEntry } from '@/lib/project-plugins'
import { useCachedProjectList } from '@/lib/projects'
import { Link, navigate } from '@/lib/router'
import { filesPath } from '@/lib/routes'
import { PAGE_OWNER } from '@/lib/view-bridge'
import { usePageDelivery } from '@/pages/plugin-page'
import type { ProjectSummary } from '../../../shared/api'
import { projectHint, projectLabel } from '../../../shared/project-title'
import { filesBrowserCopy } from '../copy/components/files/files-browser'
import { useCopy } from '../lib/language'

const LAST_PROJECT_KEY = 'dfs-files-project'

function rememberProject(projectId: string) {
  try {
    localStorage.setItem(LAST_PROJECT_KEY, projectId)
  } catch {}
}

function rememberedProject() {
  try {
    return localStorage.getItem(LAST_PROJECT_KEY)
  } catch {
    return null
  }
}

function ProjectSwitcher({ projects, current }: { projects: readonly ProjectSummary[]; current: ProjectSummary }) {
  const tx = useCopy(filesBrowserCopy)
  return (
    <Select
      value={current.id}
      onValueChange={(value) => {
        if (typeof value === 'string' && value !== current.id) navigate(filesPath(value))
      }}
    >
      <SelectTrigger
        size="sm"
        className="w-auto min-w-0 max-w-[30%] shrink @[28rem]:max-w-44"
        aria-label={tx.project}
        data-files-project
      >
        <SelectValue>{projectLabel(current)}</SelectValue>
      </SelectTrigger>
      <SelectPopup align="start" alignItemWithTrigger={false}>
        {projects.map((project) => (
          <SelectItem key={project.id} value={project.id} title={projectHint(project)}>
            {projectLabel(project)}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  )
}

function PickProject({ projects }: { projects: readonly ProjectSummary[] }) {
  const tx = useCopy(filesBrowserCopy)
  if (projects.length === 0)
    return <MissingContent title={tx.noProjects} description={tx.pickProject} icon={<FolderTree />} />
  return (
    <EmptyArea className="overflow-y-auto">
      <div className="mx-auto flex w-full max-w-md flex-col gap-3 px-4 py-10" data-files-pick>
        <h2 className="font-semibold text-lg">{tx.pickProject}</h2>
        <ul className="flex flex-col divide-y rounded-lg border">
          {projects.map((project) => (
            <li key={project.id}>
              <Link
                to={filesPath(project.id)}
                className="flex h-11 items-center gap-2 px-3 text-sm hover:bg-accent/50"
                title={projectHint(project)}
              >
                <Folder className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate">{projectLabel(project)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </EmptyArea>
  )
}

export function FilesPage({ projectId }: { projectId: string | null }) {
  const tx = useCopy(filesBrowserCopy)
  const list = useCachedProjectList()
  const globals = useGlobalPlugins()
  const entry = useProjectEntry(projectId)
  const delivery = usePageDelivery()
  const projects = list?.projects ?? null
  const project = projectId ? projects?.find((candidate) => candidate.id === projectId) : undefined
  useViewOpen(PAGE_OWNER, null, entry.plugins, globals)

  useEffect(() => {
    if (projectId || !projects) return
    const last = rememberedProject()
    const target = projects.find((candidate) => candidate.id === last) ?? (projects.length === 1 ? projects[0] : null)
    if (target) navigate(filesPath(target.id), { replace: true })
  }, [projectId, projects])

  useEffect(() => {
    if (!project) return
    rememberProject(project.id)
    knowProjectPlugins(project.id)
  }, [project])

  let content: React.ReactNode
  if (!projects) content = <LoadingArea title={tx.files} />
  else if (!projectId) content = <PickProject projects={projects} />
  else if (!project) content = <MissingContent title={tx.noProject} description={tx.noProjectDesc} icon={<FolderX />} />
  else
    content = (
      <FilesBrowser
        key={project.id}
        projectId={project.id}
        mode="page"
        owner={PAGE_OWNER}
        visible
        delivery={delivery}
        leading={projects.length > 1 ? <ProjectSwitcher projects={projects} current={project} /> : null}
      />
    )

  return (
    <ContentFrame crumbs={project ? [{ label: tx.files }, { label: projectLabel(project) }] : [{ label: tx.files }]}>
      {content}
    </ContentFrame>
  )
}
