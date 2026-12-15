import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { type KeyboardEvent, useSyncExternalStore } from 'react'
import { timecode } from '@/editor/timecode'
import type { ValueStore } from '@/lib/value-store'
import { rangeLayerCopy } from '../copy/timeline/range-layer'
import { type FrameRange, moveEdge, type RangeEdge } from './time-range'

export const RANGE_EDGE = 'data-range-edge'

export function RangeLayer({
  range,
  pixelsPerFrame,
  fps,
  total,
  left,
  handles,
}: {
  range: ValueStore<FrameRange | null>
  pixelsPerFrame: number
  fps: number
  total: number
  left: number
  handles: boolean
}) {
  const copy = useCopy(rangeLayerCopy)
  const current = useSyncExternalStore(range.subscribe, range.get)
  if (!current) return null
  const width = (current.to - current.from) * pixelsPerFrame
  const step = (edge: RangeEdge) => (event: KeyboardEvent) => {
    const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (!direction) return
    event.preventDefault()
    event.stopPropagation()
    const frames = direction * (event.shiftKey ? Math.round(fps) : 1)
    range.set(moveEdge(current, edge, current[edge] + frames, total))
  }
  const edges: { edge: RangeEdge; label: string; frame: number }[] = [
    { edge: 'from', label: copy.start, frame: current.from },
    { edge: 'to', label: copy.end, frame: current.to },
  ]
  return (
    <div
      className="pointer-events-none absolute inset-y-0 z-[5] border-selection border-x bg-selection/15"
      style={{ left: left + current.from * pixelsPerFrame, width }}
      data-testid={handles ? 'time-range' : undefined}
    >
      {edges.map(({ edge, label, frame }) => {
        const shared = {
          [RANGE_EDGE]: edge,
          className: cn(
            'pointer-events-auto absolute inset-y-0 w-2.5 cursor-ew-resize touch-none outline-none pointer-coarse:w-7',
            edge === 'from' ? '-left-1.5 pointer-coarse:-left-4' : '-right-1.5 pointer-coarse:-right-4',
          ),
        }
        if (!handles) return <div key={edge} {...shared} />
        return (
          <div
            key={edge}
            {...shared}
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={frame}
            aria-valuetext={timecode(frame, fps)}
            onKeyDown={step(edge)}
            data-testid={`range-${edge}`}
          >
            <span className="absolute inset-y-0.5 left-1/2 w-1.5 -translate-x-1/2 rounded-full bg-selection [[data-range-edge]:focus-visible>&]:ring-2 [[data-range-edge]:focus-visible>&]:ring-ring" />
          </div>
        )
      })}
    </div>
  )
}
