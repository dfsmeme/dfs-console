import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { memo, type PointerEvent, type SyntheticEvent, useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { timecode } from '@/editor/timecode'
import type { ValueStore } from '@/lib/value-store'
import { overviewCopy } from '../copy/timeline/overview'
import type { FrameStore } from '../editor/frame-store'
import { type Cluster, condense } from './condense'
import { textWidth } from './labels'
import type { RulerRow, RulerSegment } from './panels'
import type { FrameRange } from './time-range'
import { hideTip } from './tooltip'
import type { Track } from './tracks'

const DRAG_SLOP = 4
const MIN_WINDOW = 14
const CELL_CHROME = 6
const NAME_WIDTH = 60
const CELL_WIDTH = 22

export interface ViewWindow extends FrameRange {
  full: boolean
}

export function overviewFrame(clientX: number, rect: { left: number; width: number }, total: number) {
  if (rect.width <= 0) return 0
  return Math.round(Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * Math.max(0, total - 1))
}

export function pannedFrom(start: ViewWindow, movedFrames: number, total: number) {
  return Math.min(Math.max(0, total - (start.to - start.from)), Math.max(0, start.from + movedFrames))
}

function WindowBox({ view, total, width }: { view: ValueStore<ViewWindow>; total: number; width: number }) {
  const { from, to, full } = useSyncExternalStore(view.subscribe, view.get)
  if (full) return null
  const raw = ((to - from) / total) * width
  const size = Math.min(width, Math.max(MIN_WINDOW, raw))
  const left = Math.min(width - size, Math.max(0, (from / total) * width - (size - raw) / 2))
  return (
    <div
      className="pointer-events-none absolute inset-y-0 rounded-sm border border-primary/70 bg-primary/10"
      style={{ left, width: size }}
      data-testid="overview-window"
    />
  )
}

function Marked({ range, total }: { range: ValueStore<FrameRange | null>; total: number }) {
  const marked = useSyncExternalStore(range.subscribe, range.get)
  if (!marked) return null
  return (
    <div
      className="pointer-events-none absolute inset-y-0 bg-selection/35"
      style={{ left: `${(marked.from / total) * 100}%`, width: `${((marked.to - marked.from) / total) * 100}%` }}
    />
  )
}

function CellName({ view, children }: { view: ValueStore<ViewWindow>; children: string }) {
  const { full } = useSyncExternalStore(view.subscribe, view.get)
  return full ? null : <span className="truncate">{children}</span>
}

function cellReads(label: string, width: number) {
  return width >= Math.min(NAME_WIDTH, textWidth(label) + CELL_CHROME)
}

function cellsOf(rulerRows: readonly RulerRow[], tracks: readonly Track[], pixelsPerFrame: number) {
  const row = rulerRows.find((entry) => entry.layer === 'panel') ?? rulerRows[0]
  if (row)
    return condense(row.segments, pixelsPerFrame, CELL_WIDTH, () => null).map((cluster: Cluster<RulerSegment>) => ({
      key: cluster.key,
      from: cluster.from,
      to: cluster.to,
      label: cluster.items.length === 1 ? (cluster.items[0]?.label ?? '') : '',
    }))
  const track = tracks.find((entry) => entry.kind === 'video') ?? tracks[0]
  return (track?.items ?? []).map(({ key, from, to }) => ({ key, from, to, label: '' }))
}

export const Overview = memo(function Overview({
  store,
  view,
  range,
  rulerRows,
  tracks,
  total,
  fps,
  width,
  onSeek,
  onScrubStart,
  onScrubEnd,
  onPan,
  className,
}: {
  store: FrameStore
  view: ValueStore<ViewWindow>
  range: ValueStore<FrameRange | null>
  rulerRows: readonly RulerRow[]
  tracks: readonly Track[]
  total: number
  fps: number
  width: number
  onSeek: (frame: number) => void
  onScrubStart: () => void
  onScrubEnd: (gesture: SyntheticEvent) => void
  onPan: (from: number) => void
  className?: string
}) {
  const copy = useCopy(overviewCopy)
  const trackRef = useRef<HTMLDivElement>(null)
  const headRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; start: ViewWindow; mode: 'press' | 'pan' | 'seek' } | null>(null)
  const last = Math.max(0, total - 1)
  const cells = useMemo(() => cellsOf(rulerRows, tracks, width / total), [rulerRows, tracks, width, total])
  const describe = copy.timeFrame

  useEffect(() => {
    const place = () => {
      const frame = store.get()
      if (headRef.current) headRef.current.style.left = `${(frame / total) * 100}%`
      trackRef.current?.setAttribute('aria-valuenow', String(frame))
      trackRef.current?.setAttribute('aria-valuetext', describe(timecode(frame, fps), frame))
    }
    place()
    return store.subscribe(place)
  }, [store, total, fps, describe])

  const rectOf = () => trackRef.current?.getBoundingClientRect() ?? { left: 0, width: 0 }
  const seek = (event: PointerEvent) => onSeek(overviewFrame(event.clientX, rectOf(), total))
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    hideTip()
    const start = view.get()
    const frame = overviewFrame(event.clientX, rectOf(), total)
    const inside = !start.full && frame >= start.from && frame <= start.to
    drag.current = { x: event.clientX, start, mode: inside ? 'press' : 'seek' }
    if (inside) return
    onScrubStart()
    onSeek(frame)
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current) return
    const moved = event.clientX - current.x
    if (current.mode === 'press' && Math.abs(moved) > DRAG_SLOP) current.mode = 'pan'
    if (current.mode === 'pan') onPan(pannedFrom(current.start, (moved / Math.max(1, rectOf().width)) * total, total))
    else if (current.mode === 'seek') seek(event)
  }
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current) return
    drag.current = null
    if (current.mode === 'press' && event.type === 'pointerup') seek(event)
    if (current.mode === 'seek') onScrubEnd(event)
  }

  return (
    <div className={cn('shrink-0 border-t bg-background px-2 py-1', className)} data-testid="overview-row">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={copy.label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={0}
        className="relative h-6 cursor-pointer touch-none overflow-clip rounded-sm bg-muted/50 outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-9"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        data-testid="overview"
      >
        {cells.map((cell, index) => (
          <div
            key={cell.key}
            className={cn(
              'pointer-events-none absolute inset-y-0 flex items-center overflow-hidden px-1 text-xs text-muted-foreground tabular-nums',
              index % 2 ? 'bg-foreground/10' : 'bg-foreground/5',
            )}
            style={{ left: `${(cell.from / total) * 100}%`, width: `${((cell.to - cell.from) / total) * 100}%` }}
          >
            {cellReads(cell.label, (cell.to - cell.from) * (width / total)) ? (
              <CellName view={view}>{cell.label}</CellName>
            ) : null}
          </div>
        ))}
        <Marked range={range} total={total} />
        <WindowBox view={view} total={total} width={width} />
        <div
          ref={headRef}
          className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-primary"
          data-testid="overview-playhead"
        />
      </div>
    </div>
  )
})
