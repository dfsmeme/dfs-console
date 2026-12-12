import { copyOf, listSeparator } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { ContextMenu, ContextMenuPopup } from '@dfs/ui/components/ui/context-menu'
import { Progress, ProgressIndicator, ProgressTrack } from '@dfs/ui/components/ui/progress'
import { Toggle } from '@dfs/ui/components/ui/toggle'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronsDownUp, Layers, Minus, Plus, Repeat } from 'lucide-react'
import {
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
import { useEditorSettings } from '@/lib/api'
import { appUrl } from '@/lib/app-url'
import { readStored, writeStored } from '@/lib/storage'
import { WRAP_AT_PUNCTUATION } from '@/lib/text'
import type { ProjectInfo } from '../../../shared/api'
import { timelineCopy } from '../copy/timeline/timeline'
import type { FrameStore } from '../editor/frame-store'
import { clockSpan, durationText } from '../editor/timecode'
import { loopsText } from './actions'
import { ClipMenuContent, type ClipMenuDeps } from './clip-menu'
import { MENU_EDGE } from './clip-menu-model'
import { type HeaderToggle, HeaderTools, type HeaderToolsProps, MEASURED_LEVELS, useToolsLevel } from './header-tools'
import type { ItemsSnapshot } from './items-source'
import { firstNewTrack, textWidth } from './labels'
import type { LoopRange } from './loop'
import { type PublicMedia, publicMediaOf } from './media'
import { ThumbnailTiles, type VisibleRange, WaveformView } from './media-views'
import { PanelRuler, panelRulerHeight } from './panel-ruler'
import {
  type PanelSpan,
  panelsOverlapping,
  panelsText,
  type RulerRow,
  type RulerSegment,
  type SegmentPlay,
} from './panels'
import { codeLocationOf, isSelectable, locationText, type Selected } from './references'
import { playToggle, rulerCount } from './ruler-toggle'
import { ScanProgress, ScanStats } from './scan-stats'
import { TimeRuler } from './time-ruler'
import { hideTip, showTip, TimelineTooltip } from './tooltip'
import { activeItemAt, isReference, itemsInRange, type TimelineItem, type Track, type TrackKind } from './tracks'
import { useClipMenu } from './use-clip-menu'
import { rowOffsets, rowWindow, scrollWindow } from './viewport'
import { clampZoom, fitPixelsPerFrame, fitRange, followScroll, wheelZoomFactor, zoomAround } from './zoom'

const TIME_RULER_HEIGHT = 22
const TOOLBAR_HEIGHT = 40
const EMPTY_TEXT_HEIGHT = 40
const SCROLLBAR_ROOM = 16
const ROW_STEP = 60
const ROW_OVERSCAN = 120
const THUMBNAIL_SETTLE_MS = 250
const MIN_LABEL_WIDTH = 56
const MAX_LABEL_WIDTH = 120
const MAX_LISTED_NAMES = 6

const TRACK_HEIGHT: Record<TrackKind, number> = {
  sequence: 22,
  image: 22,
  video: 36,
  audio: 28,
}

const KIND_BAR: Record<TrackKind, string | null> = {
  sequence: 'before:bg-track-sequence/45',
  video: 'before:bg-track-video/45',
  image: 'before:bg-track-image/50',
  audio: 'before:bg-track-audio/45',
}

const MIN_BAR_WIDTH = 16
const SCAN_PERCENT_RESERVE = 52

function clipTone(kind: TrackKind, active: boolean, width: number) {
  const bar = width >= MIN_BAR_WIDTH ? KIND_BAR[kind] : null
  return cn(
    bar &&
      "before:pointer-events-none before:absolute before:inset-y-0 before:left-0 before:z-[1] before:w-[3px] before:content-['']",
    bar,
    active ? 'border-primary/35 bg-[color-mix(in_oklab,var(--primary)_7%,var(--muted))]' : 'border-border bg-muted',
  )
}

interface StoredView {
  zoom: number | null
}

function storageKey(projectId: string, compositionId: string) {
  return `dfs-editor:${projectId}:timeline:${compositionId}`
}

function readView(key: string): StoredView | null {
  try {
    const value = JSON.parse(readStored(key) ?? 'null') as { zoom?: unknown } | null
    if (!value || typeof value !== 'object') return null
    return { zoom: typeof value.zoom === 'number' && value.zoom > 0 ? value.zoom : null }
  } catch {
    return null
  }
}

function trackLabelWidth(tracks: readonly Track[], rulerRows: readonly RulerRow[]) {
  const ruler = rulerRows.reduce((max, row) => Math.max(max, textWidth(row.name) + 6), 0)
  const widest = tracks.reduce((max, track) => Math.max(max, textWidth(track.label)), ruler)
  return Math.min(MAX_LABEL_WIDTH, Math.max(MIN_LABEL_WIDTH, Math.ceil(widest) + 18))
}

function rangeText(from: number, to: number, fps: number) {
  return copyOf(timelineCopy).spanDuration(clockSpan(from, to, fps), durationText((to - from) / fps))
}

function panelLine(panels: readonly PanelSpan[], from: number, to: number) {
  const text = panelsText(panelsOverlapping(panels, from, to))
  return text ? copyOf(timelineCopy).panel(text) : null
}

function itemDetail(item: TimelineItem, panels: readonly PanelSpan[], fps: number, roots: readonly string[]) {
  const lines = [
    `${rangeText(item.from, item.to, fps)}${item.loops ? copyOf(timelineCopy).loops(loopsText(item.loops)) : ''}`,
  ]
  const panel = panelLine(panels, item.from, item.to)
  if (panel) lines.push(panel)
  const location = codeLocationOf(item.at, roots)
  if (location) lines.push(copyOf(timelineCopy).code(locationText(location)))
  if (item.sound) lines.push(copyOf(timelineCopy).originalAudio)
  else if (item.kind === 'video' && item.muted) lines.push(copyOf(timelineCopy).muted)
  if (item.names.length > 1) {
    const listed = item.names.slice(0, MAX_LISTED_NAMES).join(listSeparator())
    lines.push(item.names.length > MAX_LISTED_NAMES ? copyOf(timelineCopy).listed(listed, item.names.length) : listed)
  }
  return lines.join('\n')
}

export interface TimelineProps {
  project: ProjectInfo
  compositionId: string
  store: FrameStore
  durationInFrames: number
  fps: number
  playing: boolean
  panels: PanelSpan[]
  rulerRows: RulerRow[]
  tracks: Track[]
  scan: ItemsSnapshot
  showAll: boolean
  play: SegmentPlay | null
  loopRange: LoopRange | null
  selectedKey: string | null
  pickedKeys?: ReadonlySet<string> | null
  onSeek: (frame: number) => void
  onScrubStart: () => void
  onScrubEnd: () => void
  onPlaySegment: (segment: RulerSegment | null, loop: boolean, gesture?: SyntheticEvent) => void
  onNoteSegment?: (segment: RulerSegment) => void
  onLoopRange: (range: LoopRange | null) => void
  onShowAll: (showAll: boolean) => void
  onSelect: (selected: Selected) => void
  onMenuSelect?: (selected: Selected) => void
  revealSelected?: boolean
  onContentHeight?: (height: number) => void
  clipMenu?: ClipMenuDeps | null
}

interface Viewport {
  width: number
  height: number
  left: number
  right: number
  top: number
}

export function Timeline(props: TimelineProps) {
  const copy = useCopy(timelineCopy)

  const { project, compositionId, store, durationInFrames, fps, playing, panels, tracks, scan, play, loopRange } = props
  const rulerRows = props.rulerRows
  const total = Math.max(1, durationInFrames)
  const viewKey = storageKey(project.id, compositionId)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const clipMenuDeps = props.clipMenu ?? null
  const clipMenu = useClipMenu(scrollerRef, tracks, clipMenuDeps !== null, props.onMenuSelect ?? props.onSelect)
  const [stored] = useState(() => readView(viewKey))
  const [zoom, setZoom] = useState<number | null>(stored?.zoom ?? null)
  const pendingScroll = useRef<number | null>(null)
  const playingRef = useRef(playing)
  playingRef.current = playing

  const itemCount = useMemo(() => tracks.reduce((sum, track) => sum + track.items.length, 0), [tracks])
  const offsets = useMemo(() => rowOffsets(tracks.map((track) => TRACK_HEIGHT[track.kind])), [tracks])
  const pickedKeys = props.pickedKeys ?? null
  const labelWidth = trackLabelWidth(tracks, props.rulerRows)
  const labelWidthRef = useRef(labelWidth)
  labelWidthRef.current = labelWidth
  const hasPanels = rulerRows.length > 0
  const rulerHeight = panelRulerHeight(rulerRows)
  const headerHeight = TIME_RULER_HEIGHT + rulerHeight

  const [viewport, setViewport] = useState<Viewport>({ width: 0, height: 0, left: 0, right: 0, top: 0 })
  const viewWidth = Math.max(1, viewport.width - labelWidth)
  const fit = fitPixelsPerFrame(viewWidth, total)
  const pixelsPerFrame = zoom === null ? fit : clampZoom(zoom, fit)
  const contentWidth = Math.ceil(total * pixelsPerFrame)
  const pixelsRef = useRef(pixelsPerFrame)
  pixelsRef.current = pixelsPerFrame
  const [settledPixels, setSettledPixels] = useState(pixelsPerFrame)

  useEffect(() => {
    const timer = setTimeout(() => setSettledPixels(pixelsPerFrame), THUMBNAIL_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [pixelsPerFrame])

  useEffect(() => {
    writeStored(viewKey, JSON.stringify({ zoom } satisfies StoredView))
  }, [viewKey, zoom])

  const settings = useEditorSettings()
  const showThumbnails = settings?.timelineThumbnails ?? true
  const showWaveforms = settings?.timelineWaveforms ?? true
  const staticBases = useMemo(() => [appUrl(project.staticPath), appUrl(project.originalStaticPath)], [project])
  const mediaOf = useCallback(
    (src: string | null) => publicMediaOf(src, staticBases, window.location.origin),
    [staticBases],
  )
  const roots = useMemo(() => [project.repoDir, project.remotionDir], [project.repoDir, project.remotionDir])

  const measure = useCallback(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const width = scroller.clientWidth
    const height = scroller.clientHeight
    const { left, right } = scrollWindow(scroller.scrollLeft, Math.max(1, width - labelWidth))
    const top = Math.floor(scroller.scrollTop / ROW_STEP) * ROW_STEP
    setViewport((prev) =>
      prev.width === width && prev.height === height && prev.left === left && prev.right === right && prev.top === top
        ? prev
        : { width, height, left, right, top },
    )
  }, [labelWidth])

  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    measure()
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        measure()
      })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      scroller.removeEventListener('scroll', onScroll)
    }
  }, [measure])

  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || pendingScroll.current === null) return
    scroller.scrollLeft = pendingScroll.current
    pendingScroll.current = null
    measure()
  })

  const restoredScroll = useRef(false)
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (restoredScroll.current || !scroller || viewport.width === 0) return
    restoredScroll.current = true
    if (zoom === null) return
    scroller.scrollLeft = Math.max(0, store.get() * pixelsPerFrame - viewWidth * 0.25)
    measure()
  }, [viewport.width, zoom, pixelsPerFrame, store, viewWidth, measure])

  const updatePlayhead = useRef(() => {})
  updatePlayhead.current = () => {
    const scroller = scrollerRef.current
    const playhead = playheadRef.current
    if (!scroller || !playhead) return
    const x = store.get() * pixelsRef.current
    playhead.style.transform = `translateX(${x}px)`
    const view = scroller.clientWidth - labelWidthRef.current
    playhead.style.visibility = x < scroller.scrollLeft - 1 || x > scroller.scrollLeft + view ? 'hidden' : 'visible'
    if (!playingRef.current) return
    const next = followScroll({ x, scrollLeft: scroller.scrollLeft, viewWidth: view })
    if (next !== null) scroller.scrollLeft = next
  }

  useLayoutEffect(() => {
    updatePlayhead.current()
  })

  useEffect(() => store.subscribe(() => updatePlayhead.current()), [store])

  const applyView = useCallback(
    (next: { pixelsPerFrame: number; scrollLeft: number }) => {
      const nextZoom = next.pixelsPerFrame <= fit * 1.0001 ? null : next.pixelsPerFrame
      const scroller = scrollerRef.current
      if (scroller && Math.abs(next.pixelsPerFrame - pixelsRef.current) < 1e-9) {
        scroller.scrollLeft = next.scrollLeft
        setZoom(nextZoom)
        return
      }
      pendingScroll.current = next.scrollLeft
      setZoom(nextZoom)
    },
    [fit],
  )

  const applyZoom = useCallback(
    (next: number, anchorX: number) => {
      const scroller = scrollerRef.current
      if (!scroller) return
      applyView(
        zoomAround({
          pixelsPerFrame: pixelsRef.current,
          nextPixelsPerFrame: next,
          fit,
          scrollLeft: scroller.scrollLeft,
          anchorX,
        }),
      )
    },
    [fit, applyView],
  )

  const zoomToRange = useCallback(
    (from: number, to: number) => applyView(fitRange(from, to, viewWidth, fit)),
    [viewWidth, fit, applyView],
  )

  const handlers = useRef(props)
  handlers.current = props

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    let dragging: number | null = null
    const frameAt = (clientX: number) => {
      const rect = scroller.getBoundingClientRect()
      const x = clientX - rect.left - labelWidthRef.current + scroller.scrollLeft
      return Math.min(total - 1, Math.max(0, Math.round(x / pixelsRef.current)))
    }
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const rect = scroller.getBoundingClientRect()
        const anchorX = Math.max(0, event.clientX - rect.left - labelWidthRef.current)
        applyZoom(pixelsRef.current * wheelZoomFactor(event.deltaY), anchorX)
        return
      }
      if (event.shiftKey) {
        event.preventDefault()
        scroller.scrollLeft += event.deltaY || event.deltaX
      }
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      const target = event.target as Element
      if (!target.closest('[data-seek]') || target.closest('button,[data-no-seek]')) return
      event.preventDefault()
      dragging = event.pointerId
      scroller.setPointerCapture(event.pointerId)
      hideTip()
      handlers.current.onScrubStart()
      handlers.current.onSeek(frameAt(event.clientX))
    }
    const onPointerMove = (event: PointerEvent) => {
      if (dragging === event.pointerId) {
        handlers.current.onSeek(frameAt(event.clientX))
        return
      }
      const tip = (event.target as Element).closest<HTMLElement>('[data-tip]')
      if (tip) showTip(event.clientX, event.clientY, tip.dataset.tip ?? '', tip.dataset.tipDetail ?? '')
      else hideTip()
    }
    const onPointerEnd = (event: PointerEvent) => {
      if (dragging !== event.pointerId) return
      dragging = null
      if (scroller.hasPointerCapture(event.pointerId)) scroller.releasePointerCapture(event.pointerId)
      handlers.current.onScrubEnd()
    }
    scroller.addEventListener('wheel', onWheel, { passive: false })
    scroller.addEventListener('pointerdown', onPointerDown)
    scroller.addEventListener('pointermove', onPointerMove)
    scroller.addEventListener('pointerup', onPointerEnd)
    scroller.addEventListener('pointercancel', onPointerEnd)
    scroller.addEventListener('pointerleave', hideTip)
    return () => {
      scroller.removeEventListener('wheel', onWheel)
      scroller.removeEventListener('pointerdown', onPointerDown)
      scroller.removeEventListener('pointermove', onPointerMove)
      scroller.removeEventListener('pointerup', onPointerEnd)
      scroller.removeEventListener('pointercancel', onPointerEnd)
      scroller.removeEventListener('pointerleave', hideTip)
    }
  }, [total, applyZoom])

  const visible = useMemo<VisibleRange>(
    () => ({ from: Math.max(0, viewport.left / pixelsPerFrame), to: viewport.right / pixelsPerFrame }),
    [viewport.left, viewport.right, pixelsPerFrame],
  )

  const tracksHeight = offsets[offsets.length - 1] ?? 0
  const rows = rowWindow(
    offsets,
    viewport.top - ROW_OVERSCAN,
    viewport.top + ROW_STEP + Math.max(0, viewport.height - headerHeight) + ROW_OVERSCAN,
  )
  const scanning = scan.scanning
  const contentHeight =
    TOOLBAR_HEIGHT +
    TIME_RULER_HEIGHT +
    rulerHeight +
    (tracks.length > 0 ? tracksHeight : EMPTY_TEXT_HEIGHT) +
    SCROLLBAR_ROOM
  const { onContentHeight } = props
  const headerRef = useRef<HTMLDivElement>(null)
  const keepRef = useRef<HTMLDivElement>(null)
  const zoomRef = useRef<HTMLDivElement>(null)
  const measuresRef = useRef<HTMLDivElement>(null)
  const scannedOnce = scan.stats !== null
  useEffect(() => {
    if (!scanning && scannedOnce) onContentHeight?.(contentHeight)
  }, [scanning, scannedOnce, contentHeight, onContentHeight])
  const emptyText = scanning ? copy.scanning : props.showAll ? copy.noSequence : copy.noMedia
  const { selectedKey, onSelect } = props
  const loopKey = loopRange?.key ?? null
  const rowProps = {
    store,
    labelWidth,
    contentWidth,
    pixelsPerFrame,
    settledPixels,
    visible,
    fps,
    panels,
    mediaOf,
    showThumbnails,
    showWaveforms,
    pickedKeys,
    selectedKey,
    loopKey,
    roots,
    onSelect,
  }

  const revealed = useRef<{ key: string; squeezed: boolean } | null>(null)
  const squeezed = props.revealSelected ?? false
  useEffect(() => {
    const scroller = scrollerRef.current
    const last = revealed.current
    if (!scroller || !selectedKey || (last?.key === selectedKey && last.squeezed === squeezed)) return
    const holds = (track: Track) => (track.items as readonly { key: string }[]).some((item) => item.key === selectedKey)
    const track = tracks.find(holds)
    if (!track) return
    revealed.current = { key: selectedKey, squeezed }
    const items: readonly { key: string; from: number; to: number }[] = track.items
    const item = items.find((entry) => entry.key === selectedKey)
    const index = tracks.findIndex(holds)
    if (index >= 0) {
      const top = offsets[index] ?? 0
      const bottom = offsets[index + 1] ?? top
      const viewHeight = scroller.clientHeight - headerHeight
      if (top < scroller.scrollTop) scroller.scrollTop = top
      else if (bottom > scroller.scrollTop + viewHeight) scroller.scrollTop = Math.min(top, bottom - viewHeight)
    }
    if (!item) return
    const view = scroller.clientWidth - labelWidthRef.current
    const left = item.from * pixelsRef.current
    const right = item.to * pixelsRef.current
    if (right < scroller.scrollLeft || left > scroller.scrollLeft + view) {
      scroller.scrollLeft = Math.max(0, left - view * 0.25)
    }
  }, [selectedKey, squeezed, tracks, offsets, headerHeight])

  const toggles: HeaderToggle[] = []
  if (!loopRange && hasPanels) {
    const toggle = playToggle(rulerRows, play, store.get)
    toggles.push({
      id: 'loop-panel',
      icon: <Repeat />,
      label: toggle.label,
      pressed: toggle.pressed,
      title: toggle.title,
      onClick: () => props.onPlaySegment(toggle.next(), true),
    })
  }
  toggles.push({
    id: 'show-all-tracks',
    icon: <Layers />,
    label: copy.expandAll,
    pressed: props.showAll,
    button: props.showAll ? { icon: <ChevronsDownUp />, label: copy.collapseOthers } : undefined,
    title: props.showAll ? copy.collapseOthers : copy.expandAll,
    onClick: () => toggleShowAll(),
  })

  const revealFrom = useRef<ReadonlySet<string> | null>(null)
  const toggleShowAll = () => {
    revealFrom.current = props.showAll ? null : new Set(tracks.map((track) => track.id))
    if (props.showAll) scrollerRef.current?.scrollTo({ top: 0 })
    props.onShowAll(!props.showAll)
  }
  useLayoutEffect(() => {
    const previous = revealFrom.current
    const scroller = scrollerRef.current
    if (!previous || !scroller || !props.showAll) return
    revealFrom.current = null
    const index = firstNewTrack(previous, tracks)
    if (index === null) return
    const top = offsets[index] ?? 0
    const bottom = offsets[index + 1] ?? top
    if (top >= scroller.scrollTop && bottom <= scroller.scrollTop + scroller.clientHeight - headerHeight) return
    scroller.scrollTo({ top, behavior: 'smooth' })
  }, [tracks, offsets, props.showAll, headerHeight])

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || !pickedKeys) return
    const index = tracks.findIndex((track) => track.items.some((item) => pickedKeys.has(item.key)))
    if (index < 0) return
    const top = offsets[index] ?? 0
    const bottom = offsets[index + 1] ?? top
    const viewTop = scroller.scrollTop
    const viewBottom = viewTop + scroller.clientHeight - headerHeight
    if (top < viewTop) scroller.scrollTop = top
    else if (bottom > viewBottom) scroller.scrollTop = Math.min(top, bottom - (scroller.clientHeight - headerHeight))
  }, [pickedKeys, tracks, offsets, headerHeight])

  const headerTools: HeaderToolsProps = {
    loopLabel: loopRange?.label ?? null,
    onStopLoop: () => props.onLoopRange(null),
    toggles,
  }
  const toolsLevel = useToolsLevel(
    { header: headerRef, keep: keepRef, zoom: zoomRef, measures: measuresRef },
    scanning ? SCAN_PERCENT_RESERVE : 0,
  )

  return (
    <div className="@container flex h-full min-h-0 flex-col bg-background" data-testid="timeline">
      <div
        ref={headerRef}
        className="relative flex h-10 shrink-0 items-center gap-2 overflow-hidden border-b px-4 text-xs whitespace-nowrap @md:gap-3"
        data-tools-level={toolsLevel}
        data-testid="timeline-header"
      >
        <div className="relative flex min-w-0 flex-1 items-center gap-2 overflow-hidden @md:gap-3">
          <div ref={keepRef} className="flex shrink-0 items-center gap-2 @max-[15rem]:hidden @md:gap-3">
            <span className="hidden shrink-0 font-heading font-semibold text-sm @[26rem]:inline">{copy.timeline}</span>
            {hasPanels ? <span className="text-muted-foreground tabular-nums">{rulerCount(rulerRows)}</span> : null}
          </div>
          {scanning ? (
            <ScanProgress progress={scan.progress} />
          ) : scan.stats ? (
            <ScanStats tracks={tracks.length} items={itemCount} />
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <HeaderTools level={toolsLevel} live {...headerTools} />
        </div>
        <div ref={zoomRef} className="flex shrink-0 items-center gap-1">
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
              onClick={() =>
                applyZoom(
                  pixelsPerFrame * 1.6,
                  Math.max(0, store.get() * pixelsPerFrame - (scrollerRef.current?.scrollLeft ?? 0)),
                )
              }
              data-testid="zoom-in"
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
              data-testid="zoom-fit"
            >
              {copy.fit}
            </Toggle>
          </Hint>
        </div>
        {scanning ? (
          <Progress
            value={Math.round(scan.progress * 100)}
            className="pointer-events-none absolute inset-x-0 bottom-0 gap-0"
            aria-label={copy.scanProgress}
          >
            <ProgressTrack className="h-0.5 rounded-none bg-transparent">
              <ProgressIndicator className="bg-primary/60 duration-300" data-testid="scan-progress" />
            </ProgressTrack>
          </Progress>
        ) : null}
        <div
          ref={measuresRef}
          aria-hidden
          inert
          className="pointer-events-none invisible absolute top-0 left-0 flex h-full w-max flex-col"
        >
          {MEASURED_LEVELS.map((level) => (
            <div key={level} data-measure={level} className="flex h-10 w-max shrink-0 items-center gap-1">
              <HeaderTools level={level} live={false} {...headerTools} />
            </div>
          ))}
        </div>
      </div>
      <div
        ref={scrollerRef}
        className="relative min-h-0 flex-1 overflow-auto select-none"
        data-testid="timeline-scroll"
      >
        <div className="relative" style={{ width: labelWidth + contentWidth, minHeight: '100%' }}>
          <div className="sticky top-0 z-20 bg-background">
            <div className="flex border-b" style={{ height: TIME_RULER_HEIGHT }}>
              <div
                className="sticky left-0 z-10 shrink-0 border-r bg-background"
                style={{ width: labelWidth }}
                data-no-seek
              />
              <TimeRuler
                pixelsPerFrame={pixelsPerFrame}
                fps={fps}
                total={total}
                visible={visible}
                width={contentWidth}
              />
            </div>
            {hasPanels ? (
              <PanelRuler
                rows={rulerRows}
                store={store}
                play={play}
                pixelsPerFrame={pixelsPerFrame}
                labelWidth={labelWidth}
                contentWidth={contentWidth}
                viewWidth={viewWidth}
                fps={fps}
                visible={visible}
                onSeek={props.onSeek}
                onZoom={zoomToRange}
                onPlay={props.onPlaySegment}
                onNote={props.onNoteSegment}
              />
            ) : null}
          </div>
          {tracks.length > 0 ? (
            <div style={{ height: tracksHeight }} data-testid="timeline-tracks">
              <div style={{ height: offsets[rows.first] ?? 0 }} />
              {tracks.slice(rows.first, rows.end).map((track) => (
                <TrackRow key={track.id} track={track} {...rowProps} />
              ))}
            </div>
          ) : (
            <div
              className={cn('sticky left-0 px-3 py-3 text-xs text-muted-foreground', WRAP_AT_PUNCTUATION)}
              style={{ width: Math.min(viewport.width, labelWidth + contentWidth) }}
              data-testid="timeline-empty"
            >
              {emptyText}
            </div>
          )}
          <div
            ref={playheadRef}
            className="pointer-events-none absolute top-0 bottom-0 z-30 w-px bg-primary"
            style={{ left: labelWidth }}
            data-testid="timeline-playhead"
          >
            <div className="absolute -left-[4px] top-0 h-2 w-[9px] rounded-b-sm bg-primary" />
          </div>
        </div>
      </div>
      <TimelineTooltip />
      {clipMenuDeps ? (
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
      ) : null}
    </div>
  )
}

interface RowProps {
  store: FrameStore
  labelWidth: number
  contentWidth: number
  pixelsPerFrame: number
  settledPixels: number
  visible: VisibleRange
  fps: number
  panels: readonly PanelSpan[]
  mediaOf: (src: string | null) => PublicMedia | null
  showThumbnails: boolean
  showWaveforms: boolean
  pickedKeys: ReadonlySet<string> | null
  selectedKey: string | null
  loopKey: string | null
  roots: readonly string[]
  onSelect: (selected: Selected) => void
}

function useActiveKey(store: FrameStore, items: readonly { key: string; from: number; to: number }[]) {
  return useSyncExternalStore(
    store.subscribe,
    useCallback(() => activeItemAt(items, store.get())?.key ?? null, [items, store]),
  )
}

function RowLabel({ label, count, active, width }: { label: string; count: number; active: boolean; width: number }) {
  const copy = useCopy(timelineCopy)

  return (
    <div
      className={cn(
        'sticky left-0 z-10 flex shrink-0 items-center border-r bg-background px-3 text-[11px] whitespace-nowrap text-muted-foreground',
        active &&
          'text-foreground before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-r-full before:bg-muted-foreground/45',
      )}
      style={{ width }}
      data-tip={label}
      data-tip-detail={copy.clips(count)}
      data-no-seek
    >
      {label}
    </div>
  )
}

function selectOnKey(event: React.KeyboardEvent, select: () => void) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  select()
}

const TrackRow = memo(function TrackRow({
  track,
  store,
  labelWidth,
  contentWidth,
  pixelsPerFrame,
  settledPixels,
  visible,
  fps,
  panels,
  mediaOf,
  showThumbnails,
  showWaveforms,
  pickedKeys,
  selectedKey,
  loopKey,
  roots,
  onSelect,
}: RowProps & { track: Track }) {
  const activeKey = useActiveKey(store, track.items)
  const height = TRACK_HEIGHT[track.kind]
  const shown = itemsInRange(track.items, visible.from, visible.to)
  return (
    <div
      className="flex border-b border-border/60"
      style={{ height }}
      data-track={track.id}
      data-kind={track.kind}
      data-active={activeKey ? true : undefined}
    >
      <RowLabel label={track.label} count={track.items.length} active={activeKey !== null} width={labelWidth} />
      <div className="relative shrink-0" style={{ width: contentWidth }} data-seek>
        {shown.map((item) => (
          <Clip
            key={item.key}
            item={item}
            height={height}
            stickyLeft={labelWidth}
            active={item.key === activeKey}
            picked={pickedKeys?.has(item.key) ?? false}
            selected={item.key === selectedKey}
            looped={item.key === loopKey}
            pixelsPerFrame={pixelsPerFrame}
            settledPixels={settledPixels}
            visible={visible}
            fps={fps}
            panels={panels}
            roots={roots}
            mediaOf={mediaOf}
            showThumbnails={showThumbnails}
            showWaveforms={showWaveforms}
            onSelect={onSelect}
          />
        ))}
      </div>
    </div>
  )
})

const Clip = memo(function Clip({
  item,
  height,
  stickyLeft,
  active,
  picked,
  selected,
  looped,
  pixelsPerFrame,
  settledPixels,
  visible,
  fps,
  panels,
  roots,
  mediaOf,
  showThumbnails,
  showWaveforms,
  onSelect,
}: {
  item: TimelineItem
  height: number
  stickyLeft: number
  active: boolean
  picked: boolean
  selected: boolean
  looped: boolean
  pixelsPerFrame: number
  settledPixels: number
  visible: VisibleRange
  fps: number
  panels: readonly PanelSpan[]
  roots: readonly string[]
  mediaOf: (src: string | null) => PublicMedia | null
  showThumbnails: boolean
  showWaveforms: boolean
  onSelect: (selected: Selected) => void
}) {
  const copy = useCopy(timelineCopy)

  const inner = height - 2
  const selectable = isSelectable(item)
  const reference = isReference(item)
  const media = useMemo(() => (reference ? mediaOf(item.src) : null), [reference, item.src, mediaOf])
  const thumbnails = media && item.kind === 'video' && showThumbnails
  const waveform = media && item.kind === 'audio' && showWaveforms
  const detail = useMemo(() => itemDetail(item, panels, fps, roots), [item, panels, fps, roots])
  const left = item.from * pixelsPerFrame
  const width = Math.max(1, (item.to - item.from) * pixelsPerFrame - 1)
  const select = () => {
    hideTip()
    onSelect({ kind: 'reference', item })
  }
  const interactive = selectable
    ? {
        role: 'button',
        tabIndex: 0,
        'aria-label': copyOf(timelineCopy).itemLabel(item.kind, item.label),
        'data-no-seek': true,
        onClick: select,
        onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => selectOnKey(event, select),
      }
    : {}
  return (
    <div
      className={cn(
        'absolute top-px overflow-clip rounded-sm border text-[11px] leading-[16px] text-foreground',
        clipTone(item.kind, active, width),
        selectable &&
          'cursor-pointer outline-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring',
        (picked || selected) && 'z-[1] ring-2 ring-primary ring-offset-1 ring-offset-background',
      )}
      style={{ left, width, height: inner }}
      data-tip={item.sound ? copy.videoSound(item.label) : item.label}
      data-tip-detail={detail}
      data-item={item.key}
      data-active={active || undefined}
      data-picked={picked || undefined}
      data-selected={selected || undefined}
      {...interactive}
    >
      {thumbnails || waveform ? (
        <div className="pointer-events-none absolute inset-y-0 left-0">
          {thumbnails ? (
            <ThumbnailTiles
              item={item}
              media={media}
              pixelsPerFrame={pixelsPerFrame}
              settledPixelsPerFrame={settledPixels}
              visible={visible}
              height={inner - 2}
            />
          ) : null}
          {waveform ? (
            <WaveformView
              item={item}
              media={media}
              pixelsPerFrame={pixelsPerFrame}
              visible={visible}
              height={inner - 2}
            />
          ) : null}
        </div>
      ) : null}
      {width > 28 ? (
        <span
          className={cn(
            'sticky inline-flex max-w-full items-center gap-1 px-1 whitespace-nowrap',
            thumbnails ? 'rounded-br-sm bg-background/80' : '',
          )}
          style={{ left: stickyLeft }}
        >
          {looped ? <Repeat className="size-3 shrink-0 text-primary" /> : null}
          <span className="truncate">{item.label}</span>
        </span>
      ) : null}
    </div>
  )
})
