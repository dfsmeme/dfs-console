import { Hint } from '@dfs/ui/components/hint'
import { Button } from '@dfs/ui/components/ui/button'
import { Popover, PopoverPopup, PopoverTrigger } from '@dfs/ui/components/ui/popover'
import { useCopy } from '@dfs/ui/lib/language'
import { ROW_MENU_ATTR } from '@dfs/ui/lib/marquee'
import { cn } from '@dfs/ui/lib/utils'
import { Maximize2, TriangleAlert, Unlink, ZoomIn, ZoomOut } from 'lucide-react'
import {
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { UNTIMED_SHOT_SECONDS } from '../../../shared/animatic'
import type { MotionView, RelayBlock, SeamView, ShotListState } from '../../../shared/api'
import { shotStripCopy } from '../copy/board/shot-strip'
import { FrameView } from './frame-view'
import { TargetNotes } from './review-marks'
import { panelCode, shotCode } from './shot-names'
import {
  blockCenter,
  clockText,
  MAX_PX_PER_SECOND,
  type MotionBand,
  relayColor,
  relayCounts,
  relayNames,
  type StripShot,
  stripLayout,
  tickStep,
  ZOOM_STEP,
} from './strip-layout'

const PAD = 16
const RULER = 20
const PANEL = 26
const GAP = 8
const CAPTION = 22
const LANE = 28
const LOST_ROW = 30
const SCROLLBAR = 14
const CONTROLS = 40
const MIN_FRAME = 96
const MAX_FRAME = 360
const REVEAL_SETTLE_MS = 1000
const CELL_GAP = 4
const VOICE_ROOM = 72

export interface StripView {
  zoom: number | null
  left: number
}

export interface StripHandle {
  view: () => StripView
  revealShot: (id: string) => void
}

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

function useBox(element: { current: HTMLElement | null }) {
  const [box, setBox] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const node = element.current
    if (!node) return
    const measure = () => setBox({ width: node.clientWidth, height: node.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [element])
  return box
}

function median(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 1
}

function Outline({ block, name }: { block: RelayBlock; name: string }) {
  return (
    <span
      className={cn('pointer-events-none absolute rounded-[3px] border-2 border-current', relayColor(name))}
      style={{
        left: `${block.x * 100}%`,
        top: `${block.y * 100}%`,
        width: `${block.width * 100}%`,
        height: `${block.height * 100}%`,
        background: 'color-mix(in oklab, currentColor 16%, transparent)',
      }}
      data-testid="strip-relay-block"
      data-name={name}
    />
  )
}

function SeamMark({
  seam,
  x,
  top,
  height,
  numbers,
  motions,
  relayShown,
  active,
  onActive,
  onOpenMotion,
}: {
  seam: SeamView
  x: number
  top: number
  height: number
  numbers: [string, string]
  motions: readonly MotionView[]
  relayShown: boolean
  active: boolean
  onActive: (open: boolean) => void
  onOpenMotion: (id: string) => void
}) {
  const copy = useCopy(shotStripCopy)

  const open = seam.motions.length === 0
  const unrelayed = relayShown && seam.relay.kind === 'unrelayed'
  const unmeasured = relayShown && seam.relay.kind === 'unmeasured' && !open
  if (!open && !unrelayed && !unmeasured) return null
  if (unmeasured)
    return (
      <Hint label={copy.unmeasured}>
        <span
          className="absolute z-20 size-2 -translate-x-1/2 rounded-full border border-muted-foreground/60 bg-background"
          style={{ left: x, top: top - 4 }}
          data-testid="strip-seam-unmeasured"
        />
      </Hint>
    )
  const tone = unrelayed ? 'text-destructive' : 'text-warning-foreground'
  return (
    <Popover open={active} onOpenChange={onActive}>
      <PopoverTrigger
        render={
          <button
            type="button"
            className={cn(
              'group absolute z-20 flex w-4 -translate-x-1/2 cursor-pointer justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring',
              tone,
            )}
            style={{ left: x, top: top - 8, height: height + 8 }}
            aria-label={`${copy.seamOf(...numbers)} · ${unrelayed ? copy.unrelayed : copy.open}`}
            data-testid={unrelayed ? 'strip-seam-unrelayed' : 'strip-seam-open'}
            data-after={seam.after}
          />
        }
      >
        <span
          className={cn(
            'absolute top-2 bottom-0 border-l-2 border-dashed opacity-60 group-hover:opacity-100',
            unrelayed ? 'border-destructive' : 'border-warning',
            active && 'opacity-100',
          )}
        />
        {unrelayed ? (
          <span className="relative size-3 rounded-full bg-destructive ring-2 ring-background" />
        ) : (
          <TriangleAlert className="relative size-3.5 rounded-sm bg-background" aria-hidden="true" />
        )}
      </PopoverTrigger>
      <PopoverPopup side="bottom" className="w-72" data-testid="strip-seam-popup">
        <div className="flex flex-col gap-2 text-sm">
          <div className="flex items-baseline gap-2">
            <span className={cn('font-medium', tone)}>{unrelayed ? copy.unrelayed : copy.open}</span>
            <span className="text-muted-foreground text-xs">{copy.seamOf(...numbers)}</span>
          </div>
          <p className="text-muted-foreground text-xs">{unrelayed ? copy.unrelayedTip : copy.openTip}</p>
          {motions.length ? (
            <div className="flex flex-col gap-1">
              <span className="text-muted-foreground text-xs">{copy.covering}</span>
              {motions.map((motion) => (
                <button
                  key={motion.id}
                  type="button"
                  className="flex min-w-0 cursor-pointer flex-col items-start rounded-md border px-2 py-1 text-start hover:bg-accent"
                  onClick={() => {
                    onActive(false)
                    onOpenMotion(motion.id)
                  }}
                  data-testid="strip-seam-motion"
                >
                  <span className="font-medium text-xs">{copy.motion(motion.id)}</span>
                  <span className="line-clamp-2 text-muted-foreground text-xs">{motion.text}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  )
}

function Band({
  band,
  x,
  width,
  top,
  opened,
  unread,
  onOpen,
}: {
  band: MotionBand
  x: number
  width: number
  top: number
  opened: boolean
  unread: boolean
  onOpen: () => void
}) {
  const copy = useCopy(shotStripCopy)

  return (
    <button
      type="button"
      className={cn(
        'absolute flex h-6 cursor-pointer items-center gap-1 overflow-hidden rounded-md border px-1.5 text-start text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
        band.long ? 'border-primary/40 bg-primary/10' : 'bg-muted/60',
        opened && 'ring-2 ring-primary',
      )}
      style={{ left: x, width, top }}
      onClick={onOpen}
      aria-label={copy.motion(band.motion.id)}
      aria-pressed={opened}
      data-testid="strip-motion"
      data-motion={band.motion.id}
      data-long={band.long || undefined}
      {...{ [ROW_MENU_ATTR]: band.motion.from }}
    >
      {unread ? <span className="size-1.5 shrink-0 rounded-full bg-info" /> : null}
      <TargetNotes id={band.motion.id} />
      <span className="truncate">{band.motion.text}</span>
    </button>
  )
}

export interface ShotStripProps {
  state: ShotListState
  focused: string | null
  selected: ReadonlySet<string>
  unread: ReadonlySet<string>
  openedMotion: string | null
  onOpenShot: (id: string) => void
  onOpenMotion: (id: string) => void
  start: { view: StripView | null; reveal: string | null }
  handle?: Ref<StripHandle>
}

export function ShotStrip({
  state,
  focused,
  selected,
  unread,
  openedMotion,
  onOpenShot,
  onOpenMotion,
  start,
  handle,
}: ShotStripProps) {
  const copy = useCopy(shotStripCopy)

  const scroller = useRef<HTMLDivElement>(null)
  const box = useBox(scroller)
  const layout = useMemo(() => stripLayout(state), [state])
  const relayShown = state.relayProblem === null
  const names = useMemo(
    () => (relayShown ? relayNames(state.seams) : new Map<string, Set<string>>()),
    [state, relayShown],
  )
  const [zoom, setZoom] = useState<number | null>(start.view?.zoom ?? null)
  const [activeSeam, setActiveSeam] = useState<string | null>(null)

  const lostRow = layout.lost.length ? LOST_ROW : 0
  const lanesHeight = layout.lanes * LANE
  const fixed = RULER + PANEL + GAP + CAPTION + GAP + lanesHeight + lostRow + CONTROLS + SCROLLBAR
  const frameHeight = Math.max(MIN_FRAME, Math.min(MAX_FRAME, box.height - fixed))
  const frameWidth = (frameHeight * state.width) / state.height
  const fit = box.width > PAD * 2 && layout.total > 0 ? (box.width - PAD * 2) / layout.total : 1
  const comfortable = (frameWidth + CELL_GAP * 2) / median(layout.shots.map((entry) => entry.seconds))
  const scale = Math.max(fit, Math.min(MAX_PX_PER_SECOND, zoom ?? comfortable))
  const at = useCallback((seconds: number) => PAD + seconds * scale, [scale])
  const canvasWidth = PAD * 2 + layout.total * scale
  const frameTop = RULER + PANEL + GAP

  const frames = useMemo(() => {
    const rects = new Map<string, Rect>()
    for (const entry of layout.shots) {
      const cell = entry.seconds * scale
      const width = Math.max(0, Math.min(frameWidth, cell - CELL_GAP))
      rects.set(entry.shot.id, {
        x: PAD + entry.start * scale + CELL_GAP / 2,
        y: frameTop,
        width,
        height: (width * state.height) / state.width,
      })
    }
    return rects
  }, [layout, scale, frameWidth, frameTop, state.width, state.height])
  const rowHeight = Math.max(0, ...[...frames.values()].map((rect) => rect.height))
  const lanesTop = frameTop + rowHeight + CAPTION + GAP
  const canvasHeight = lanesTop + lanesHeight + lostRow + CONTROLS

  const lastReveal = useRef<{ x: number; at: number } | null>(null)
  const scrollTo = useCallback((x: number) => {
    const node = scroller.current
    lastReveal.current = { x, at: performance.now() }
    if (node) node.scrollTo({ left: Math.max(0, x - node.clientWidth / 2), behavior: 'smooth' })
  }, [])

  useEffect(() => {
    const node = scroller.current
    if (!node) return
    const observer = new ResizeObserver(() => {
      const last = lastReveal.current
      if (last && performance.now() - last.at < REVEAL_SETTLE_MS)
        node.scrollTo({ left: Math.max(0, last.x - node.clientWidth / 2) })
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useImperativeHandle(
    handle,
    () => ({
      view: () => ({ zoom, left: scroller.current?.scrollLeft ?? 0 }),
      revealShot: (id) => {
        const entry = layout.shots.find((candidate) => candidate.shot.id === id)
        if (entry) scrollTo(at((entry.start + entry.end) / 2))
      },
    }),
    [layout, scrollTo, at, zoom],
  )

  const begun = useRef(false)
  useLayoutEffect(() => {
    const node = scroller.current
    if (begun.current || !node || box.width <= 0) return
    begun.current = true
    if (start.view) node.scrollLeft = start.view.left
    const entry = layout.shots.find((candidate) => candidate.shot.id === start.reveal)
    if (!entry) return
    const x = at((entry.start + entry.end) / 2)
    if (x < node.scrollLeft || x > node.scrollLeft + node.clientWidth) node.scrollLeft = x - node.clientWidth / 2
  }, [box.width, start, layout, at])

  const broken = state.seams.filter((seam) => seam.relay.kind === 'unrelayed')
  const brokenAt = useRef(-1)
  const nextBroken = () => {
    brokenAt.current = (brokenAt.current + 1) % broken.length
    const seam = broken[brokenAt.current]
    const entry = seam && layout.shots.find((candidate) => candidate.shot.id === seam.after)
    if (!entry) return
    scrollTo(at(entry.end))
    setActiveSeam(entry.shot.id)
  }
  const relays = relayCounts(state.seams)

  useEffect(() => {
    const node = scroller.current
    if (!node) return
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      if (node.scrollWidth <= node.clientWidth) return
      node.scrollLeft += event.deltaY
      event.preventDefault()
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [])

  const rezoom = (next: number | 'fit') => {
    const node = scroller.current
    const middle = node ? (node.scrollLeft + node.clientWidth / 2 - PAD) / scale : 0
    const target = next === 'fit' ? fit : Math.max(fit, Math.min(MAX_PX_PER_SECOND, next))
    setZoom(target)
    requestAnimationFrame(() => {
      if (node) node.scrollLeft = middle * target + PAD - node.clientWidth / 2
    })
  }

  const step = tickStep(scale)
  const ticks = Array.from({ length: Math.floor(layout.total / step) + 1 }, (_, index) => index * step)
  const opened = openedMotion ? layout.motions.find((band) => band.motion.id === openedMotion) : undefined
  const motionOf = new Map(state.motions.map((motion) => [motion.id, motion]))

  return (
    <div className="relative min-h-0 flex-1" data-testid="shot-strip">
      <div
        ref={scroller}
        className="absolute inset-0 overflow-auto overscroll-x-contain"
        data-testid="strip-scroller"
        data-scale={scale}
      >
        {box.width > 0 ? (
          <div className="relative" style={{ width: canvasWidth, height: canvasHeight }}>
            {ticks.map((tick) => (
              <span
                key={tick}
                className="absolute top-0 h-4 border-s ps-1 text-[10px] text-muted-foreground tabular-nums leading-4"
                style={{ left: at(tick) }}
              >
                {clockText(tick)}
              </span>
            ))}
            {layout.panels.map((panel, index) => (
              <Hint key={`${panel.id}-${panel.start}`} label={copy.panelTip(panelCode(panel.number - 1), panel.name)}>
                <span
                  className={cn(
                    'absolute flex h-6 items-center overflow-hidden whitespace-nowrap rounded-md px-2 text-xs',
                    index % 2 ? 'bg-muted' : 'bg-muted/60',
                  )}
                  style={{
                    left: at(panel.start) + 1,
                    top: RULER,
                    width: Math.max(4, (panel.end - panel.start) * scale - 2),
                  }}
                  data-testid="strip-panel"
                  data-panel={panel.id}
                >
                  <span className="truncate">
                    <b className="me-1 font-medium">{panel.number}</b>
                    {panel.name}
                  </span>
                </span>
              </Hint>
            ))}
            {layout.panels.map((panel) => (
              <span
                key={`line-${panel.id}-${panel.start}`}
                className="pointer-events-none absolute border-foreground/20 border-s border-dashed"
                style={{ left: at(panel.start), top: RULER, height: canvasHeight - RULER - PAD }}
                data-testid="strip-panel-line"
              />
            ))}
            {opened ? (
              <span
                className="pointer-events-none absolute rounded-md bg-primary/15"
                style={{
                  left: at(opened.start),
                  width: (opened.end - opened.start) * scale,
                  top: frameTop - 4,
                  height: canvasHeight - frameTop - PAD + 4,
                }}
                data-testid="strip-motion-range"
              />
            ) : null}
            {layout.shots.map((entry) => (
              <StripCell
                key={entry.shot.id}
                entry={entry}
                rect={frames.get(entry.shot.id) as Rect}
                cellWidth={entry.seconds * scale}
                left={at(entry.start)}
                state={state}
                voice={entry.shot.fragments.join('')}
                names={names.get(entry.shot.id)}
                focused={focused === entry.shot.id}
                picked={selected.has(entry.shot.id)}
                unread={unread.has(entry.shot.id)}
                onOpen={() => onOpenShot(entry.shot.id)}
              />
            ))}
            {relayShown ? <Links seams={state.seams} layout={layout.shots} frames={frames} /> : null}
            {state.seams.map((seam, index) => {
              const next = layout.shots[index + 1]
              if (!next) return null
              return (
                <SeamMark
                  key={seam.after}
                  seam={seam}
                  x={at(next.start)}
                  top={frameTop}
                  height={Math.max(frames.get(seam.after)?.height ?? 0, frames.get(seam.before)?.height ?? 0)}
                  numbers={[shotCode(index), shotCode(index + 1)]}
                  motions={seam.motions.flatMap((id) => motionOf.get(id) ?? [])}
                  relayShown={relayShown}
                  active={activeSeam === seam.after}
                  onActive={(open) => setActiveSeam(open ? seam.after : null)}
                  onOpenMotion={onOpenMotion}
                />
              )
            })}
            {layout.motions.map((band) => (
              <Band
                key={band.motion.id}
                band={band}
                x={at(band.start) + 1}
                width={Math.max(6, (band.end - band.start) * scale - 2)}
                top={lanesTop + band.lane * LANE}
                opened={band.motion.id === openedMotion}
                unread={unread.has(band.motion.id)}
                onOpen={() => onOpenMotion(band.motion.id)}
              />
            ))}
            {layout.lost.length ? (
              <div
                className="sticky start-4 flex w-max gap-1.5"
                style={{ position: 'absolute', top: lanesTop + lanesHeight + 2 }}
              >
                {layout.lost.map((motion) => (
                  <button
                    key={motion.id}
                    type="button"
                    className={cn(
                      'flex h-6 cursor-pointer items-center gap-1 rounded-md border border-warning/50 px-1.5 text-warning-foreground text-xs hover:bg-accent',
                      motion.id === openedMotion && 'ring-2 ring-primary',
                    )}
                    onClick={() => onOpenMotion(motion.id)}
                    data-testid="strip-motion-lost"
                    data-motion={motion.id}
                  >
                    <Unlink className="size-3" aria-hidden="true" />
                    <span className="font-medium">{motion.id}</span>
                    <span>{copy.spanLost}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      {state.relayProblem ? (
        <p className="pointer-events-none absolute start-4 bottom-3 rounded-md bg-background/90 px-2 py-1 text-muted-foreground text-xs">
          {copy.noRelay(state.relayProblem)}
        </p>
      ) : layout.shots.length > 1 ? (
        <Button
          variant="outline"
          size="sm"
          className="absolute start-4 bottom-3 max-w-[calc(100%-9.5rem)] shadow-sm"
          disabled={!broken.length}
          onClick={nextBroken}
          data-testid="relay-next"
        >
          <Unlink />
          <span className="truncate">{copy.relays(relays.linked, relays.unrelayed)}</span>
        </Button>
      ) : null}
      <div className="absolute end-4 bottom-3 flex gap-1 rounded-lg border bg-background/95 p-0.5 shadow-sm">
        <Hint label={copy.zoomOut}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={copy.zoomOut}
            onClick={() => rezoom(scale / ZOOM_STEP)}
            disabled={scale <= fit + 1e-6}
            data-testid="strip-zoom-out"
          >
            <ZoomOut />
          </Button>
        </Hint>
        <Hint label={copy.fit}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={copy.fit}
            onClick={() => rezoom('fit')}
            data-testid="strip-fit"
          >
            <Maximize2 />
          </Button>
        </Hint>
        <Hint label={copy.zoomIn}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={copy.zoomIn}
            onClick={() => rezoom(scale * ZOOM_STEP)}
            disabled={scale >= MAX_PX_PER_SECOND}
            data-testid="strip-zoom-in"
          >
            <ZoomIn />
          </Button>
        </Hint>
      </div>
    </div>
  )
}

function StripCell({
  entry,
  rect,
  cellWidth,
  left,
  state,
  voice,
  names,
  focused,
  picked,
  unread,
  onOpen,
}: {
  entry: StripShot
  rect: Rect
  cellWidth: number
  left: number
  state: ShotListState
  voice: string
  names: ReadonlySet<string> | undefined
  focused: boolean
  picked: boolean
  unread: boolean
  onOpen: () => void
}) {
  const copy = useCopy(shotStripCopy)

  const { shot } = entry
  const seconds = Number(entry.seconds.toFixed(1))
  const duration = entry.estimated ? copy.estimated(seconds) : copy.seconds(seconds)
  const visible = rect.width >= 6
  const outlined = (shot.blocks ?? []).filter((block) => names?.has(block.name))
  const room = cellWidth - rect.width - CELL_GAP * 3
  return (
    <div
      className="absolute"
      style={{ left, top: rect.y, width: cellWidth, height: rect.height + CAPTION }}
      id={`strip-${shot.id}`}
      data-testid="strip-shot"
      data-shot={shot.id}
      data-estimated={entry.estimated || undefined}
      {...{ [ROW_MENU_ATTR]: shot.id }}
    >
      <button
        type="button"
        className="absolute inset-0 cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onOpen}
        aria-label={shotCode(shot.number - 1)}
        aria-current={focused || undefined}
        data-testid="strip-shot-open"
      />
      {visible ? (
        <span
          className={cn(
            'pointer-events-none absolute top-0 block rounded-lg',
            (focused || picked) && 'ring-2 ring-primary ring-offset-1 ring-offset-background',
          )}
          style={{ left: CELL_GAP / 2, width: rect.width }}
        >
          {shot.hasHtml ? (
            <FrameView
              shot={shot.id}
              frame={shot.frame}
              width={state.width}
              height={state.height}
              thumb
              className="rounded-md"
            >
              {outlined.map((block) => (
                <Outline key={`${block.name}-${block.x}-${block.y}`} block={block} name={block.name} />
              ))}
            </FrameView>
          ) : (
            <span
              className="block rounded-md border border-dashed bg-muted/40"
              style={{ aspectRatio: `${state.width} / ${state.height}` }}
            />
          )}
        </span>
      ) : (
        <span
          className="pointer-events-none absolute inset-x-px top-0 rounded-sm bg-muted"
          style={{ height: rect.height }}
        />
      )}
      {room >= VOICE_ROOM && voice ? (
        <span
          className="pointer-events-none absolute overflow-hidden text-muted-foreground text-xs leading-5"
          style={{ left: rect.width + CELL_GAP * 2, width: room, maxHeight: rect.height }}
          data-testid="strip-voice"
        >
          {voice}
        </span>
      ) : null}
      <span
        className="pointer-events-none absolute start-0.5 flex max-w-full items-center gap-1 overflow-hidden whitespace-nowrap text-muted-foreground text-xs tabular-nums"
        style={{ top: rect.height + 3 }}
      >
        {unread ? <span className="size-1.5 shrink-0 rounded-full bg-info" data-testid="strip-unread" /> : null}
        <b className="font-medium text-foreground">{shot.number}</b>
        <TargetNotes id={shot.id} />
        {cellWidth > 48 ? (
          entry.estimated ? (
            <Hint label={entry.shot.lines.length ? copy.voiceEstimate : copy.estimatedTip(UNTIMED_SHOT_SECONDS)}>
              <span className="pointer-events-auto" data-testid="strip-estimated">
                {duration}
              </span>
            </Hint>
          ) : (
            <span>{duration}</span>
          )
        ) : null}
      </span>
    </div>
  )
}

function Links({
  seams,
  layout,
  frames,
}: {
  seams: readonly SeamView[]
  layout: readonly StripShot[]
  frames: ReadonlyMap<string, Rect>
}) {
  const shots = new Map(layout.map((entry) => [entry.shot.id, entry.shot]))
  const paths = seams.flatMap((seam) => {
    const a = frames.get(seam.after)
    const b = frames.get(seam.before)
    const blocksA = shots.get(seam.after)?.blocks ?? []
    const blocksB = shots.get(seam.before)?.blocks ?? []
    if (!a || !b || a.width < 6 || b.width < 6) return []
    return seam.relay.names.flatMap((name) => {
      const from = blocksA.find((block) => block.name === name)
      const to = blocksB.find((block) => block.name === name)
      if (!from || !to) return []
      const p = blockCenter(from)
      const q = blockCenter(to)
      const x1 = a.x + p.x * a.width
      const y1 = a.y + p.y * a.height
      const x2 = b.x + q.x * b.width
      const y2 = b.y + q.y * b.height
      const middle = (x1 + x2) / 2
      return [
        {
          key: `${seam.after}-${name}`,
          name,
          d: `M${x1},${y1} C${middle},${y1} ${middle},${y2} ${x2},${y2}`,
          x1,
          y1,
          x2,
          y2,
        },
      ]
    })
  })
  return (
    <svg className="pointer-events-none absolute top-0 left-0 size-full overflow-visible" aria-hidden="true">
      {paths.map((path) => (
        <g
          key={path.key}
          className={relayColor(path.name)}
          stroke="currentColor"
          fill="currentColor"
          data-testid="strip-relay-link"
        >
          <path d={path.d} fill="none" strokeWidth={2.5} strokeLinecap="round" />
          <circle cx={path.x1} cy={path.y1} r={3.5} />
          <circle cx={path.x2} cy={path.y2} r={3.5} />
        </g>
      ))}
    </svg>
  )
}
