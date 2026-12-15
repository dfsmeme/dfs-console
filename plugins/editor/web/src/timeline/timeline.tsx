import { ContextMenu, ContextMenuPopup } from '@dfs/ui/components/ui/context-menu'
import { Progress, ProgressIndicator, ProgressTrack } from '@dfs/ui/components/ui/progress'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronsDownUp, Layers, Maximize2, Minimize2, Minus, Plus, Repeat, TextSelect } from 'lucide-react'
import { type SyntheticEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useEditorSettings } from '@/lib/api'
import { createValueStore, type ValueStore } from '@/lib/value-store'
import type { MediaProject } from '../../../shared/api'
import { timelineCopy } from '../copy/timeline/timeline'
import type { FrameStore } from '../editor/frame-store'
import { ClipMenuContent, type ClipMenuDeps } from './clip-menu'
import { MENU_EDGE } from './clip-menu-model'
import type { ItemsSnapshot } from './items-source'
import { firstNewTrack } from './labels'
import type { LoopRange } from './loop'
import type { PublicMedia } from './media'
import type { VisibleRange } from './media-views'
import { Overview, type ViewWindow } from './overview'
import { MotionRows, motionBlockHeight, motionRoom, PanelRuler, panelRulerHeight, RulerMenu } from './panel-ruler'
import type { PanelSpan, RulerRow, RulerSegment, SegmentPlay } from './panels'
import { RANGE_EDGE, RangeLayer } from './range-layer'
import type { Selected } from './references'
import { playToggle } from './ruler-toggle'
import { type FrameRange, moveEdge, type RangeEdge, rangeBetween, snapFrame } from './time-range'
import { TimeRuler } from './time-ruler'
import { type TimelineTool, TimelineTools } from './timeline-tools'
import { hideTip, showTip, TimelineTooltip } from './tooltip'
import { TrackRow, trackHeight } from './track-row'
import type { Track } from './tracks'
import { useClipMenu } from './use-clip-menu'
import { noteMemory, readMemory } from './view-memory'
import { rowOffsets, rowWindow, scrollWindow } from './viewport'
import { clampZoom, fitPixelsPerFrame, fitRange, followScroll, wheelZoomFactor, zoomAround } from './zoom'

const TIME_RULER_HEIGHT = 20
const EMPTY_TEXT_HEIGHT = 40
const OVERVIEW_HEIGHT = 33
const SCROLLBAR_ROOM = 12
const ROW_STEP = 60
const ROW_OVERSCAN = 120
const THUMBNAIL_SETTLE_MS = 250
const LABEL_WIDTH = 60
const NARROW_LABEL_WIDTH = 44
const NARROW_VIEW = 480
const DRAG_SLOP = 4
const EDGE_SCROLL = 28
const EDGE_STEP = 14
const VIEW_SAVE_MS = 300
const LOCAL_SECONDS = 12

export interface RevealRequest extends FrameRange {
  nonce: number
}

export interface TimelineProps {
  project: MediaProject
  memoryKey: string
  store: FrameStore
  range: ValueStore<FrameRange | null>
  selecting: boolean
  onSelecting: (selecting: boolean) => void
  durationInFrames: number
  ready?: boolean
  fps: number
  playing: boolean
  panels: PanelSpan[]
  rulerRows: RulerRow[]
  tracks: Track[]
  scan?: ItemsSnapshot | null
  mediaOf: (src: string | null) => PublicMedia | null
  showAll: boolean
  play: SegmentPlay | null
  loopRange: LoopRange | null
  selectedKey: string | null
  segmentKey: string | null
  pickedKeys?: ReadonlySet<string> | null
  reveal: RevealRequest | null
  toolsSlot: HTMLElement | null
  onSeek: (frame: number) => void
  onScrubStart: () => void
  onScrubEnd: (gesture?: SyntheticEvent) => void
  onPlaySegment: (segment: RulerSegment | null, loop: boolean, gesture?: SyntheticEvent) => void
  onPickSegment: (segment: RulerSegment) => void
  onNoteSegment?: (segment: RulerSegment) => void
  onLoopSelection: () => void
  onLoopRange: (range: LoopRange | null) => void
  onShowAll: (showAll: boolean) => void
  onSelect: (selected: Selected) => void
  onMenuSelect?: (selected: Selected) => void
  revealSelected?: boolean
  onContentHeight?: (height: number) => void
  clipMenu: ClipMenuDeps
}

interface Viewport {
  width: number
  height: number
  left: number
  right: number
  top: number
}

type Drag =
  | { kind: 'seek'; pointer: number }
  | { kind: 'edge'; pointer: number; edge: RangeEdge }
  | { kind: 'range'; pointer: number; x: number; start: number; moved: boolean }

function sameWindow(a: ViewWindow, b: ViewWindow) {
  return a.full === b.full && Math.abs(a.from - b.from) < 0.01 && Math.abs(a.to - b.to) < 0.01
}

function swallowClick() {
  const swallow = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
  }
  window.addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
}

export function Timeline(props: TimelineProps) {
  const copy = useCopy(timelineCopy)
  const { project, memoryKey, store, range, selecting, durationInFrames, fps, playing, panels, tracks, play } = props
  const { rulerRows, loopRange, selectedKey, reveal } = props
  const scan = props.scan ?? null
  const loaded = props.ready ?? true
  const total = Math.max(1, durationInFrames)
  const scrollerRef = useRef<HTMLDivElement>(null)
  const playheadRef = useRef<HTMLDivElement>(null)
  const clipMenu = useClipMenu(scrollerRef, tracks, true, props.onMenuSelect ?? props.onSelect)
  const [stored] = useState(() => readMemory(memoryKey))
  const [zoom, setZoom] = useState<number | null>(stored.view?.zoom ?? null)
  const localView = useRef(stored.view ?? stored.local)
  const pendingScroll = useRef<number | null>(null)
  const restoredScroll = useRef(false)
  const [view] = useState(() => createValueStore<ViewWindow>({ from: 0, to: total, full: true }, sameWindow))

  const topRows = useMemo(() => rulerRows.filter((row) => row.layer !== 'motion'), [rulerRows])
  const motionRows = useMemo(() => rulerRows.filter((row) => row.layer === 'motion'), [rulerRows])
  const pickedKeys = props.pickedKeys ?? null

  const [viewport, setViewport] = useState<Viewport>({ width: 0, height: 0, left: 0, right: 0, top: 0 })
  const labelWidth = viewport.width > 0 && viewport.width < NARROW_VIEW ? NARROW_LABEL_WIDTH : LABEL_WIDTH
  const labelWidthRef = useRef(labelWidth)
  labelWidthRef.current = labelWidth
  const headerHeight = TIME_RULER_HEIGHT + panelRulerHeight(topRows)
  const viewWidth = Math.max(1, viewport.width - labelWidth)
  const fit = fitPixelsPerFrame(viewWidth, total)
  const pixelsPerFrame = zoom === null ? fit : clampZoom(zoom, fit)
  const contentWidth = zoom === null ? viewWidth : Math.ceil(total * pixelsPerFrame)
  const pixelsRef = useRef(pixelsPerFrame)
  pixelsRef.current = pixelsPerFrame
  const basis = `${total}:${viewport.width > 0}`
  const [settled, setSettled] = useState({ basis, pixels: pixelsPerFrame })
  const settledPixels = settled.basis === basis ? settled.pixels : pixelsPerFrame

  const narrationCount = tracks.findIndex((track) => track.kind !== 'narration')
  const leading = narrationCount < 0 ? tracks.length : narrationCount
  const motionHeight = motionBlockHeight(motionRows, props.showAll, pixelsPerFrame)
  const offsets = useMemo(
    () =>
      rowOffsets(
        tracks.flatMap((_, index) => {
          const height = trackHeight(tracks, index, props.showAll)
          return index === leading ? [motionHeight, height] : [height]
        }),
      ),
    [tracks, leading, motionHeight, props.showAll],
  )
  const rowOf = useCallback((track: number) => (track >= leading ? track + 1 : track), [leading])

  useEffect(() => {
    const timer = setTimeout(() => setSettled({ basis, pixels: pixelsPerFrame }), THUMBNAIL_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [basis, pixelsPerFrame])

  const settings = useEditorSettings()
  const showThumbnails = settings?.timelineThumbnails ?? true
  const showWaveforms = settings?.timelineWaveforms ?? true
  const roots = useMemo(() => [project.repoDir, project.remotionDir], [project.repoDir, project.remotionDir])

  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveView = useCallback(() => {
    const scroller = scrollerRef.current
    if (!scroller || scroller.clientWidth === 0 || !restoredScroll.current) return
    const current =
      zoomRef.current === null ? null : { zoom: zoomRef.current, left: scroller.scrollLeft / pixelsRef.current }
    if (current) localView.current = current
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(
      () => noteMemory(memoryKey, { view: current, local: localView.current }),
      VIEW_SAVE_MS,
    )
  }, [memoryKey])

  const measure = useCallback(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const width = scroller.clientWidth
    const height = scroller.clientHeight
    const shown = Math.max(1, width - labelWidth)
    const { left, right } = scrollWindow(scroller.scrollLeft, shown)
    const top = Math.floor(scroller.scrollTop / ROW_STEP) * ROW_STEP
    const from = scroller.scrollLeft / pixelsRef.current
    view.set({ from, to: Math.min(total, from + shown / pixelsRef.current), full: zoomRef.current === null })
    setViewport((prev) =>
      prev.width === width && prev.height === height && prev.left === left && prev.right === right && prev.top === top
        ? prev
        : { width, height, left, right, top },
    )
  }, [labelWidth, total, view])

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
        updatePlayhead.current()
        saveView()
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
  }, [measure, saveView])

  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || pendingScroll.current === null) return
    scroller.scrollLeft = pendingScroll.current
    pendingScroll.current = null
    measure()
  })

  useEffect(() => {
    zoomRef.current = zoom
    measure()
    saveView()
  }, [zoom, measure, saveView])

  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (restoredScroll.current || !scroller || viewport.width === 0 || !loaded) return
    restoredScroll.current = true
    if (zoom === null || !stored.view) return
    scroller.scrollLeft = stored.view.left * pixelsPerFrame
    measure()
  }, [viewport.width, zoom, pixelsPerFrame, stored, measure, loaded])

  const playingRef = useRef(playing)
  playingRef.current = playing
  const updatePlayhead = useRef(() => {})
  updatePlayhead.current = () => {
    const scroller = scrollerRef.current
    const playhead = playheadRef.current
    if (!scroller || !playhead) return
    const x = store.get() * pixelsRef.current
    playhead.style.transform = `translateX(${x}px)`
    const shown = scroller.clientWidth - labelWidthRef.current
    playhead.style.visibility = x < scroller.scrollLeft - 1 || x > scroller.scrollLeft + shown ? 'hidden' : 'visible'
    if (!playingRef.current || dragRef.current) return
    const next = followScroll({ x, scrollLeft: scroller.scrollLeft, viewWidth: shown })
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
      if (scroller && Math.abs(next.pixelsPerFrame - pixelsRef.current) < 1e-9) scroller.scrollLeft = next.scrollLeft
      else pendingScroll.current = next.scrollLeft
      setZoom(nextZoom)
    },
    [fit],
  )
  const applyZoom = useCallback(
    (next: number, anchorX: number) => {
      const scrollLeft = scrollerRef.current?.scrollLeft ?? 0
      applyView(zoomAround({ pixelsPerFrame: pixelsRef.current, nextPixelsPerFrame: next, fit, scrollLeft, anchorX }))
    },
    [fit, applyView],
  )
  const zoomToRange = useCallback(
    (from: number, to: number) => applyView(fitRange(from, to, viewWidth, fit)),
    [viewWidth, fit, applyView],
  )
  const toggleFull = () => {
    if (zoom !== null) {
      setZoom(null)
      return
    }
    const local = localView.current
    if (local && local.zoom > fit * 1.0001) {
      applyView({ pixelsPerFrame: clampZoom(local.zoom, fit), scrollLeft: local.left * clampZoom(local.zoom, fit) })
      return
    }
    const half = (LOCAL_SECONDS * fps) / 2
    const middle = Math.min(Math.max(store.get(), half), Math.max(half, total - half))
    zoomToRange(Math.max(0, middle - half), Math.min(total, middle + half))
  }

  const edges = useMemo(() => {
    const found = new Set([0, total])
    for (const row of rulerRows) for (const segment of row.segments) found.add(segment.from).add(segment.to)
    for (const track of tracks)
      if (track.kind === 'narration') for (const item of track.items) found.add(item.from).add(item.to)
    return [...found]
  }, [rulerRows, tracks, total])

  const dragRef = useRef<Drag | null>(null)
  const handlers = useRef({ ...props, edges, selecting })
  handlers.current = { ...props, edges, selecting }

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    let pointerX = 0
    let scrolling = 0
    const frameAt = (clientX: number) => {
      const x = clientX - scroller.getBoundingClientRect().left - labelWidthRef.current + scroller.scrollLeft
      return Math.min(total, Math.max(0, Math.round(x / pixelsRef.current)))
    }
    const snapped = (clientX: number) =>
      snapFrame(frameAt(clientX), [...handlers.current.edges, handlers.current.store.get()], pixelsRef.current)
    const follow = () => {
      const drag = dragRef.current
      if (!drag) return
      if (drag.kind === 'seek') handlers.current.onSeek(Math.min(total - 1, frameAt(pointerX)))
      else if (drag.kind === 'range') {
        if (!drag.moved) return
        range.set(rangeBetween(drag.start, snapped(pointerX), total))
      } else {
        const current = range.get()
        if (current) range.set(moveEdge(current, drag.edge, snapped(pointerX), total))
      }
    }
    const edgeScroll = () => {
      scrolling = 0
      if (!dragRef.current) return
      const rect = scroller.getBoundingClientRect()
      const left = pointerX - rect.left - labelWidthRef.current
      const right = rect.right - pointerX
      const step = left < EDGE_SCROLL ? -EDGE_STEP : right < EDGE_SCROLL ? EDGE_STEP : 0
      if (!step) return
      const before = scroller.scrollLeft
      scroller.scrollLeft += step
      if (scroller.scrollLeft === before) return
      follow()
      scrolling = requestAnimationFrame(edgeScroll)
    }
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const anchorX = event.clientX - scroller.getBoundingClientRect().left - labelWidthRef.current
        applyZoom(pixelsRef.current * wheelZoomFactor(event.deltaY), Math.max(0, anchorX))
      } else if (event.shiftKey) {
        event.preventDefault()
        scroller.scrollLeft += event.deltaY || event.deltaX
      }
    }
    const begin = (event: PointerEvent, drag: Drag) => {
      dragRef.current = drag
      pointerX = event.clientX
      scroller.setPointerCapture(event.pointerId)
      hideTip()
    }
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || dragRef.current) return
      const target = event.target as Element
      const pointer = event.pointerId
      const edge = target.closest(`[${RANGE_EDGE}]`)?.getAttribute(RANGE_EDGE) as RangeEdge | null | undefined
      if (edge) {
        event.preventDefault()
        ;(target.closest('[role="slider"]') as HTMLElement | null)?.focus()
        begin(event, { kind: 'edge', pointer, edge })
        return
      }
      const choosing = handlers.current.selecting || (event.shiftKey && event.pointerType === 'mouse')
      if (choosing && target.closest('[data-seek]')) {
        event.preventDefault()
        begin(event, { kind: 'range', pointer, x: event.clientX, start: snapped(event.clientX), moved: false })
        return
      }
      if (!target.closest('[data-seek]') || target.closest('button,[data-no-seek]')) return
      event.preventDefault()
      begin(event, { kind: 'seek', pointer })
      handlers.current.onScrubStart()
      follow()
    }
    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current
      if (drag?.pointer === event.pointerId) {
        pointerX = event.clientX
        if (drag.kind === 'range' && Math.abs(event.clientX - drag.x) > DRAG_SLOP) drag.moved = true
        follow()
        if (!scrolling) scrolling = requestAnimationFrame(edgeScroll)
        return
      }
      const tip = (event.target as Element).closest<HTMLElement>('[data-tip]')
      if (tip) showTip(event.clientX, event.clientY, tip.dataset.tip ?? '', tip.dataset.tipDetail ?? '')
      else hideTip()
    }
    const onPointerEnd = (event: PointerEvent) => {
      const drag = dragRef.current
      if (drag?.pointer !== event.pointerId) return
      dragRef.current = null
      cancelAnimationFrame(scrolling)
      scrolling = 0
      if (scroller.hasPointerCapture(event.pointerId)) scroller.releasePointerCapture(event.pointerId)
      if (drag.kind === 'seek') handlers.current.onScrubEnd()
      else if (drag.kind === 'range') {
        swallowClick()
        if (drag.moved) handlers.current.onSelecting(false)
      }
    }
    scroller.addEventListener('wheel', onWheel, { passive: false })
    scroller.addEventListener('pointerdown', onPointerDown)
    scroller.addEventListener('pointermove', onPointerMove)
    scroller.addEventListener('pointerup', onPointerEnd)
    scroller.addEventListener('pointercancel', onPointerEnd)
    scroller.addEventListener('pointerleave', hideTip)
    return () => {
      cancelAnimationFrame(scrolling)
      scroller.removeEventListener('wheel', onWheel)
      scroller.removeEventListener('pointerdown', onPointerDown)
      scroller.removeEventListener('pointermove', onPointerMove)
      scroller.removeEventListener('pointerup', onPointerEnd)
      scroller.removeEventListener('pointercancel', onPointerEnd)
      scroller.removeEventListener('pointerleave', hideTip)
    }
  }, [total, applyZoom, range])

  const visible = useMemo<VisibleRange>(
    () => ({ from: Math.max(0, viewport.left / pixelsPerFrame), to: viewport.right / pixelsPerFrame }),
    [viewport.left, viewport.right, pixelsPerFrame],
  )

  const scanning = scan?.scanning ?? false
  const ready = loaded && (scan === null || (scan.stats !== null && !scanning))
  const rowsHeight = tracks.length ? (offsets.at(-1) ?? 0) : motionHeight
  const contentHeight =
    headerHeight +
    rowsHeight -
    motionHeight +
    motionRoom(motionRows, props.showAll) +
    (tracks.length ? 0 : EMPTY_TEXT_HEIGHT) +
    SCROLLBAR_ROOM +
    OVERVIEW_HEIGHT
  const { onContentHeight } = props
  useEffect(() => {
    if (ready) onContentHeight?.(contentHeight)
  }, [ready, contentHeight, onContentHeight])

  const showRow = useCallback(
    (track: number, smooth = false) => {
      const scroller = scrollerRef.current
      if (!scroller || track < 0) return
      const top = offsets[rowOf(track)] ?? 0
      const bottom = offsets[rowOf(track) + 1] ?? top
      const room = scroller.clientHeight - headerHeight
      const next =
        top < scroller.scrollTop ? top : bottom > scroller.scrollTop + room ? Math.min(top, bottom - room) : null
      if (next !== null) scroller.scrollTo({ top: next, behavior: smooth ? 'smooth' : 'auto' })
    },
    [offsets, rowOf, headerHeight],
  )
  const showSpan = useCallback(({ from, to }: FrameRange) => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const shown = scroller.clientWidth - labelWidthRef.current
    const left = from * pixelsRef.current
    const right = to * pixelsRef.current
    const fits = right - left <= shown
    if (
      left >= scroller.scrollLeft &&
      (fits ? right <= scroller.scrollLeft + shown : left <= scroller.scrollLeft + shown * 0.5)
    )
      return
    scroller.scrollLeft = Math.max(0, fits ? left - Math.min(shown * 0.25, (shown - right + left) / 2) : left)
  }, [])

  const revealed = useRef<{ key: string; squeezed: boolean } | null>(null)
  const squeezed = props.revealSelected ?? false
  useEffect(() => {
    const last = revealed.current
    if (!selectedKey || (last?.key === selectedKey && last.squeezed === squeezed)) return
    const index = tracks.findIndex((track) => track.items.some((item) => item.key === selectedKey))
    const item = tracks[index]?.items.find((entry) => entry.key === selectedKey)
    if (!item) return
    revealed.current = { key: selectedKey, squeezed }
    showRow(index)
    showSpan(item)
  }, [selectedKey, squeezed, tracks, showRow, showSpan])

  useEffect(() => {
    if (reveal && viewport.width > 0 && loaded) showSpan(reveal)
  }, [reveal, viewport.width, loaded, showSpan])

  useEffect(() => {
    if (pickedKeys) showRow(tracks.findIndex((track) => track.items.some((item) => pickedKeys.has(item.key))))
  }, [pickedKeys, tracks, showRow])

  const revealFrom = useRef<ReadonlySet<string> | null>(null)
  const toggleShowAll = () => {
    revealFrom.current = props.showAll ? null : new Set(tracks.map((track) => track.id))
    if (props.showAll) scrollerRef.current?.scrollTo({ top: 0 })
    props.onShowAll(!props.showAll)
  }
  useLayoutEffect(() => {
    const previous = revealFrom.current
    if (!previous || !props.showAll) return
    const index = firstNewTrack(previous, tracks)
    if (index === null) return
    revealFrom.current = null
    showRow(index, true)
  }, [tracks, props.showAll, showRow])

  const { onPickSegment, onPlaySegment } = props
  const loopTool = (): TimelineTool => {
    if (loopRange)
      return {
        id: 'loop',
        icon: <Repeat />,
        label: copy.stopLoop(loopRange.label),
        hint: copy.stopLoop(loopRange.label),
        pressed: true,
        rank: 2,
        onClick: () => props.onLoopRange(null),
      }
    const toggle = playToggle(rulerRows, play, store.get)
    return {
      id: 'loop',
      icon: <Repeat />,
      label: toggle.pressed ? copy.stopLoop(toggle.label) : toggle.label,
      hint: toggle.title,
      pressed: toggle.pressed,
      rank: 2,
      onClick: () => (range.get() && !toggle.pressed ? props.onLoopSelection() : onPlaySegment(toggle.next(), true)),
    }
  }
  const zoomIn = () =>
    applyZoom(
      pixelsPerFrame * 1.6,
      Math.min(viewWidth, Math.max(0, store.get() * pixelsPerFrame - (scrollerRef.current?.scrollLeft ?? 0))),
    )
  const toolRun = useRef<Record<string, () => void>>({})
  const toolList: TimelineTool[] = [
    {
      id: 'select-range',
      icon: <TextSelect />,
      label: copy.select,
      hint: selecting ? copy.selecting : copy.select,
      pressed: selecting,
      labeled: true,
      rank: 0,
      onClick: () => props.onSelecting(!selecting),
    },
    ...(topRows.length || loopRange ? [loopTool()] : []),
    {
      id: 'show-all-tracks',
      icon: props.showAll ? <ChevronsDownUp /> : <Layers />,
      label: props.showAll ? copy.collapseOthers : copy.expandAll,
      hint: props.showAll ? copy.collapseOthers : copy.expandAll,
      rank: 5,
      onClick: toggleShowAll,
    },
    {
      id: 'zoom-out',
      icon: <Minus />,
      label: copy.zoomOut,
      hint: copy.zoomOutHint,
      rank: 3,
      onClick: () => applyZoom(pixelsPerFrame / 1.6, viewWidth / 2),
    },
    { id: 'zoom-in', icon: <Plus />, label: copy.zoomIn, hint: copy.zoomInHint, rank: 4, onClick: zoomIn },
    {
      id: 'zoom-fit',
      icon: zoom === null ? <Maximize2 /> : <Minimize2 />,
      label: zoom === null ? copy.local : copy.fit,
      hint: zoom === null ? copy.local : copy.fit,
      labeled: true,
      rank: 1,
      onClick: toggleFull,
    },
  ]
  toolRun.current = Object.fromEntries(toolList.map((tool) => [tool.id, tool.onClick]))
  const toolsKey = toolList.map((tool) => `${tool.id}:${tool.pressed}:${tool.label}:${tool.hint}`).join('|')
  const shownTools = useRef<{ key: string; tools: TimelineTool[] }>({ key: '', tools: [] })
  if (shownTools.current.key !== toolsKey)
    shownTools.current = {
      key: toolsKey,
      tools: toolList.map((tool) => ({ ...tool, onClick: () => toolRun.current[tool.id]?.() })),
    }
  const pan = useCallback((from: number) => {
    if (scrollerRef.current) scrollerRef.current.scrollLeft = from * pixelsRef.current
  }, [])

  const shared = {
    store,
    play,
    pickedKey: props.segmentKey,
    pixelsPerFrame,
    labelWidth,
    contentWidth,
    fps,
    visible,
    onPick: onPickSegment,
    onZoom: zoomToRange,
  }
  const rowProps = {
    store,
    labelWidth,
    contentWidth,
    pixelsPerFrame,
    settledPixels,
    visible,
    fps,
    panels,
    mediaOf: props.mediaOf,
    showThumbnails,
    showWaveforms,
    pickedKeys,
    selectedKey,
    loopKey: loopRange?.key ?? null,
    roots,
    onSelect: props.onSelect,
    onSeek: props.onSeek,
  }
  const rows = rowWindow(
    offsets,
    viewport.top - ROW_OVERSCAN,
    viewport.top + ROW_STEP + Math.max(0, viewport.height - headerHeight) + ROW_OVERSCAN,
  )
  const trackAt = (index: number) => {
    const track = tracks[index]
    const row = rowOf(index)
    if (!track || row < rows.first || row >= rows.end) return null
    return (
      <div key={track.id} className="absolute inset-x-0" style={{ top: offsets[row] }}>
        <TrackRow
          track={track}
          first={tracks[index - 1]?.label !== track.label}
          height={trackHeight(tracks, index, props.showAll)}
          {...rowProps}
        />
      </div>
    )
  }
  const rangeProps = { range, pixelsPerFrame, fps, total, left: labelWidth }

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-background" data-testid="timeline">
      <TimelineTools
        slot={props.toolsSlot}
        tools={shownTools.current.tools}
        status={
          scanning ? (
            <span className="text-muted-foreground text-xs tabular-nums" data-testid="scan-status">
              {Math.round((scan?.progress ?? 0) * 100)}%
            </span>
          ) : null
        }
      />
      {scanning ? (
        <Progress
          value={Math.round((scan?.progress ?? 0) * 100)}
          className="pointer-events-none absolute inset-x-0 top-0 z-40 gap-0"
          aria-label={copy.scanProgress}
        >
          <ProgressTrack className="h-0.5 rounded-none bg-transparent">
            <ProgressIndicator className="bg-primary/60 duration-300" data-testid="scan-progress" />
          </ProgressTrack>
        </Progress>
      ) : null}
      <div
        ref={scrollerRef}
        className={cn(
          'relative min-h-0 flex-1 select-none overflow-auto',
          selecting && 'cursor-crosshair touch-none [&_*]:cursor-crosshair!',
        )}
        data-testid="timeline-scroll"
        data-selecting={selecting || undefined}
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
            {topRows.length ? <PanelRuler rows={topRows} {...shared} /> : null}
            <RangeLayer {...rangeProps} handles />
          </div>
          <div className="relative" style={{ height: rowsHeight }} data-testid="timeline-tracks">
            {tracks.slice(0, leading).map((_, index) => trackAt(index))}
            {motionRows.length ? (
              <div className="absolute inset-x-0" style={{ top: offsets[leading] ?? 0 }}>
                <MotionRows rows={motionRows} open={props.showAll} {...shared} />
              </div>
            ) : null}
            {tracks.slice(leading).map((_, index) => trackAt(leading + index))}
          </div>
          {tracks.length ? null : (
            <div
              className="sticky left-0 w-max max-w-full px-3 py-3 text-muted-foreground text-xs"
              data-testid="timeline-empty"
            >
              {scanning ? copy.scanning : props.showAll ? copy.noSequence : copy.noMedia}
            </div>
          )}
          <RangeLayer {...rangeProps} handles={false} />
          <div
            ref={playheadRef}
            className="pointer-events-none absolute top-0 bottom-0 z-30 w-px bg-primary"
            style={{ left: labelWidth }}
            data-testid="timeline-playhead"
          >
            <div className="absolute top-0 -left-[4px] h-2 w-[9px] rounded-b-sm bg-primary" />
          </div>
        </div>
      </div>
      <Overview
        store={store}
        view={view}
        range={range}
        rulerRows={rulerRows}
        tracks={tracks}
        total={total}
        fps={fps}
        width={Math.max(1, viewport.width - 16)}
        onSeek={props.onSeek}
        onScrubStart={props.onScrubStart}
        onScrubEnd={props.onScrubEnd}
        onPan={pan}
      />
      <TimelineTooltip />
      <RulerMenu
        rows={rulerRows}
        play={play}
        onSeek={props.onSeek}
        onPlay={onPlaySegment}
        onNote={props.onNoteSegment}
      />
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
              deps={props.clipMenu}
              inlineReason={clipMenu.menu.openedBy !== 'mouse'}
            />
          ) : null}
        </ContextMenuPopup>
      </ContextMenu>
    </div>
  )
}
