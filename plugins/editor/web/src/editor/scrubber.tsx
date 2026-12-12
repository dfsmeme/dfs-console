import { useCopy } from '@dfs/ui/lib/language'
import { type PointerEvent, useRef, useSyncExternalStore } from 'react'
import { scrubberCopy } from '../copy/editor/scrubber'
import type { FrameStore } from './frame-store'
import { timecode } from './timecode'

interface ScrubberProps {
  store: FrameStore
  durationInFrames: number
  fps: number
  onSeek: (frame: number) => void
  onScrubStart: () => void
  onScrubEnd: (gesture: PointerEvent<HTMLDivElement>) => void
}

export function Scrubber({ store, durationInFrames, fps, onSeek, onScrubStart, onScrubEnd }: ScrubberProps) {
  const copy = useCopy(scrubberCopy)

  const frame = useSyncExternalStore(store.subscribe, store.get)
  const trackRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const last = Math.max(0, durationInFrames - 1)
  const ratio = last > 0 ? frame / last : 0

  const frameAt = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return frame
    return Math.round(Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * last)
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dragging.current = true
    onScrubStart()
    onSeek(frameAt(event.clientX))
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragging.current) onSeek(frameAt(event.clientX))
  }
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return
    dragging.current = false
    event.currentTarget.releasePointerCapture(event.pointerId)
    onScrubEnd(event)
  }

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={-1}
      aria-label={copy.progress}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={frame}
      aria-valuetext={copy.timeFrame(timecode(frame, fps), frame)}
      className="group relative flex h-4 cursor-pointer touch-none items-center"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      <div className="relative h-1 w-full overflow-hidden rounded-full bg-input">
        <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${ratio * 100}%` }} />
      </div>
      <div
        className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border border-border bg-white not-dark:bg-clip-padding shadow-xs/5 transition-[scale] group-hover:scale-110 group-active:scale-120 dark:border-background"
        style={{ left: `${ratio * 100}%` }}
      />
    </div>
  )
}

export function FrameReadout({
  store,
  durationInFrames,
  fps,
}: {
  store: FrameStore
  durationInFrames: number
  fps: number
}) {
  const copy = useCopy(scrubberCopy)

  const frame = useSyncExternalStore(store.subscribe, store.get)
  return (
    <div className="flex items-baseline gap-2 font-mono text-xs tabular-nums" data-testid="frame-readout">
      <span className="text-foreground" data-testid="timecode">
        {timecode(frame, fps)}
      </span>
      <span
        className="hidden text-muted-foreground @[16rem]/transport:inline @[27rem]/transport:hidden @[37.5rem]/transport:inline"
        data-testid="timecode-total"
      >
        / {timecode(Math.max(0, durationInFrames - 1), fps)}
      </span>
      <span className="text-muted-foreground">
        {copy.frames}{' '}
        <span className="text-foreground" data-testid="frame-number">
          {frame}
        </span>
      </span>
    </div>
  )
}
