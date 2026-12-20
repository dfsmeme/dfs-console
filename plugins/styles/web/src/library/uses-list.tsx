import { copyOf, projectViewLink } from '@dfs/contracts'
import { IconAction } from '@dfs/ui/components/icon-action'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { useRevealed } from '@dfs/ui/lib/loading-delay'
import { cn } from '@dfs/ui/lib/utils'
import { ArrowUpRight, RotateCw, TriangleAlert } from 'lucide-react'
import { embedded, openLinkInHost } from '@/lib/host'
import type { UsesResponse, UsingProject } from '../../../shared/api'
import { areaCopy } from '../copy/library/area'
import { itemDetailCopy } from '../copy/library/item-detail'
import { usesCopy } from '../copy/library/uses'
import { projectLabel, unansweredText } from './use-uses'

const PROJECT_STYLE = { window: 'storyboard', params: { section: 'style' } } as const

export function openProjectStyle(projectId: string) {
  openLinkInHost(projectViewLink(projectId, PROJECT_STYLE)).catch((caught: Error) =>
    toastManager.add({ type: 'error', title: copyOf(usesCopy).openFailed, description: caught.message }),
  )
}

export function UsesLoading() {
  const copy = useCopy(usesCopy)
  const revealed = useRevealed()
  return (
    <span
      className={cn('flex items-center gap-1.5 text-muted-foreground text-sm', !revealed && 'invisible')}
      data-uses="loading"
    >
      <Spinner className="size-3.5" aria-hidden="true" />
      {copy.loading}
    </span>
  )
}

function ProjectUse({ project, namesKnown }: { project: UsingProject; namesKnown: boolean }) {
  const copy = useCopy(usesCopy)
  const label = (
    <span className="min-w-0 wrap-anywhere" title={project.dir ?? undefined}>
      {copy.withRole(projectLabel(project, namesKnown), project.role)}
    </span>
  )
  if (!embedded || project.name === null)
    return (
      <span className="min-w-0 max-w-full" data-using-project={project.id}>
        {label}
      </span>
    )
  return (
    <button
      type="button"
      className="inline-flex min-w-0 max-w-full cursor-pointer items-start gap-0.5 rounded-sm text-start underline decoration-foreground/30 underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:items-center"
      onClick={() => openProjectStyle(project.id)}
      data-using-project={project.id}
    >
      {label}
      <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 opacity-70" aria-hidden="true" />
    </button>
  )
}

export function UsesList({ id, uses, onRetry }: { id: string; uses: UsesResponse | null; onRetry: () => void }) {
  const detail = useCopy(itemDetailCopy)
  const area = useCopy(areaCopy)
  if (!uses) return <UsesLoading />
  const projects = uses.used[id] ?? []
  const unanswered = unansweredText(uses.unanswered)
  return (
    <div className="flex min-w-0 flex-col items-start gap-1 text-sm" data-uses={projects.length}>
      {projects.map((project) => (
        <ProjectUse key={project.id} project={project} namesKnown={uses.projectNamesKnown} />
      ))}
      {unanswered ? (
        <span className="flex items-center gap-1.5 text-warning-foreground" data-uses-unanswered>
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          {unanswered}
          <IconAction size="icon-xs" label={area.retry} onClick={onRetry}>
            <RotateCw />
          </IconAction>
        </span>
      ) : projects.length ? null : (
        <span className="text-muted-foreground">{detail.unused}</span>
      )}
    </div>
  )
}
