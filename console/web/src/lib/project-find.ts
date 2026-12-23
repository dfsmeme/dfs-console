import type { StatusKind } from '@dfs/ui/components/status-mark'
import type { ProjectSummary, ThreadSummary } from '../../../shared/api'
import { projectLabel } from '../../../shared/project-title'
import { threadAttention } from '../../../shared/thread-attention'
import { draftPath, projectPath, threadPath } from './routes'
import { statusOf } from './thread-list'

export type FindResult = { projectId: string; title: string; path: string; text: string } & (
  | { kind: 'project' | 'draft' }
  | { kind: 'thread'; status: StatusKind | null; archived: boolean; actedAt: number }
)

export function findable({
  projects,
  drafts,
  threads,
  now,
}: {
  projects: readonly ProjectSummary[]
  drafts: readonly { projectId: string; title: string }[]
  threads: readonly ThreadSummary[]
  now: number
}): FindResult[] {
  const names = new Map(projects.map((project) => [project.id, `${projectLabel(project)} ${project.name}`]))
  return [
    ...projects
      .filter((project) => !project.problem)
      .map((project) => ({
        kind: 'project' as const,
        projectId: project.id,
        title: projectLabel(project),
        path: projectPath(project.id),
      })),
    ...drafts.map((draft) => ({ kind: 'draft' as const, ...draft, path: draftPath(draft.projectId) })),
    ...threads.map((thread) => ({
      kind: 'thread' as const,
      projectId: thread.projectId,
      title: thread.title,
      path: threadPath(thread.id),
      status: statusOf(threadAttention(thread, now), thread.pinned),
      archived: thread.archived,
      actedAt: thread.actedAt,
    })),
  ].flatMap((result) => {
    const name = names.get(result.projectId)
    return name === undefined ? [] : [{ ...result, text: `${result.title} ${name}`.toLowerCase() }]
  })
}

export function matching(results: readonly FindResult[], query: string) {
  const term = query.trim().toLowerCase()
  return results.filter((result) => result.text.includes(term))
}
