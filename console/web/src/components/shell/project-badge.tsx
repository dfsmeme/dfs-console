import { Avatar, AvatarFallback } from '@dfs/ui/components/ui/avatar'
import { cn } from '@dfs/ui/lib/utils'
import { FolderKanban } from 'lucide-react'
import type { CSSProperties } from 'react'
import { type BadgeLook, type BadgeOf, projectBadgeLook, projectBadges } from '@/lib/project-badge'
import { useCachedProjectList } from '@/lib/projects'

export interface BadgeProject {
  id: string
  name: string
}

const BADGE_TONES: Record<number, string> = {
  1: 'bg-badge-1',
  2: 'bg-badge-2',
  3: 'bg-badge-3',
  4: 'bg-badge-4',
  5: 'bg-badge-5',
  6: 'bg-badge-6',
}

const looksOfList = new WeakMap<readonly BadgeOf[], ReadonlyMap<string, BadgeLook>>()

function listLooks(projects: readonly BadgeOf[] | undefined) {
  if (!projects) return null
  const cached = looksOfList.get(projects)
  if (cached) return cached
  const looks = projectBadges(projects)
  looksOfList.set(projects, looks)
  return looks
}

export function ProjectBadge({
  project,
  className,
  soft = false,
}: {
  project: BadgeProject | null
  className?: string
  soft?: boolean
}) {
  const list = useCachedProjectList()
  const look = project ? projectBadgeLook(project, listLooks(list?.projects)) : null
  const label = look?.label ?? null
  const tone = look?.tone ?? null
  return (
    <Avatar
      aria-hidden="true"
      data-badge-tone={tone ?? undefined}
      className={cn('size-8 rounded-lg font-semibold text-xs', className)}
    >
      <AvatarFallback
        className={cn(
          tone ? (soft ? 'badge-soft' : cn('text-white', BADGE_TONES[tone])) : 'border bg-background text-foreground',
        )}
        style={tone && soft ? ({ '--badge-tone': `var(--badge-${tone})` } as CSSProperties) : undefined}
      >
        {label ? (
          <span className={cn(label.length > 2 && 'tracking-[-0.04em]')}>{label}</span>
        ) : (
          <FolderKanban className="size-4" />
        )}
      </AvatarFallback>
    </Avatar>
  )
}
