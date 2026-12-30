import { copyOf } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { ArrowUpRight } from 'lucide-react'
import { shotRangesCopy } from '../copy/board/shot-ranges'
import { openShots, type PanelShots, shotsLabel } from './shot-ranges'

export function ShotsLink({ shots }: { shots: PanelShots | null }) {
  if (!shots) return null
  const label = shotsLabel(shots)
  if (shots.ids.length === 0)
    return (
      <span className="text-muted-foreground text-xs" data-testid="shots-none">
        {label}
      </span>
    )
  const action = copyOf(shotRangesCopy).open(label)
  return (
    <Button
      variant="ghost"
      size="xs"
      className="-me-2 h-auto max-w-2/3 whitespace-normal text-end tabular-nums"
      title={action}
      aria-label={action}
      onClick={() => openShots(shots.ids)}
      data-testid="shots-link"
    >
      <span className="min-w-0 wrap-anywhere">{label}</span>
      <ArrowUpRight />
    </Button>
  )
}
