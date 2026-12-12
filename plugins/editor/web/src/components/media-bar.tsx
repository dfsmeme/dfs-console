import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import type { CSSProperties, ReactElement } from 'react'

export interface MediaBarMark {
  key: string
  left: number
  width: number
  point: boolean
  highlighted: boolean
  label: string
}

export const MEDIA_BAR_CLASS =
  'group/scrub relative h-7 cursor-pointer touch-none rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'

function hatchOf(highlighted: boolean): CSSProperties {
  const color = highlighted ? 'var(--used-range-strong)' : 'var(--used-range)'
  const line = highlighted ? 3 : 2
  return {
    borderColor: color,
    backgroundImage: `repeating-linear-gradient(135deg, ${color} 0 ${line}px, transparent ${line}px 5px)`,
  }
}

export function UsedBand({ mark, className }: { mark: MediaBarMark; className?: string }) {
  return (
    <span
      className={cn('pointer-events-none absolute', mark.point ? 'rounded-full' : 'rounded-[2px] border', className)}
      style={
        mark.point
          ? { background: mark.highlighted ? 'var(--used-range-strong)' : 'var(--used-range)' }
          : hatchOf(mark.highlighted)
      }
    />
  )
}

export function UsedMarkHint({ mark, children }: { mark: MediaBarMark; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipPopup>{mark.label}</TooltipPopup>
    </Tooltip>
  )
}

export function MediaBar({ percent, marks = [] }: { percent: number; marks?: readonly MediaBarMark[] }) {
  return (
    <>
      {marks.map((mark) => (
        <UsedMarkHint key={mark.key} mark={mark}>
          <span
            className={cn('absolute top-[calc(50%+3px)] bottom-0', mark.highlighted ? 'z-[2]' : 'z-[1]')}
            style={{ left: `${mark.left}%`, width: `${mark.width}%` }}
            data-testid="media-bar-mark"
            data-highlighted={mark.highlighted || undefined}
          >
            <UsedBand mark={mark} className="inset-x-0 top-[3px] h-[5px]" />
          </span>
        </UsedMarkHint>
      ))}
      <span className="pointer-events-none absolute inset-x-0 top-1/2 z-[2] h-1 -translate-y-1/2 overflow-hidden rounded-full bg-foreground/15 transition-[height] group-hover/scrub:h-1.5 group-active/scrub:h-1.5">
        <span className="absolute inset-y-0 left-0 bg-primary" style={{ width: `${percent}%` }} />
      </span>
      <span
        className="pointer-events-none absolute top-1/2 z-[3] h-6 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground transition-[width,height] group-hover/scrub:h-7 group-hover/scrub:w-[3px] group-active/scrub:h-7 group-active/scrub:w-[3px]"
        style={{ left: `${percent}%` }}
        data-testid="media-bar-playhead"
      />
      <span
        className="pointer-events-none absolute top-1/2 z-[3] size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground ring-2 ring-background transition-[width,height] group-hover/scrub:size-3.5 group-active/scrub:size-3.5"
        style={{ left: `${percent}%` }}
      />
    </>
  )
}
