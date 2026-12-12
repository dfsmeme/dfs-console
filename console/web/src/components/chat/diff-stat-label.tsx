import { cn } from '@dfs/ui/lib/utils'
import { memo } from 'react'
import { diffStatLabelCopy } from '../../copy/components/chat/diff-stat-label'
import { useCopy } from '../../lib/language'

export function hasNonZeroStat(stat: { additions: number; deletions: number }) {
  return stat.additions > 0 || stat.deletions > 0
}

export function formatCompactDiffCount(value: number) {
  if (value < 1000) return String(value)
  if (value < 999_500) {
    const k = value / 1000
    return `${k < 10 ? k.toFixed(1).replace(/\.0$/, '') : Math.round(k)}k`
  }
  if (value < 999_500_000) {
    const m = value / 1_000_000
    return `${m < 10 ? m.toFixed(1).replace(/\.0$/, '') : Math.round(m)}m`
  }
  const b = value / 1_000_000_000
  return `${b < 10 ? b.toFixed(1).replace(/\.0$/, '') : Math.round(b)}b`
}

export const DiffStatLabel = memo(function DiffStatLabel({
  additions,
  deletions,
  className,
  layout = 'aligned',
  muted = false,
  struck = false,
}: {
  additions: number
  deletions: number
  className?: string
  layout?: 'aligned' | 'inline'
  muted?: boolean
  struck?: boolean
}) {
  const copy = useCopy(diffStatLabelCopy)
  return (
    <span
      className={cn(
        'relative',
        layout === 'inline'
          ? 'inline-flex items-center gap-1 align-middle tabular-nums'
          : 'inline-grid grid-cols-[4ch_4ch] gap-2 text-right align-middle tabular-nums',
        className,
      )}
    >
      <span className="sr-only">{(struck ? copy.struck : muted ? copy.planned : copy.done)(additions, deletions)}</span>
      <span
        aria-hidden="true"
        className={cn(
          'font-mono',
          muted ? 'text-muted-foreground' : 'text-success-foreground',
          struck && 'line-through',
        )}
      >
        +{formatCompactDiffCount(additions)}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          'font-mono',
          muted ? 'text-muted-foreground' : 'text-destructive-foreground',
          struck && 'line-through',
        )}
      >
        -{formatCompactDiffCount(deletions)}
      </span>
    </span>
  )
})
