import { Button } from '@dfs/ui/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { MessageSquarePlus } from 'lucide-react'
import { EmptyArea } from '@/components/empty-area'
import { ContentFrame } from '@/components/shell/app-shell'
import { remoteSessionProblem, useDraftAccess } from '@/lib/projects'
import { remoteMachineName, remoteProjectName } from '@/lib/remote-project-label'
import { Link } from '@/lib/router'
import { draftPath } from '@/lib/routes'
import type { ProjectSummary } from '../../../shared/api'
import { projectHint, projectLabel } from '../../../shared/project-title'
import { noThreadsPageCopy } from '../copy/components/no-threads-page'
import { remoteProjectsCopy } from '../copy/components/projects/remote-projects'
import { useCopy } from '../lib/language'

export function NoThreadsPage({ project }: { project: ProjectSummary }) {
  const copy = useCopy(noThreadsPageCopy)
  const remoteCopy = useCopy(remoteProjectsCopy)
  const access = useDraftAccess(project.id)
  const { remote } = project
  const problem = remote ? remoteSessionProblem(remote, access.grant) : null
  const label = projectLabel(project)
  return (
    <ContentFrame crumbs={[{ label }]}>
      <EmptyArea>
        <Empty data-no-threads={project.id}>
          <EmptyHeader className="w-full">
            <EmptyMedia variant="icon">
              <MessageSquarePlus />
            </EmptyMedia>
            <EmptyTitle
              className="max-w-full wrap-anywhere font-semibold text-lg leading-7"
              title={projectHint(project)}
            >
              {copy.noThreads(remote ? remoteProjectName(label, remote) : label)}
            </EmptyTitle>
            {remote ? (
              <EmptyDescription className="flex max-w-full flex-wrap justify-center gap-x-2 gap-y-1 wrap-anywhere">
                <span className="w-full">{remoteMachineName(remote)}</span>
                {remote.fingerprint ? <span className="font-mono">{remote.fingerprint}</span> : null}
                {problem ? <span>{remoteCopy.status[problem]}</span> : null}
              </EmptyDescription>
            ) : null}
          </EmptyHeader>
          <EmptyContent>
            <Button
              size="lg"
              disabled={!access.grant}
              render={access.grant ? <Link to={draftPath(project.id)} /> : undefined}
              onClick={(event) => {
                if (!access.current()) event.preventDefault()
              }}
              data-no-threads-new
            >
              <MessageSquarePlus />
              {copy.newThread}
            </Button>
          </EmptyContent>
        </Empty>
      </EmptyArea>
    </ContentFrame>
  )
}
