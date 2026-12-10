import { memo, type ReactNode } from 'react'
import type { VisibleRange } from './media-views'
import { rulerStep } from './zoom'

export const TimeRuler = memo(function TimeRuler({
  pixelsPerFrame,
  fps,
  total,
  visible,
  width,
}: {
  pixelsPerFrame: number
  fps: number
  total: number
  visible: VisibleRange
  width: number
}) {
  const step = rulerStep(pixelsPerFrame, fps)
  const stepFrames = step * fps
  const first = Math.max(0, Math.floor(visible.from / stepFrames))
  const last = Math.min(Math.ceil(total / stepFrames), Math.ceil(visible.to / stepFrames))
  const marks: ReactNode[] = []
  for (let index = first; index <= last; index++) {
    const frame = index * stepFrames
    if (frame > total) break
    const seconds = index * step
    const label = `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}${step < 1 && seconds % 1 ? '.5' : ''}`
    marks.push(
      <div
        key={index}
        className="absolute top-0 h-full border-l pl-1 font-mono text-[10px] leading-[20px] text-muted-foreground"
        style={{ left: frame * pixelsPerFrame }}
      >
        {label}
      </div>,
    )
  }
  return (
    <div className="relative shrink-0 cursor-pointer overflow-hidden" style={{ width }} data-seek>
      {marks}
    </div>
  )
})
