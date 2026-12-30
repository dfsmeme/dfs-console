import { type EditLayer, type EditLayerKind, editEnd, layerEnd } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuPopup,
  ContextMenuSeparator,
} from '@dfs/ui/components/ui/context-menu'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import {
  AudioLines,
  EyeOff,
  Image,
  ImagePlus,
  Maximize2,
  Minus,
  Plus,
  Redo2,
  Scissors,
  Sparkles,
  Type,
  Undo2,
  Video,
} from 'lucide-react'
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { FrameStore } from '@/editor/frame-store'
import { TimeRuler } from '@/timeline/time-ruler'
import { type TimelineTool, TimelineTools } from '@/timeline/timeline-tools'
import { clampZoom, followScroll, wheelZoomFactor } from '@/timeline/zoom'
import { layersCopy } from '../copy/edit/layers'
import { DRAG } from './edit-store'
import { addText, duplicateLayer, removeLayer, restackLayer, splitSelected } from './layer-actions'
import { laneRows, movedTo, snapPoints, snapped, trimEnd, trimStart } from './layers'
import type { Edit } from './use-edit'

const LANE_HEIGHT = 28
const TOUCH_LANE_HEIGHT = 32
const LABEL_WIDTH = 64
const RULER_HEIGHT = 20
const EMPTY_HEIGHT = 120
const MAX_TAIL_SECONDS = 2
const SNAP_PIXELS = 7
const DRAG_PIXELS = 3
const ZOOM_STEP = 1.6

const COLORS: Record<EditLayerKind, string> = {
  video: 'var(--track-video)',
  image: 'var(--track-image)',
  audio: 'var(--track-audio)',
  text: 'var(--track-text)',
  motion: 'var(--track-sequence)',
}

const ICONS: Record<EditLayerKind, ReactNode> = {
  video: <Video />,
  image: <Image />,
  audio: <AudioLines />,
  text: <Type />,
  motion: <Sparkles />,
}

type Grip = 'move' | 'start' | 'end'

interface Dragging {
  layer: EditLayer
  grip: Grip
  x: number
  key: string
  moved: boolean
}

export interface LayerTimelineProps {
  edit: Edit
  store: FrameStore
  fps: number
  total: number
  playing: boolean
  toolsSlot: HTMLElement | null
  viewTool: TimelineTool
  lengthOf: (src: string) => number | null
  empty: ReactNode
  onSeek: (frame: number) => void
  onScrubStart: () => void
  onScrubEnd: (gesture: SyntheticEvent) => void
  onOpenLayer: () => void
  onAddMedia: () => void
  onContentHeight: (height: number) => void
}

function layerTitle(layer: EditLayer) {
  return layer.name || (layer.kind === 'text' ? layer.text : '')
}

export function LayerTimeline(props: LayerTimelineProps) {
  const copy = useCopy(layersCopy)
  const { edit, store, fps, total, playing, lengthOf, onSeek, onOpenLayer, onContentHeight } = props
  const { state, selected, select } = edit
  const { doc } = state
  const lanes = useMemo(() => laneRows(doc), [doc])
  const scrollerRef = useRef<HTMLDivElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ width: 0, left: 0 })
  const [zoom, setZoom] = useState<number | null>(null)
  const [guide, setGuide] = useState<number | null>(null)
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const dragging = useRef<Dragging | null>(null)
  const pending = useRef<number | null>(null)

  const frames = Math.max(total, Math.ceil(editEnd(doc) * fps))
  const room = Math.max(1, view.width - LABEL_WIDTH)
  const span = frames + Math.min(frames / 10, MAX_TAIL_SECONDS * fps)
  const fit = room / span
  const pixels = zoom === null ? fit : clampZoom(zoom, fit)
  const perSecond = pixels * fps
  const contentWidth = Math.max(room, span * pixels)
  const pixelsRef = useRef(pixels)
  pixelsRef.current = pixels

  const selectedClip = useCallback((clip: HTMLButtonElement | null) => {
    const scroller = scrollerRef.current
    if (!scroller || !clip) return
    const reveal = () => {
      const bounds = scroller.getBoundingClientRect()
      const row = clip.getBoundingClientRect()
      const top = row.top - bounds.top - RULER_HEIGHT - 2
      const bottom = row.bottom - bounds.top - scroller.clientHeight + 2
      scroller.scrollTop += Math.min(0, top) || Math.max(0, bottom)
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [])

  const measure = useCallback(() => {
    const scroller = scrollerRef.current
    if (scroller) setView({ width: scroller.clientWidth, left: scroller.scrollLeft })
  }, [])
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [measure])
  useLayoutEffect(() => {
    if (pending.current === null || !scrollerRef.current) return
    scrollerRef.current.scrollLeft = pending.current
    pending.current = null
  })
  const [laneHeight] = useState(() =>
    window.matchMedia('(pointer: coarse)').matches ? TOUCH_LANE_HEIGHT : LANE_HEIGHT,
  )
  const contentHeight = RULER_HEIGHT + (lanes.length ? Math.max(3, lanes.length) * laneHeight : EMPTY_HEIGHT) + 16
  useEffect(() => onContentHeight(contentHeight), [contentHeight, onContentHeight])

  const applyZoom = useCallback(
    (next: number, anchor: number) => {
      const scroller = scrollerRef.current
      const wanted = clampZoom(next, fit)
      const frame = ((scroller?.scrollLeft ?? 0) + anchor) / pixelsRef.current
      pending.current = Math.max(0, frame * wanted - anchor)
      setZoom(wanted <= fit * 1.0001 ? null : wanted)
    },
    [fit],
  )
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const anchor = event.clientX - scroller.getBoundingClientRect().left - LABEL_WIDTH
      applyZoom(pixelsRef.current * wheelZoomFactor(event.deltaY), Math.max(0, anchor))
    }
    scroller.addEventListener('wheel', onWheel, { passive: false })
    return () => scroller.removeEventListener('wheel', onWheel)
  }, [applyZoom])

  useLayoutEffect(() => {
    const place = (seek = false) => {
      const scroller = scrollerRef.current
      const playhead = playheadRef.current
      if (!scroller || !playhead) return
      const x = store.get() * pixels
      playhead.style.transform = `translateX(${x}px)`
      playhead.style.visibility = x < scroller.scrollLeft - 1 ? 'hidden' : 'visible'
      const outside = x < scroller.scrollLeft || x >= scroller.scrollLeft + room
      const next =
        playing || (seek && outside) ? followScroll({ x, scrollLeft: scroller.scrollLeft, viewWidth: room }) : null
      if (next !== null) scroller.scrollLeft = next
    }
    place()
    const scroller = scrollerRef.current
    const onScroll = () => place()
    scroller?.addEventListener('scroll', onScroll, { passive: true })
    const stop = store.subscribe(() => place(true))
    return () => {
      scroller?.removeEventListener('scroll', onScroll)
      stop()
    }
  }, [store, pixels, playing, room])

  const seekAt = (clientX: number) => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const x = clientX - scroller.getBoundingClientRect().left - LABEL_WIDTH + scroller.scrollLeft
    onSeek(Math.min(total - 1, Math.max(0, Math.round(x / pixels))))
  }
  const scrub = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    props.onScrubStart()
    seekAt(event.clientX)
  }

  const grab = (event: ReactPointerEvent<HTMLElement>, layer: EditLayer, grip: Grip) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    select(layer.id)
    onOpenLayer()
    dragging.current = { layer, grip, x: event.clientX, key: `${DRAG}:${layer.id}:${event.timeStamp}`, moved: false }
  }
  const drag = (event: ReactPointerEvent<HTMLElement>) => {
    const now = dragging.current
    if (!now) return
    if (!now.moved && Math.abs(event.clientX - now.x) < DRAG_PIXELS) return
    now.moved = true
    const { layer, grip } = now
    const by = (event.clientX - now.x) / perSecond
    const from = layer.start + by
    const to = layerEnd(layer) + by
    const edges = grip === 'move' ? [from, to] : grip === 'start' ? [from] : [to]
    const points = event.altKey ? [] : snapPoints(doc, layer.id, [store.get() / fps, total / fps])
    const near = snapped(edges, points, SNAP_PIXELS / perSecond)
    const shift = near?.by ?? 0
    const next =
      grip === 'move'
        ? movedTo(layer, from + shift)
        : grip === 'start'
          ? trimStart(layer, from + shift)
          : trimEnd(layer, to + shift, 'src' in layer ? lengthOf(layer.src) : null)
    setGuide(near ? near.at : null)
    edit.update(next, now.key)
  }
  const drop = () => {
    dragging.current = null
    setGuide(null)
  }

  const undo = useCallback(() => edit.store.undo(), [edit.store])
  const redo = useCallback(() => edit.store.redo(), [edit.store])
  const seconds = () => store.get() / fps
  const latest = useRef({ edit, seconds, undo, redo })
  latest.current = { edit, seconds, undo, redo }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.target instanceof HTMLElement)) return
      if (event.target.closest('input,textarea,select,[contenteditable="true"],[role="dialog"],[role="menu"]')) return
      const now = latest.current
      const command = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      const layer = now.edit.selected
      const run =
        command && key === 'z'
          ? event.shiftKey
            ? now.redo
            : now.undo
          : command && key === 'y'
            ? now.redo
            : command && key === 'd' && layer
              ? () => duplicateLayer(now.edit, layer)
              : !command && !event.altKey && key === 's'
                ? () => splitSelected(now.edit, now.seconds())
                : !command && (event.key === 'Delete' || event.key === 'Backspace') && layer
                  ? () => removeLayer(now.edit, layer)
                  : null
      if (!run) return
      event.preventDefault()
      run()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const usable = state.phase === 'ready'
  const tools: TimelineTool[] = [
    props.viewTool,
    ...(usable
      ? [
          {
            id: 'layer-add-text',
            labeled: true,
            icon: <Type />,
            label: copy.addText,
            hint: copy.addText,
            rank: 1,
            onClick: () => {
              addText(edit, seconds())
              onOpenLayer()
            },
          },
          {
            id: 'layer-add-media',
            labeled: true,
            icon: <ImagePlus />,
            label: copy.addMedia,
            hint: copy.addMedia,
            rank: 2,
            onClick: props.onAddMedia,
          },
        ]
      : []),
    ...(usable && doc.layers.length
      ? [
          {
            id: 'layer-split',
            labeled: true,
            icon: <Scissors />,
            label: copy.split,
            hint: `${copy.split} (S)`,
            rank: 3,
            onClick: () => splitSelected(edit, seconds()),
          },
        ]
      : []),
    ...(state.canUndo
      ? [{ id: 'layer-undo', icon: <Undo2 />, label: copy.undo, hint: copy.undo, rank: 4, onClick: undo }]
      : []),
    ...(state.canRedo
      ? [{ id: 'layer-redo', icon: <Redo2 />, label: copy.redo, hint: copy.redo, rank: 5, onClick: redo }]
      : []),
    {
      id: 'layer-zoom-out',
      icon: <Minus />,
      label: copy.zoomOut,
      hint: copy.zoomOut,
      rank: 7,
      onClick: () => applyZoom(pixels / ZOOM_STEP, room / 2),
    },
    {
      id: 'layer-zoom-in',
      icon: <Plus />,
      label: copy.zoomIn,
      hint: copy.zoomIn,
      rank: 6,
      onClick: () => applyZoom(pixels * ZOOM_STEP, Math.min(room, Math.max(0, store.get() * pixels - view.left))),
    },
    ...(zoom === null
      ? []
      : [
          {
            id: 'layer-zoom-fit',
            icon: <Maximize2 />,
            label: copy.fit,
            hint: copy.fit,
            rank: 8,
            onClick: () => setZoom(null),
          },
        ]),
  ]
  const menuLayer = menu ? (doc.layers.find(({ id }) => id === menu.id) ?? null) : null

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-background" data-testid="layer-timeline">
      <TimelineTools slot={props.toolsSlot} tools={tools} status={null} />
      {state.phase === 'broken' || state.unsaved ? (
        <div
          role="alert"
          className="flex shrink-0 items-center gap-2 border-b bg-destructive/8 px-3 py-1.5 text-destructive-foreground text-xs"
          data-testid="layer-problem"
        >
          <span className="min-w-0 flex-1 break-words">
            {state.phase === 'broken' ? copy.broken(state.error ?? '') : copy.unsaved(state.unsaved ?? '')}
          </span>
          <Button
            size="xs"
            variant="outline"
            onClick={() => void (state.phase === 'broken' ? edit.store.refresh() : edit.store.flush())}
          >
            {copy.retry}
          </Button>
        </div>
      ) : null}
      <div
        ref={scrollerRef}
        className="relative min-h-0 flex-1 select-none overflow-auto"
        onScroll={measure}
        data-testid="layer-scroll"
      >
        <div className="relative min-h-full" style={{ width: LABEL_WIDTH + contentWidth }}>
          <div className="sticky top-0 z-20 flex border-b bg-background" style={{ height: RULER_HEIGHT }}>
            <div className="sticky left-0 z-10 shrink-0 border-r bg-background" style={{ width: LABEL_WIDTH }} />
            <div
              className="flex h-full touch-none bg-muted/40"
              onPointerDown={scrub}
              onPointerMove={(event) => {
                if (event.currentTarget.hasPointerCapture(event.pointerId)) seekAt(event.clientX)
              }}
              onPointerUp={props.onScrubEnd}
              onPointerCancel={props.onScrubEnd}
              data-testid="layer-ruler"
            >
              <TimeRuler
                pixelsPerFrame={pixels}
                fps={fps}
                total={frames}
                visible={{ from: view.left / pixels, to: (view.left + room) / pixels }}
                width={contentWidth}
              />
            </div>
          </div>
          {lanes.map((lane) => (
            <div key={lane.key} className="flex border-border/60 border-b" style={{ height: laneHeight }}>
              <div
                className={cn(
                  'sticky left-0 z-10 flex shrink-0 items-center border-r bg-background px-2 text-muted-foreground text-xs',
                  lane.layers.some((layer) => layer.id === selected?.id) && 'font-medium text-foreground',
                )}
                style={{ width: LABEL_WIDTH }}
              >
                {copy.lanes[lane.kind]}
              </div>
              <div className="relative" style={{ width: contentWidth }}>
                {lane.layers.map((layer) => {
                  const active = selected?.id === layer.id
                  const color = COLORS[layer.kind]
                  const title = copy.layerOf(copy.kinds[layer.kind], layerTitle(layer))
                  return (
                    <div
                      key={layer.id}
                      className="absolute inset-y-0.5"
                      style={{ left: layer.start * perSecond, width: Math.max(6, layer.duration * perSecond) }}
                    >
                      <button
                        ref={active ? selectedClip : null}
                        type="button"
                        className={cn(
                          'flex h-full w-full cursor-grab items-center gap-1 overflow-hidden rounded-md border px-2 text-left text-foreground text-xs outline-none active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3 [&_svg]:shrink-0',
                          active && 'touch-none ring-2 ring-selection',
                          layer.hidden && 'opacity-48',
                        )}
                        style={{
                          background: `color-mix(in srgb, ${color} 16%, var(--background))`,
                          borderColor: `color-mix(in srgb, ${color} 42%, var(--background))`,
                        }}
                        title={title}
                        aria-label={title}
                        aria-pressed={active}
                        onPointerDown={(event) => grab(event, layer, 'move')}
                        onPointerMove={drag}
                        onPointerUp={drop}
                        onPointerCancel={drop}
                        onClick={() => {
                          select(layer.id)
                          onOpenLayer()
                        }}
                        onContextMenu={(event) => {
                          event.preventDefault()
                          select(layer.id)
                          setMenu({ id: layer.id, x: event.clientX, y: event.clientY })
                        }}
                        data-testid="layer-clip"
                        data-layer={layer.id}
                      >
                        {layer.hidden ? <EyeOff /> : ICONS[layer.kind]}
                        <span className="truncate">{layerTitle(layer) || copy.kinds[layer.kind]}</span>
                      </button>
                      {active
                        ? (['start', 'end'] as const).map((grip) => (
                            <div
                              key={grip}
                              className={cn(
                                'absolute inset-y-0 z-10 w-2 cursor-ew-resize touch-none rounded-sm bg-selection pointer-coarse:w-4',
                                grip === 'start' ? '-left-1' : '-right-1',
                              )}
                              title={grip === 'start' ? copy.trimStart : copy.trimEnd}
                              onPointerDown={(event) => grab(event, layer, grip)}
                              onPointerMove={drag}
                              onPointerUp={drop}
                              onPointerCancel={drop}
                              data-testid={`layer-trim-${grip}`}
                            />
                          ))
                        : null}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
          {usable && !lanes.length ? props.empty : null}
          {guide === null ? null : (
            <div
              className="pointer-events-none absolute inset-y-0 z-10 w-px bg-selection"
              style={{ left: LABEL_WIDTH + guide * perSecond }}
              data-testid="layer-guide"
            />
          )}
          <div
            className="pointer-events-none absolute inset-y-0 z-[5] border-l border-dashed"
            style={{ left: LABEL_WIDTH + total * pixels }}
          />
          <div
            ref={playheadRef}
            className={cn('pointer-events-none absolute inset-y-0 z-[21] w-px bg-primary', !lanes.length && 'hidden')}
            style={{ left: LABEL_WIDTH }}
            data-testid="layer-playhead"
          >
            <div className="sticky top-0 -ml-1 h-2 w-[9px] rounded-b-sm bg-primary" />
          </div>
        </div>
      </div>
      <ContextMenu
        open={menuLayer !== null}
        onOpenChange={(open) => {
          if (!open) setMenu(null)
        }}
      >
        <ContextMenuPopup
          anchor={{ getBoundingClientRect: () => new DOMRect(menu?.x ?? 0, menu?.y ?? 0, 0, 0) }}
          side="bottom"
          align="start"
          data-testid="layer-menu"
        >
          {menuLayer ? (
            <>
              <ContextMenuItem onClick={() => splitSelected({ ...edit, selected: menuLayer }, seconds())}>
                {copy.split}
              </ContextMenuItem>
              <ContextMenuItem onClick={() => duplicateLayer(edit, menuLayer)}>{copy.duplicate}</ContextMenuItem>
              <ContextMenuItem onClick={() => edit.update({ ...menuLayer, hidden: !menuLayer.hidden })}>
                {menuLayer.hidden ? copy.show : copy.hide}
              </ContextMenuItem>
              {menuLayer.kind === 'audio' ? null : (
                <>
                  <ContextMenuItem onClick={() => restackLayer(edit, menuLayer, 1)}>{copy.raise}</ContextMenuItem>
                  <ContextMenuItem onClick={() => restackLayer(edit, menuLayer, -1)}>{copy.lower}</ContextMenuItem>
                </>
              )}
              <ContextMenuSeparator />
              <ContextMenuItem variant="destructive" onClick={() => removeLayer(edit, menuLayer)}>
                {copy.remove}
              </ContextMenuItem>
            </>
          ) : null}
        </ContextMenuPopup>
      </ContextMenu>
    </div>
  )
}
