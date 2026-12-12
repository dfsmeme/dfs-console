import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { ContextMenu, ContextMenuPopup } from '@dfs/ui/components/ui/context-menu'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Minus, Plus, Repeat } from 'lucide-react'
import {
  type KeyboardEvent,
  memo,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { Hint } from '@/components/hint'
import type { FrameStore } from '@/editor/frame-store'
import { clockSpan, durationText } from '@/editor/timecode'
import { ClipMenuContent, type ClipMenuDeps } from '@/timeline/clip-menu'
import { MENU_EDGE } from '@/timeline/clip-menu-model'
import type { LoopRange } from '@/timeline/loop'
import { PanelRuler, panelRulerHeight } from '@/timeline/panel-ruler'
import { type PanelSpan, panelTitle, type RulerRow, type RulerSegment, type SegmentPlay } from '@/timeline/panels'
import { isSelectable, type Selected } from '@/timeline/references'
import { playToggle, rulerCount } from '@/timeline/ruler-toggle'
import { TimeRuler } from '@/timeline/time-ruler'
import { hideTip, showTip, TimelineTooltip } from '@/timeline/tooltip'
import { activeItemAt, type Track } from '@/timeline/tracks'
import { clipElement, useClipMenu } from '@/timeline/use-clip-menu'
import { clampZoom, fitPixelsPerFrame, fitRange, followScroll, wheelZoomFactor, zoomAround } from '@/timeline/zoom'
import { frameTimelineCopy } from '../copy/hyperframes/frame-timeline'
import type { FrameRow, RowItem, RowKind } from './timeline-message'

const LABEL_WIDTH = 64
const TIME_RULER_HEIGHT = 22
const ROW_HEIGHT: Record<RowKind, number> = { captions: 30, video: 28, audio: 28, image: 22, element: 22 }
const TOOLBAR_HEIGHT = 40
const SCROLLBAR_ROOM = 16

const BAR: Record<RowKind, string> = {
  captions: 'before:bg-primary/45',
  video: 'before:bg-track-video/45',
  audio: 'before:bg-track-audio/45',
  image: 'before:bg-track-image/50',
  element: 'before:bg-track-sequence/45',
}

function span(from: number, to: number, fps: number) {
  return copyOf(frameTimelineCopy).spanDuration(clockSpan(from, to, fps), durationText((to - from) / fps))
}

function selectOnKey(event: KeyboardEvent, select: () => void) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  select()
}

const KIND_NAMES: Record<RowKind, LocalizedText> = {
  captions: bothOf(frameTimelineCopy, 'caption'),
  video: bothOf(frameTimelineCopy, 'video'),
  audio: bothOf(frameTimelineCopy, 'audio'),
  image: bothOf(frameTimelineCopy, 'image'),
  element: bothOf(frameTimelineCopy, 'element'),
}

function RowLabel({ label, strong = false }: { label: string; strong?: boolean }) {
  return (
    <div
      className={cn(
        'sticky left-0 z-10 flex shrink-0 items-center border-r bg-background px-3 text-[11px] whitespace-nowrap text-muted-foreground',
        strong && 'font-medium',
      )}
      style={{ width: LABEL_WIDTH }}
      data-no-seek
    >
      {label}
    </div>
  )
}

const ItemRow = memo(function ItemRow({
  row,
  store,
  fps,
  pixelsPerFrame,
  width,
  parentLine,
  selectedKey,
  loopKey,
  onSeek,
  onSelect,
}: {
  row: FrameRow
  store: FrameStore
  fps: number
  pixelsPerFrame: number
  width: number
  parentLine: (code: string | null) => string | null
  selectedKey: string | null
  loopKey: string | null
  onSeek: (frame: number) => void
  onSelect: (selected: Selected) => void
}) {
  const copy = useCopy(frameTimelineCopy)

  const active = useSyncExternalStore(
    store.subscribe,
    useCallback(() => activeItemAt(row.items, store.get())?.key ?? null, [row.items, store]),
  )
  const item = (entry: RowItem) => {
    const clip = entry.item && isSelectable(entry.item) ? entry.item : null
    const selected = clip !== null && entry.key === selectedKey
    const className = cn(
      "absolute inset-y-[2px] flex cursor-pointer items-center overflow-clip rounded-sm border px-1.5 text-left text-[11px] whitespace-nowrap before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:content-['']",
      BAR[row.kind],
      entry.key === active
        ? 'border-primary/35 bg-[color-mix(in_oklab,var(--primary)_7%,var(--muted))]'
        : 'border-border bg-muted',
      clip && 'outline-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring',
      selected && 'z-[1] ring-2 ring-primary ring-offset-1 ring-offset-background',
    )
    const style = {
      left: entry.from * pixelsPerFrame,
      width: Math.max(2, (entry.to - entry.from) * pixelsPerFrame - 1),
    }
    const detail = [span(entry.from, entry.to, fps), parentLine(entry.parent), ...entry.detail]
      .filter(Boolean)
      .join('\n')
    const label = (
      <span className="sticky inline-flex min-w-0 items-center gap-1" style={{ left: LABEL_WIDTH + 6 }}>
        {entry.key === loopKey ? <Repeat className="size-3 shrink-0 text-primary" /> : null}
        <span className="truncate">{entry.label}</span>
      </span>
    )
    if (clip) {
      const select = () => {
        hideTip()
        onSelect({ kind: 'reference', item: clip })
      }
      const interactive = {
        role: 'button',
        tabIndex: 0,
        'aria-label': copy.kindLabel(localized(KIND_NAMES[row.kind]), entry.label),
        onClick: select,
        onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => selectOnKey(event, select),
      }
      return (
        <div
          key={entry.key}
          className={className}
          style={style}
          data-tip={entry.label}
          data-tip-detail={detail}
          data-item={entry.key}
          data-no-seek
          data-selected={selected || undefined}
          data-testid="frame-item"
          {...interactive}
        >
          {label}
        </div>
      )
    }
    return (
      <button
        key={entry.key}
        type="button"
        tabIndex={-1}
        className={className}
        style={style}
        data-tip={entry.label}
        data-tip-detail={detail}
        data-testid="frame-item"
        onClick={() => onSeek(entry.from)}
      >
        {label}
      </button>
    )
  }
  return (
    <div className="flex border-b border-border/60" style={{ height: ROW_HEIGHT[row.kind] }} data-row={row.key}>
      <RowLabel label={row.label} />
      <div className="relative shrink-0 cursor-pointer" style={{ width }} data-seek>
        {row.items.map(item)}
      </div>
    </div>
  )
})

export function FrameTimeline({
  panels,
  rulerRows,
  rows,
  tracks,
  play,
  loopRange,
  selectedKey,
  store,
  durationInFrames,
  fps,
  playing,
  onSeek,
  onScrubStart,
  onScrubEnd,
  onPlaySegment,
  onNoteSegment,
  onLoopRange,
  onSelect,
  onMenuSelect,
  revealSelected = false,
  onContentHeight,
  clipMenu: clipMenuDeps,
}: {
  panels: PanelSpan[]
  rulerRows: RulerRow[]
  rows: FrameRow[]
  tracks: readonly Track[]
  play: SegmentPlay | null
  loopRange: LoopRange | null
  selectedKey: string | null
  store: FrameStore
  durationInFrames: number
  fps: number
  playing: boolean
  onSeek: (frame: number) => void
  onScrubStart: () => void
  onScrubEnd: () => void
  onPlaySegment: (segment: RulerSegment | null, loop: boolean, gesture?: SyntheticEvent) => void
  onNoteSegment?: (segment: RulerSegment) => void
  onLoopRange: (range: LoopRange | null) => void
  onSelect: (selected: Selected) => void
  onMenuSelect?: (selected: Selected) => void
  revealSelected?: boolean
  onContentHeight: (height: number) => void
  clipMenu: ClipMenuDeps
}) {
  const copy = useCopy(frameTimelineCopy)

  const total = Math.max(1, durationInFrames)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLDivElement>(null)
  const clipMenu = useClipMenu(scrollerRef, tracks, true, onMenuSelect ?? onSelect)
  const playheadRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState<number | null>(null)
  const [view, setView] = useState({ width: 0, left: 0 })
  const pendingScroll = useRef<number | null>(null)
  const viewWidth = Math.max(1, view.width - LABEL_WIDTH)
  const fit = fitPixelsPerFrame(viewWidth, total)
  const pixelsPerFrame = zoom === null ? fit : clampZoom(zoom, fit)
  const pixels = useRef(pixelsPerFrame)
  pixels.current = pixelsPerFrame
  const width = Math.ceil(total * pixelsPerFrame)
  const handlers = useRef({ onSeek, onScrubStart, onScrubEnd, playing })
  handlers.current = { onSeek, onScrubStart, onScrubEnd, playing }
  const height =
    TOOLBAR_HEIGHT +
    TIME_RULER_HEIGHT +
    panelRulerHeight(rulerRows) +
    rows.reduce((sum, row) => sum + ROW_HEIGHT[row.kind], 0) +
    SCROLLBAR_ROOM
  useEffect(() => onContentHeight(height), [height, onContentHeight])

  const placePlayhead = useCallback(() => {
    const scroller = scrollerRef.current
    const playhead = playheadRef.current
    if (!scroller || !playhead) return
    const x = store.get() * pixels.current
    const shown = scroller.clientWidth - LABEL_WIDTH
    playhead.style.transform = `translateX(${x}px)`
    playhead.style.visibility = x < scroller.scrollLeft - 1 || x > scroller.scrollLeft + shown ? 'hidden' : 'visible'
    if (!handlers.current.playing) return
    const next = followScroll({ x, scrollLeft: scroller.scrollLeft, viewWidth: shown })
    if (next !== null) scroller.scrollLeft = next
  }, [store])

  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const measure = () => {
      setView((prev) => {
        const next = { width: scroller.clientWidth, left: scroller.scrollLeft }
        return prev.width === next.width && Math.abs(prev.left - next.left) < 1 ? prev : next
      })
      placePlayhead()
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    scroller.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer.disconnect()
      scroller.removeEventListener('scroll', measure)
    }
  }, [placePlayhead])

  useLayoutEffect(() => {
    if (scrollerRef.current && pendingScroll.current !== null) scrollerRef.current.scrollLeft = pendingScroll.current
    pendingScroll.current = null
    placePlayhead()
  })
  useEffect(() => store.subscribe(placePlayhead), [store, placePlayhead])

  const applyView = useCallback(
    (next: { pixelsPerFrame: number; scrollLeft: number }) => {
      pendingScroll.current = next.scrollLeft
      setZoom(next.pixelsPerFrame <= fit * 1.0001 ? null : next.pixelsPerFrame)
    },
    [fit],
  )
  const applyZoom = useCallback(
    (next: number, anchorX: number) => {
      const scrollLeft = scrollerRef.current?.scrollLeft ?? 0
      applyView(zoomAround({ pixelsPerFrame: pixels.current, nextPixelsPerFrame: next, fit, scrollLeft, anchorX }))
    },
    [applyView, fit],
  )
  const zoomTo = useCallback(
    (from: number, to: number) => applyView(fitRange(from, to, viewWidth, fit)),
    [applyView, viewWidth, fit],
  )

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    let dragging: number | null = null
    const frameAt = (clientX: number) => {
      const x = clientX - scroller.getBoundingClientRect().left - LABEL_WIDTH + scroller.scrollLeft
      return Math.min(total - 1, Math.max(0, Math.round(x / pixels.current)))
    }
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const anchor = event.clientX - scroller.getBoundingClientRect().left - LABEL_WIDTH
        applyZoom(pixels.current * wheelZoomFactor(event.deltaY), Math.max(0, anchor))
      } else if (event.shiftKey) {
        event.preventDefault()
        scroller.scrollLeft += event.deltaY || event.deltaX
      }
    }
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element
      if (event.button !== 0 || !target.closest('[data-seek]') || target.closest('button,[data-no-seek]')) return
      event.preventDefault()
      dragging = event.pointerId
      scroller.setPointerCapture(event.pointerId)
      hideTip()
      handlers.current.onScrubStart()
      handlers.current.onSeek(frameAt(event.clientX))
    }
    const onMove = (event: PointerEvent) => {
      if (dragging === event.pointerId) {
        handlers.current.onSeek(frameAt(event.clientX))
        return
      }
      const tip = (event.target as Element).closest<HTMLElement>('[data-tip]')
      if (tip) showTip(event.clientX, event.clientY, tip.dataset.tip ?? '', tip.dataset.tipDetail ?? '')
      else hideTip()
    }
    const onEnd = (event: PointerEvent) => {
      if (dragging !== event.pointerId) return
      dragging = null
      handlers.current.onScrubEnd()
    }
    scroller.addEventListener('wheel', onWheel, { passive: false })
    scroller.addEventListener('pointerdown', onDown)
    scroller.addEventListener('pointermove', onMove)
    scroller.addEventListener('pointerup', onEnd)
    scroller.addEventListener('pointercancel', onEnd)
    scroller.addEventListener('pointerleave', hideTip)
    return () => {
      scroller.removeEventListener('wheel', onWheel)
      scroller.removeEventListener('pointerdown', onDown)
      scroller.removeEventListener('pointermove', onMove)
      scroller.removeEventListener('pointerup', onEnd)
      scroller.removeEventListener('pointercancel', onEnd)
      scroller.removeEventListener('pointerleave', hideTip)
    }
  }, [total, applyZoom])

  const parentLine = useCallback(
    (code: string | null) => {
      if (!code) return null
      const owner = panels.find((panel) => panel.code === code)
      return owner ? copy.panel(panelTitle(owner)) : copy.composition(code)
    },
    [panels, copy.panel, copy.composition],
  )

  const toggle = rulerRows.length && !loopRange ? playToggle(rulerRows, play, store.get) : null
  const loopKey = loopRange?.key ?? null

  const revealed = useRef<{ key: string; squeezed: boolean } | null>(null)
  useEffect(() => {
    const scroller = scrollerRef.current
    const last = revealed.current
    if (!scroller || !selectedKey || (last?.key === selectedKey && last.squeezed === revealSelected)) return
    const element = clipElement(scroller, selectedKey)
    const row = element?.closest<HTMLElement>('[data-row]')
    if (!element || !row) return
    revealed.current = { key: selectedKey, squeezed: revealSelected }
    const header = headerRef.current?.offsetHeight ?? 0
    const top = row.offsetTop - header
    const bottom = row.offsetTop + row.offsetHeight
    if (top < scroller.scrollTop) scroller.scrollTop = top
    else if (bottom > scroller.scrollTop + scroller.clientHeight)
      scroller.scrollTop = Math.min(top, bottom - scroller.clientHeight)
    const view = scroller.clientWidth - LABEL_WIDTH
    const left = element.offsetLeft
    const right = left + element.offsetWidth
    if (right < scroller.scrollLeft || left > scroller.scrollLeft + view)
      scroller.scrollLeft = Math.max(0, left - view * 0.25)
  }, [selectedKey, revealSelected])

  const visible = useMemo(
    () => ({ from: Math.max(0, view.left / pixelsPerFrame), to: (view.left + viewWidth) / pixelsPerFrame }),
    [view.left, viewWidth, pixelsPerFrame],
  )

  return (
    <div className="flex h-full min-h-0 flex-col bg-background" data-testid="timeline">
      <div className="flex h-10 shrink-0 items-center gap-3 overflow-hidden border-b px-4 text-xs whitespace-nowrap">
        <span className="shrink-0 font-heading font-semibold text-sm">{copy.timeline}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground tabular-nums">
          {rulerRows.length ? rulerCount(rulerRows) : copy.noSegments}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {loopRange ? (
            <Hint label={copy.loopOf(loopRange.label)}>
              <Toggle
                variant="outline"
                size="sm"
                className="mr-1 max-w-48"
                pressed
                onPressedChange={() => onLoopRange(null)}
                data-testid="loop-range"
              >
                <Repeat />
                <span className="truncate">
                  {copy.loop} {loopRange.label}
                </span>
              </Toggle>
            </Hint>
          ) : null}
          {toggle ? (
            <Hint label={toggle.title}>
              <Toggle
                variant="outline"
                size="sm"
                className="mr-1 max-w-48"
                pressed={toggle.pressed}
                onPressedChange={() => onPlaySegment(toggle.next(), true)}
                data-testid="loop-panel"
              >
                <Repeat />
                <span className="truncate">{toggle.label}</span>
              </Toggle>
            </Hint>
          ) : null}
          <Hint label={copy.zoomOutHint}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={copy.zoomOut}
              onClick={() => applyZoom(pixelsPerFrame / 1.6, viewWidth / 2)}
            >
              <Minus />
            </Button>
          </Hint>
          <Hint label={copy.zoomInHint}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={copy.zoomIn}
              onClick={() => applyZoom(pixelsPerFrame * 1.6, Math.max(0, store.get() * pixelsPerFrame - view.left))}
            >
              <Plus />
            </Button>
          </Hint>
          <Hint label={copy.fitHint}>
            <Toggle
              variant="outline"
              size="sm"
              className="ml-1"
              pressed={zoom === null}
              onPressedChange={() => setZoom(null)}
            >
              {copy.fit}
            </Toggle>
          </Hint>
        </div>
      </div>
      <div
        ref={scrollerRef}
        className="relative min-h-0 flex-1 overflow-auto select-none"
        data-testid="timeline-scroll"
      >
        <div className="relative" style={{ width: LABEL_WIDTH + width, minHeight: '100%' }}>
          <div ref={headerRef} className="sticky top-0 z-20 bg-background">
            <div className="flex border-b" style={{ height: TIME_RULER_HEIGHT }}>
              <RowLabel label="" />
              <TimeRuler pixelsPerFrame={pixelsPerFrame} fps={fps} total={total} visible={visible} width={width} />
            </div>
            {rulerRows.length ? (
              <PanelRuler
                rows={rulerRows}
                store={store}
                play={play}
                pixelsPerFrame={pixelsPerFrame}
                labelWidth={LABEL_WIDTH}
                contentWidth={width}
                viewWidth={viewWidth}
                fps={fps}
                visible={visible}
                onSeek={onSeek}
                onZoom={zoomTo}
                onPlay={onPlaySegment}
                onNote={onNoteSegment}
              />
            ) : null}
          </div>
          {rows.map((row) => (
            <ItemRow
              key={row.key}
              row={row}
              store={store}
              fps={fps}
              pixelsPerFrame={pixelsPerFrame}
              width={width}
              parentLine={parentLine}
              selectedKey={selectedKey}
              loopKey={loopKey}
              onSeek={onSeek}
              onSelect={onSelect}
            />
          ))}
          <div
            ref={playheadRef}
            className="pointer-events-none absolute top-0 bottom-0 z-30 w-px bg-primary"
            style={{ left: LABEL_WIDTH }}
            data-testid="timeline-playhead"
          >
            <div className="absolute top-0 -left-[4px] h-2 w-[9px] rounded-b-sm bg-primary" />
          </div>
        </div>
      </div>
      <TimelineTooltip />
      <ContextMenu
        open={clipMenu.menu !== null}
        onOpenChange={(open) => {
          if (!open) clipMenu.close()
        }}
      >
        <ContextMenuPopup
          anchor={clipMenu.menu?.anchor}
          side="bottom"
          align="start"
          sideOffset={2}
          collisionPadding={MENU_EDGE}
          finalFocus={clipMenu.focusTarget}
          className="w-60 max-w-[calc(100vw-1rem)]"
          data-testid="clip-menu"
        >
          {clipMenu.menu ? (
            <ClipMenuContent
              key={`${clipMenu.menu.item.key}:${clipMenu.menu.opened}`}
              item={clipMenu.menu.item}
              deps={clipMenuDeps}
              inlineReason={clipMenu.menu.openedBy !== 'mouse'}
            />
          ) : null}
        </ContextMenuPopup>
      </ContextMenu>
    </div>
  )
}
