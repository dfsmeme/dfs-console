import { copyOf } from '@dfs/contracts'
import { cn } from '@dfs/ui/lib/utils'
import { shotRangesCopy } from '../copy/board/shot-ranges'
import { openShots, type PanelShots, shotsLabel } from './shot-ranges'

export function ShotsLink({ shots, className }: { shots: PanelShots | null; className?: string }) {
  if (!shots) return null
  const label = shotsLabel(shots)
  if (shots.ids.length === 0)
    return (
      <span className={cn('text-muted-foreground text-xs', className)} data-testid="shots-none">
        {label}
      </span>
    )
  return (
    <button
      type="button"
      className={cn(
        'pointer-events-auto relative z-10 cursor-pointer rounded-sm text-xs tabular-nums underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
      aria-label={copyOf(shotRangesCopy).open(label)}
      onClick={() => openShots(shots.ids)}
      data-testid="shots-link"
    >
      {label}
    </button>
  )
}
