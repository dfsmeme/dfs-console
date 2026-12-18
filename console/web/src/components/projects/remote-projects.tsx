import { pluginBase } from '@dfs/contracts'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dfs/ui/components/ui/table'
import { MonitorSmartphone } from 'lucide-react'
import { formatDate } from '@/lib/format'
import { remoteSessionProblem, useDraftAccess } from '@/lib/projects'
import { useRemote } from '@/lib/remote'
import { Link } from '@/lib/router'
import { draftPath, projectPath } from '@/lib/routes'
import { latestThreadOf, useThreads } from '@/lib/threads'
import { type RemoteProjectStatus, type RemoteProjectView, remoteProjectId } from '../../../../shared/api'
import { remoteProjectsCopy } from '../../copy/components/projects/remote-projects'
import { useCopy } from '../../lib/language'

const RENDERS_VIEW = 'renders'

const STATUS_VARIANT: Record<RemoteProjectStatus, 'success' | 'outline' | 'warning' | 'error'> = {
  online: 'success',
  offline: 'outline',
  revoked: 'error',
  expired: 'warning',
  unconfirmed: 'warning',
}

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
      className="font-medium text-foreground underline-offset-4 hover:underline"
      data-remote-open-session
    >
      {copy.openSession}
    </Link>
  )
}

export function RemoteProjects({ term = '' }: { term?: string }) {
  const copy = useCopy(remoteProjectsCopy)
  const { view } = useRemote()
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
    <section className="mt-8 max-w-300" data-remote-projects>
      <div className="mb-2 flex items-center justify-between gap-2 px-4">
        <h2 className="flex items-center gap-2 font-medium text-sm">
          <MonitorSmartphone className="size-4 text-muted-foreground" aria-hidden="true" />
          {copy.heading}
        </h2>
        <Link to="/settings/remote" className="text-muted-foreground text-xs underline-offset-4 hover:underline">
          {copy.manage}
        </Link>
      </div>
      <Table className="table-fixed">
        <TableHeader className="sr-only">
          <TableRow>
            <TableHead scope="col">{copy.heading}</TableHead>
            <TableHead scope="col" className="max-sm:hidden">
              {copy.scopes}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {projects.map((project) => (
            <TableRow
              key={`${project.peerId}/${project.projectId}`}
              data-remote-peer-id={project.peerId}
              data-remote-project={project.projectId}
              data-remote-status={project.status}
            >
              <TableCell className="whitespace-normal ps-4">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="min-w-0 wrap-anywhere font-medium">
                    {copy.machineProject(project.peerName, project.title ?? project.name)}
                  </span>
                  <span className="font-mono text-muted-foreground text-xs">{project.fingerprint}</span>
                  {project.generation > 1 && project.status === 'online' ? (
                    <Badge variant="outline">{copy.changed}</Badge>
                  ) : null}
                  <Badge variant={STATUS_VARIANT[project.status]}>{copy.status[project.status]}</Badge>
                </div>
                {project.limited ? (
                  <p className="mt-0.5 text-warning-foreground text-xs" data-remote-limited>
                    {project.limited}
                  </p>
                ) : null}
                <p className="mt-0.5 text-muted-foreground text-xs" data-remote-preview-note>
                  {copy.previewThere(project.peerName)}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span className="text-muted-foreground sm:hidden">
                    {project.scopes.map((scope) => copy.scopeNames[scope]).join(' · ')}
                    <span className="ms-2 tabular-nums">{copy.expiresAt(formatDate(project.expiresAt))}</span>
                  </span>
                  {latestThreadOf(threads, remoteProjectId(project.peerId, project.projectId)) ? (
                    <Link
                      className="font-medium text-foreground hover:underline"
                      to={projectPath(remoteProjectId(project.peerId, project.projectId))}
                    >
                      {copy.history}
                    </Link>
                  ) : null}
                  <OpenSession project={project} />
                  {project.status === 'online' && project.scopes.includes('render') && !project.limited ? (
                    <a
                      href={pluginBase(remoteProjectId(project.peerId, project.projectId), 'editor') + RENDERS_VIEW}
                      target="_blank"
                      rel="noopener"
                      className="font-medium text-foreground underline-offset-4 hover:underline"
                      data-remote-renders
                    >
                      {copy.render}
                    </a>
                  ) : null}
                </div>
              </TableCell>
              <TableCell className="px-3 text-end align-top text-muted-foreground text-xs max-sm:hidden">
                {project.scopes.map((scope) => copy.scopeNames[scope]).join(' · ')}
                <span className="ms-2 tabular-nums">{copy.expiresAt(formatDate(project.expiresAt))}</span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  )
}
