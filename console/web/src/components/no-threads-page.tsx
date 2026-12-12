import { Button } from '@dfs/ui/components/ui/button'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { MessageSquarePlus } from 'lucide-react'
import { EmptyArea } from '@/components/empty-area'
import { ContentFrame } from '@/components/shell/app-shell'
import { Link } from '@/lib/router'
import { draftPath } from '@/lib/routes'
import type { ProjectSummary } from '../../../shared/api'
import { projectHint, projectLabel } from '../../../shared/project-title'
import { noThreadsPageCopy } from '../copy/components/no-threads-page'
import { useCopy } from '../lib/language'

export function NoThreadsPage({ project }: { project: ProjectSummary }) {
  const copy = useCopy(noThreadsPageCopy)

  const label = projectLabel(project)
  return (
    <ContentFrame crumbs={[{ label }]}>
      <EmptyArea>
        <Empty data-no-threads={project.id}>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MessageSquarePlus />
            </EmptyMedia>
            <EmptyTitle className="font-semibold text-lg leading-7" title={projectHint(project)}>
              {copy.noThreads(label)}
            </EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button size="lg" render={<Link to={draftPath(project.id)} />} data-no-threads-new>
              <MessageSquarePlus />
              {copy.newThread}
            </Button>
          </EmptyContent>
        </Empty>
      </EmptyArea>
    </ContentFrame>
  )
}
