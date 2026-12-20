import { pluginBase } from '@dfs/contracts'
import { Badge } from '@dfs/ui/components/ui/badge'
import { buttonVariants } from '@dfs/ui/components/ui/button'
import { MonitorSmartphone } from 'lucide-react'
import { formatDate } from '@/lib/format'
import { remoteSessionProblem, useDraftAccess } from '@/lib/projects'
import type { useRemote } from '@/lib/remote'
import { Link } from '@/lib/router'
import { draftPath, projectPath } from '@/lib/routes'
import { latestThreadOf, useThreads } from '@/lib/threads'
import { type RemoteProjectView, remoteProjectId } from '../../../../shared/api'
import { remoteProjectsCopy } from '../../copy/components/projects/remote-projects'
import { useCopy } from '../../lib/language'
import { RemoteStatus } from './remote-status'

const RENDERS_VIEW = 'renders'

const action = buttonVariants({ variant: 'ghost', size: 'sm', className: 'text-sm max-md:h-9' })
const primary = buttonVariants({ variant: 'outline', size: 'sm', className: 'text-sm max-md:h-9' })

function OpenSession({ project }: { project: RemoteProjectView }) {
  const copy = useCopy(remoteProjectsCopy)
  const id = remoteProjectId(project.peerId, project.projectId)
  const access = useDraftAccess(id)
  if (remoteSessionProblem(project, access.grant)) return null
  return (
    <Link
      to={draftPath(id)}
      onClick={(event) => {
        if (!access.current()) event.preventDefault()
      }}
      className={primary}
      data-remote-open-session
    >
      {copy.openSession}
    </Link>
  )
}

export function RemoteProjects({ remote, term = '' }: { remote: ReturnType<typeof useRemote>; term?: string }) {
  const copy = useCopy(remoteProjectsCopy)
  const { view, error } = remote
  const { threads } = useThreads()
  const projects =
    view?.projects.filter((project) =>
      [
        project.name,
        project.title,
        project.peerName,
        project.fingerprint,
        remoteProjectId(project.peerId, project.projectId),
      ].some((value) => value?.toLowerCase().includes(term)),
    ) ?? []
  if (!projects.length) return null
  return (
    <section className="@container mt-8 max-w-300" data-remote-projects>
      <div className="mb-2 flex items-center justify-between gap-2 px-4">
        <h2 className="flex items-center gap-2 font-medium text-sm">
          <MonitorSmartphone className="size-4 text-muted-foreground" aria-hidden="true" />
          {copy.heading}
        </h2>
        <Link to="/settings/remote" className="text-sm underline-offset-4 hover:underline">
          {copy.manage}
        </Link>
      </div>
      <ul className="divide-y">
        {projects.map((project) => {
          const id = remoteProjectId(project.peerId, project.projectId)
          const status = error && project.status === 'online' ? 'unavailable' : project.status
          const online = status === 'online'
          const history = latestThreadOf(threads, id)
          return (
            <li
              key={id}
              data-remote-peer-id={project.peerId}
              data-remote-project={project.projectId}
              data-remote-status={status}
              className="flex flex-col gap-2 px-4 py-3 text-sm hover:bg-accent/50 has-focus-visible:inset-ring-2 has-focus-visible:inset-ring-primary/60 @3xl:flex-row @3xl:items-center @3xl:gap-4"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="wrap-anywhere font-medium">{project.title ?? project.name}</span>
                  <RemoteStatus view={view} project={project} status={status} scopes={project.scopes} />
                  {project.generation > 1 && online ? <Badge variant="outline">{copy.changed}</Badge> : null}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
                  <span className="flex min-w-0 items-center gap-2">
                    <bdi className="truncate text-foreground" title={project.peerName}>
                      {project.peerName}
                    </bdi>
                    <span className="shrink-0 font-mono text-foreground">{project.fingerprint}</span>
                  </span>
                  <span className="tabular-nums">{copy.expiresAt(formatDate(project.expiresAt))}</span>
                </div>
                <p className="text-muted-foreground text-xs" data-remote-preview-note>
                  {copy.preview}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1 empty:hidden @3xl:shrink-0">
                {online ? <OpenSession project={project} /> : null}
                {online &&
                project.scopes.includes('render') &&
                !project.limited &&
                !project.pluginIssues?.some((item) => item.plugin === 'editor') ? (
                  <a
                    href={pluginBase(id, 'editor') + RENDERS_VIEW}
                    target="_blank"
                    rel="noopener"
                    className={action}
                    data-remote-renders
                  >
                    {copy.render}
                  </a>
                ) : null}
                {history ? (
                  <Link className={online ? action : primary} to={projectPath(id)}>
                    {copy.history}
                  </Link>
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
