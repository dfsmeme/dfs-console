import { PLUGIN_OWNER_QUERY } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Player, type PlayerRef } from '@remotion/player'
import { SquareMousePointer } from 'lucide-react'
import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ErrorBoundary } from '@/components/error-boundary'
import { menuTarget } from '@/components/page-menu'
import { COMPOSITION_PARAM } from '@/editor/compositions'
import { frameKeyOf, rememberOwned } from '@/editor/frame-memory'
import { useEditorSettings } from '@/lib/api'
import { appUrl, viewOwner } from '@/lib/app-url'
import { readStored, storageKeys, writeStored } from '@/lib/storage'
import { useLocalCacheTargets } from '@/local-cache/local-cache'
import { rootOf } from '@/pick/fiber'
import { type PickAt, PickOverlay } from '@/pick/pick-overlay'
import { useRemotionPicker } from '@/pick/picker'
import type { PickTarget } from '@/pick/selection'
import type { AnyComposition } from '@/remotion/internals'
import { TimelineSequenceObserverContext } from '@/remotion/internals'
import { keepPlayingVideo, usePublicRevision } from '@/remotion/static-files'
import { useFileJump } from '@/solo/use-file-jump'
import { type ClipMenuDeps, PanelClipMenu } from '@/timeline/clip-menu'
import { ClipNote } from '@/timeline/clip-note'
import { DeskBar } from '@/timeline/desk-bar'
import { DeskFinder, type FinderView } from '@/timeline/desk-finder'
import { canLoop, type LoopRange, rangeLoopAfterSeek } from '@/timeline/loop'
import { publicMediaOf, publicPathFromSrc } from '@/timeline/media'
import { MotionNote } from '@/timeline/motion-note'
import { motionMarks } from '@/timeline/motions'
import {
  codeSpansOf,
  findSegment,
  momentAt,
  panelJumpTarget,
  type RulerSegment,
  type SegmentPlay,
  segmentPlayAfterSeek,
} from '@/timeline/panels'
import { matchPick } from '@/timeline/pick-match'
import { reselect, type Selected } from '@/timeline/references'
import { SCAN_STEP_SECONDS } from '@/timeline/scanner'
import { SelectionEmpty, SelectionPanel } from '@/timeline/selection-panel'
import { Timeline } from '@/timeline/timeline'
import type { TimelineItem } from '@/timeline/tracks'
import { useMediaLengths } from '@/timeline/use-media-lengths'
import { useNarration } from '@/timeline/use-narration'
import { usePanelSpans, useRulerRows } from '@/timeline/use-panels'
import { useSequenceStarts } from '@/timeline/use-starts'
import { useTimelineDesk } from '@/timeline/use-timeline-desk'
import { useTimelineItems } from '@/timeline/use-timeline-items'
import { useShowAll, useTimelineTracks } from '@/timeline/use-timeline-tracks'
import { useScanProvider } from '@/viewer/use-shared-scan'
import type { ProjectInfo } from '../../../shared/api'
import { previewCopy } from '../copy/editor/preview'
import { useReportCompositionMedia } from './composition-media'
import { EditorBody, useEditorLayout } from './editor-body'
import { createFrameStore } from './frame-store'
import { storedHeight } from './layout'
import { LocatedError } from './located-error'
import { MediaProblems, useMediaProblems } from './media-problems'
import { MomentNote } from './moment-note'
import { type Gesture, playFromGesture, togglePlayback } from './playback'
import {
  FullscreenBar,
  fullscreenBoxClass,
  playerFrameClass,
  previewBlurry,
  usePreviewFullscreen,
} from './preview-fullscreen'
import { PREVIEW_MENU, PreviewMenu } from './preview-menu'
import { ReviewSource } from './review-source'
import { FrameReadout } from './scrubber'
import { SidePanel, type SideTab, type SideViewState } from './side-panel'
import { clampFrame, fitContain } from './timecode'
import { PLAYBACK_RATES, Transport } from './transport'
import { useElementSize } from './use-element-size'
import type { ResolvedConfig } from './use-resolved-config'
import { useShortcuts } from './use-shortcuts'
import { versionHint } from './version-hint'

interface PreviewProps {
  project: ProjectInfo
  composition: AnyComposition
  config: ResolvedConfig
  original: boolean
  onOriginal?: () => void
  side: SideViewState
  picking?: boolean
  onPickingChange?: (picking: boolean) => void
  noting?: boolean
  onNotingChange?: (noting: boolean) => void
  finder: FinderView | null
  onFinder: (view: FinderView | null) => void
}

const SHARED_AUDIO_TAGS = 32
const ADDRESS_PARAMS: ReadonlySet<string> = new Set([PLUGIN_OWNER_QUERY, 'token', 'theme', COMPOSITION_PARAM])

interface FrameError {
  frame: number
  error: Error
}

function ErrorText({
  title,
  error,
  hint,
  repoDir,
}: {
  title: string
  error: Error
  hint: string | null
  repoDir: string
}) {
  const copy = useCopy(previewCopy)

  return (
    <div className="flex max-h-full max-w-full flex-col gap-1.5 overflow-auto p-4 text-left text-[13px] leading-relaxed">
      <p className="font-medium text-red-300">{title}</p>
      <LocatedError error={error} repoDir={repoDir} tone="dark" testId="frame-error-detail" />
      {hint ? <p className="text-amber-300">{hint}</p> : null}
      <p className="text-neutral-400">{copy.autoReload}</p>
    </div>
  )
}

function FrameErrorReport({ error, onError }: { error: Error; onError: (error: Error) => void }) {
  useEffect(() => onError(error), [error, onError])
  return <div className="absolute inset-0 bg-neutral-950" />
}

export function Preview({
  project,
  composition,
  config,
  original,
  onOriginal,
  side,
  picking = false,
  onPickingChange,
  noting = false,
  onNotingChange,
  finder,
  onFinder,
}: PreviewProps) {
  const copy = useCopy(previewCopy)

  const { durationInFrames, fps, width, height } = config
  const frameKey = frameKeyOf(project.id, composition.id, viewOwner())
  const [store] = useState(() => createFrameStore(clampFrame(Number(readStored(frameKey) ?? 0), durationInFrames)))
  const playerRef = useRef<PlayerRef | null>(null)
  const [player, setPlayer] = useState<PlayerRef | null>(null)
  const attachPlayer = useCallback((instance: PlayerRef | null) => {
    playerRef.current = instance
    setPlayer(instance)
  }, [])
  const [mount, setMount] = useState(() => ({ key: 0, initialFrame: store.get() }))
  const [playing, setPlaying] = useState(false)
  const [rate, setRate] = useState(1)
  const [muted, setMuted] = useState(() => readStored(storageKeys.muted) === '1')
  const [frameError, setFrameError] = useState<FrameError | null>(null)
  const frameErrorRef = useRef(frameError)
  frameErrorRef.current = frameError
  const resumeAfterScrub = useRef(false)
  const hint = versionHint(project)
  const [loopRange, setLoopRange] = useState<LoopRange | null>(null)
  const loopRangeRef = useRef(loopRange)
  loopRangeRef.current = loopRange
  const playerFrameRef = useRef<HTMLDivElement>(null)
  const liveRoot = useCallback(() => (playerFrameRef.current ? rootOf(playerFrameRef.current) : null), [])
  const timeline = useTimelineItems(
    {
      component: composition.component as ComponentType<Record<string, unknown>>,
      props: config.props,
      width,
      height,
      fps,
      durationInFrames,
    },
    store.get,
    liveRoot,
  )
  useReportCompositionMedia(project, timeline.snapshot.elements)
  const codeSpans = useMemo(() => codeSpansOf(timeline.snapshot.elements), [timeline.snapshot.elements])
  const panels = usePanelSpans(codeSpans)
  const panelsRef = useRef(panels)
  panelsRef.current = panels
  const marks = useMemo(() => motionMarks(timeline.snapshot.elements), [timeline.snapshot.elements])
  const rulerRows = useRulerRows(panels, marks)
  const rulerRowsRef = useRef(rulerRows)
  rulerRowsRef.current = rulerRows
  const [segmentPlayState, setSegmentPlay] = useState<SegmentPlay | null>(null)
  const playedSegment = findSegment(rulerRows, segmentPlayState?.key ?? null)
  const segmentPlay = playedSegment && canLoop(playedSegment) ? segmentPlayState : null
  const segmentPlayRef = useRef(segmentPlay)
  segmentPlayRef.current = segmentPlay
  const looped = loopRange ?? (segmentPlay ? playedSegment : null)
  const loops = loopRange !== null || (segmentPlay?.loop ?? false)
  const staticBases = useMemo(() => [appUrl(project.staticPath), appUrl(project.originalStaticPath)], [project])
  const pathOf = useCallback(
    (src: string | null) => publicPathFromSrc(src, staticBases, window.location.origin),
    [staticBases],
  )
  const mediaOf = useCallback(
    (src: string | null) => publicMediaOf(src, staticBases, window.location.origin),
    [staticBases],
  )
  const { mediaLength, lookup: lengthOf } = useMediaLengths(timeline.snapshot.elements, pathOf)
  const mediaProblems = useMediaProblems(playerFrameRef, pathOf)
  const sharedScan = useMemo(
    () => ({ compositionId: composition.id, fps, durationInFrames, elements: timeline.snapshot.elements }),
    [composition.id, fps, durationInFrames, timeline.snapshot.elements],
  )
  useScanProvider(project.id, viewOwner(), {
    scan: sharedScan,
    done: timeline.snapshot.stats,
    scanning: timeline.snapshot.scanning,
    active: true,
  })
  const { showAll, setShowAll, expand: expandForJump } = useShowAll()
  const plainTracks = useTimelineTracks(timeline.snapshot.elements, panels, showAll, mediaLength)
  const tracks = useNarration(project, plainTracks, pathOf, fps)
  const [selected, setSelected] = useState<Selected | null>(null)
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  const { close: closeSide, show: showSide } = side

  const scanning = timeline.snapshot.scanning
  useEffect(() => {
    const current = selectedRef.current
    if (!current) return
    const next = reselect(tracks, current, !scanning)
    if (next?.item !== current.item) setSelected(next)
  }, [tracks, scanning])

  const dropSegment = useRef(() => {})
  const select = useCallback(
    (next: Selected) => {
      dropSegment.current()
      setSelected(next)
      showSide('selection')
    },
    [showSide],
  )
  const menuSelectsQuietly = useRef(false)
  const selectFromMenu = useCallback(
    (next: Selected) => {
      if (!menuSelectsQuietly.current) {
        select(next)
        return
      }
      dropSegment.current()
      setSelected(next)
    },
    [select],
  )

  const revealJumpNote = useCallback(() => {
    setSelected(null)
    showSide('selection')
  }, [showSide])
  const fileJumpNote = useFileJump({
    project,
    tracks,
    pathOf,
    waiting: scanning || timeline.snapshot.stats === null,
    ignored: ADDRESS_PARAMS,
    expand: expandForJump,
    select,
    reveal: revealJumpNote,
  })

  const closePanel = useCallback(() => {
    setSelected(null)
    selectedRef.current = null
    closeSide()
  }, [closeSide])

  useLocalCacheTargets(timeline.snapshot.elements, timeline.snapshot.scanning, project, store.get, fps, lengthOf)

  const rootRef = useRef<HTMLDivElement>(null)
  const rootSize = useElementSize(rootRef)
  const transportRef = useRef<HTMLDivElement>(null)
  const transportSize = useElementSize(transportRef)
  const contentKey = storageKeys.timelineContent(project.id, composition.id, showAll)
  const [reportedContent, setReportedContent] = useState<{ key: string; height: number } | null>(null)
  const timelineContent =
    reportedContent?.key === contentKey ? reportedContent.height : storedHeight(readStored(contentKey))
  const noteTimelineContent = useCallback(
    (height: number) => {
      writeStored(contentKey, String(height))
      setReportedContent({ key: contentKey, height })
    },
    [contentKey],
  )

  const boxRef = useRef<HTMLDivElement | null>(null)
  const box = useElementSize(boxRef)
  const fitted = fitContain(box.width, box.height, width, height)
  const stageRef = useRef<HTMLDivElement>(null)
  const [pickTarget, setPickTarget] = useState<PickTarget | null>(null)
  const pickMatch = useMemo(
    () => (pickTarget ? matchPick(tracks, pickTarget, Math.round(SCAN_STEP_SECONDS * fps)) : undefined),
    [tracks, pickTarget, fps],
  )
  const [pickDocked, setPickDocked] = useState(false)
  const [pickTabActive, setPickTabActive] = useState(true)
  const [pickSlot, setPickSlot] = useState<HTMLDivElement | null>(null)
  const dockPick = useCallback((docked: boolean) => {
    setPickDocked(docked)
    if (docked) setPickTabActive(true)
  }, [])
  const pickComposition = useMemo(
    () => ({ id: composition.id, width, height, fps, durationInFrames, component: composition.component }),
    [composition.id, composition.component, width, height, fps, durationInFrames],
  )
  const pickRoots = useMemo(() => [project.repoDir, project.remotionDir], [project.repoDir, project.remotionDir])
  const picker = useRemotionPicker({
    frameRef: playerFrameRef,
    composition: pickComposition,
    roots: pickRoots,
    elementKeysFor: timeline.elementKeysFor,
  })
  const momentOf = useCallback((frame: number) => momentAt(panelsRef.current, frame, fps), [fps])
  const pausePlayer = useCallback(() => playerRef.current?.pause(), [])
  useEffect(() => {
    if (noting) playerRef.current?.pause()
  }, [noting])
  const stopPicking = useCallback(() => onPickingChange?.(false), [onPickingChange])
  const [pickAt, setPickAt] = useState<PickAt | null>(null)
  const pickHere = useCallback(
    (point: PickAt['point']) => {
      setPickAt({ point, nonce: performance.now() })
      onPickingChange?.(true)
    },
    [onPickingChange],
  )

  const lastFrameRef = useRef(store.get())

  const remount = useCallback(
    (frame: number) => {
      setFrameError(null)
      setPlaying(false)
      store.set(frame)
      setMount((prev) => ({ key: prev.key + 1, initialFrame: frame }))
    },
    [store],
  )

  const previousOriginal = useRef(original)
  useEffect(() => {
    if (previousOriginal.current === original) return
    previousOriginal.current = original
    remount(store.get())
  }, [original, remount, store])

  const publicRevision = usePublicRevision()
  const seenPublicRevision = useRef(publicRevision)
  useEffect(() => {
    if (seenPublicRevision.current === publicRevision) return
    const since = seenPublicRevision.current
    seenPublicRevision.current = publicRevision
    if (!frameErrorRef.current && keepPlayingVideo(since, playerFrameRef.current?.querySelectorAll('video') ?? []))
      return
    remount(store.get())
  }, [publicRevision, remount, store])

  useEffect(() => {
    const hot = import.meta.hot
    if (!hot || !frameError) return
    const retry = () => remount(frameError.frame)
    hot.on('vite:afterUpdate', retry)
    return () => hot.off('vite:afterUpdate', retry)
  }, [frameError, remount])

  useEffect(() => {
    if (store.get() > durationInFrames - 1) remount(clampFrame(store.get(), durationInFrames))
  }, [durationInFrames, remount, store])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const save = () => {
      writeStored(frameKey, String(store.get()))
      if (!viewOwner()) return
      try {
        rememberOwned(localStorage, frameKey)
      } catch {}
    }
    const unsubscribe = store.subscribe(() => {
      clearTimeout(timer)
      timer = setTimeout(save, 250)
    })
    window.addEventListener('pagehide', save)
    return () => {
      unsubscribe()
      clearTimeout(timer)
      save()
      window.removeEventListener('pagehide', save)
    }
  }, [store, frameKey])

  useEffect(() => {
    if (!player) return
    lastFrameRef.current = store.get()
    const onSeeked = (event: { detail: { frame: number } }) => {
      lastFrameRef.current = event.detail.frame
      store.set(event.detail.frame)
    }
    const onFrame = (event: { detail: { frame: number } }) => {
      lastFrameRef.current = event.detail.frame
      store.set(event.detail.frame)
    }
    const onPlay = () => setPlaying(true)
    const onPause = () => setPlaying(false)
    const onEnded = () => {
      setPlaying(false)
      if (segmentPlayRef.current && !segmentPlayRef.current.loop) setSegmentPlay(null)
    }
    const onError = (event: { detail: { error: Error } }) => {
      setPlaying(false)
      setFrameError({ frame: store.get(), error: event.detail.error })
    }
    player.addEventListener('frameupdate', onFrame)
    player.addEventListener('seeked', onSeeked)
    player.addEventListener('play', onPlay)
    player.addEventListener('pause', onPause)
    player.addEventListener('ended', onEnded)
    player.addEventListener('error', onError)
    return () => {
      player.removeEventListener('frameupdate', onFrame)
      player.removeEventListener('seeked', onSeeked)
      player.removeEventListener('play', onPlay)
      player.removeEventListener('pause', onPause)
      player.removeEventListener('ended', onEnded)
      player.removeEventListener('error', onError)
    }
  }, [player, store])

  useEffect(() => {
    writeStored(storageKeys.muted, muted ? '1' : '0')
    if (muted) player?.mute()
    else player?.unmute()
  }, [muted, player])

  const seek = useCallback(
    (target: number) => {
      const frame = clampFrame(target, durationInFrames)
      if (frameErrorRef.current) {
        if (frame !== frameErrorRef.current.frame) remount(frame)
        return
      }
      store.set(frame)
      lastFrameRef.current = frame
      playerRef.current?.seekTo(frame)
      if (loopRangeRef.current) {
        if (!rangeLoopAfterSeek(loopRangeRef.current, frame)) setLoopRange(null)
        return
      }
      const current = segmentPlayRef.current
      const next = segmentPlayAfterSeek(rulerRowsRef.current, current, frame)
      if (next !== current) setSegmentPlay(next)
    },
    [durationInFrames, remount, store],
  )

  const playSegment = useCallback(
    (segment: RulerSegment | null, loop: boolean, gesture?: Gesture) => {
      setLoopRange(null)
      const next = segment ? { key: segment.key, loop } : null
      segmentPlayRef.current = next
      setSegmentPlay(next)
      if (!segment) return
      if (!loop || store.get() < segment.from || store.get() >= segment.to) seek(segment.from)
      const player = playerRef.current
      if (gesture && player && !frameErrorRef.current) playFromGesture(player, gesture)
    },
    [seek, store],
  )

  const loopRangeOn = useCallback(
    (range: LoopRange | null) => {
      setSegmentPlay(null)
      setLoopRange(range)
      if (!range) return
      if (store.get() < range.from || store.get() >= range.to) seek(range.from)
    },
    [seek, store],
  )

  const [clipNoting, setClipNoting] = useState(false)
  const [motionNote, setMotionNote] = useState<RulerSegment | null>(null)
  useEffect(() => {
    if (noting || picking) setClipNoting(false)
  }, [noting, picking])
  useEffect(() => {
    if (noting || picking || clipNoting) setMotionNote(null)
  }, [noting, picking, clipNoting])
  const noteSegment = useCallback(
    (segment: RulerSegment) => {
      if (!segment.motion) return
      setClipNoting(false)
      onNotingChange?.(false)
      onPickingChange?.(false)
      seek(segment.from)
      setMotionNote(segment)
    },
    [onNotingChange, onPickingChange, seek],
  )
  useEffect(() => {
    if (!selected || selected.item.kind === 'image') setClipNoting(false)
  }, [selected])
  const clipNote = useCallback(
    (item: TimelineItem, open: boolean) => {
      if (open) {
        selectFromMenu({ kind: 'reference', item })
        onNotingChange?.(false)
        onPickingChange?.(false)
      }
      setClipNoting(open)
    },
    [selectFromMenu, onNotingChange, onPickingChange],
  )
  const assistant = useCallback((item: TimelineItem) => clipNote(item, true), [clipNote])
  const playFrom = useCallback(
    (frame: number, gesture: Gesture) => {
      seek(frame)
      const player = playerRef.current
      if (player && !frameErrorRef.current) playFromGesture(player, gesture)
    },
    [seek],
  )
  const clipMenu = useMemo<ClipMenuDeps>(
    () => ({
      project,
      pathOf,
      loopRange,
      onLoopRange: loopRangeOn,
      onPlayFrom: playFrom,
      onAssistant: assistant,
    }),
    [project, pathOf, loopRange, loopRangeOn, playFrom, assistant],
  )

  const sideTabs: SideTab[] = []
  sideTabs.push({
    id: 'selection',
    label: copy.segment,
    content: selected ? (
      <SelectionPanel
        project={project}
        selected={selected}
        tracks={tracks}
        panels={panels}
        fps={fps}
        pathOf={pathOf}
        loopRange={loopRange}
        onLoopRange={loopRangeOn}
        onSelect={select}
        onSeek={seek}
        onPausePlayer={pausePlayer}
        clipNoteOpen={clipNoting}
        onClipNote={clipNote}
      />
    ) : (
      <SelectionEmpty note={fileJumpNote} />
    ),
  })
  if (pickDocked) {
    sideTabs.push({
      id: 'pick',
      label: copy.picked,
      icon: <SquareMousePointer className="text-primary" />,
      content: <div ref={setPickSlot} className="flex min-h-0 flex-1 flex-col" data-testid="pick-slot" />,
    })
  }
  const activeSide = pickDocked && (pickTabActive || side.side === null) ? 'pick' : side.side

  const toggle = useCallback((gesture: Gesture) => {
    const player = playerRef.current
    if (!player || frameErrorRef.current) return
    togglePlayback(player, gesture)
  }, [])
  const { fullscreen, idle, stageClick } = usePreviewFullscreen(toggle, picking)
  const settings = useEditorSettings()
  const attachBox = useCallback(
    (element: HTMLDivElement | null) => {
      boxRef.current = element
      fullscreen.ref(element)
    },
    [fullscreen.ref],
  )

  const changeRate = useCallback((direction: 1 | -1) => {
    setRate((current) => {
      const index = PLAYBACK_RATES.indexOf(current)
      const next = PLAYBACK_RATES[Math.min(PLAYBACK_RATES.length - 1, Math.max(0, index + direction))]
      return next ?? current
    })
  }, [])

  useShortcuts({
    toggle,
    step: (frames) => seek(store.get() + frames),
    stepSeconds: (seconds) => seek(store.get() + Math.round(seconds * fps)),
    toStart: () => seek(0),
    toEnd: () => seek(durationInFrames - 1),
    faster: () => changeRate(1),
    slower: () => changeRate(-1),
    previousPanel: () => {
      const target = panelJumpTarget(panels, store.get(), fps, -1)
      if (target !== null) seek(target)
    },
    nextPanel: () => {
      const target = panelJumpTarget(panels, store.get(), fps, 1)
      if (target !== null) seek(target)
    },
  })

  const panelOpen = sideTabs.some((tab) => tab.id === activeSide)
  menuSelectsQuietly.current = !panelOpen
  const starts = useSequenceStarts(timeline.snapshot)
  const restore = useCallback(
    (next: Selected | null, panel: boolean) => {
      dropSegment.current()
      setSelected(next)
      if (panel) showSide('selection')
    },
    [showSide],
  )
  const desk = useTimelineDesk({
    project,
    compositionId: composition.id,
    composition: composition.id,
    store,
    fps,
    total: durationInFrames,
    ready: true,
    settled: !scanning && timeline.snapshot.stats !== null,
    spans: panels,
    rows: rulerRows,
    tracks,
    starts,
    pathOf,
    selected,
    panelOpen,
    busy: picking || noting || clipNoting || motionNote !== null,
    showAll,
    loopRange,
    onShowAll: setShowAll,
    onLoopRange: loopRangeOn,
    onRestore: restore,
    seek,
    pause: pausePlayer,
  })
  dropSegment.current = desk.dropSegment
  const [toolsSlot, setToolsSlot] = useState<HTMLDivElement | null>(null)
  const layout = useEditorLayout({
    root: rootSize,
    transportHeight: transportSize.height,
    width,
    height,
    panelOpen,
    timelineContent,
  })
  const { panelMode, panelWidth, sheetOpen, padding } = layout

  const onScrubStart = useCallback(() => {
    const player = playerRef.current
    resumeAfterScrub.current = Boolean(player?.isPlaying())
    if (resumeAfterScrub.current) player?.pause()
  }, [])

  const onScrubEnd = useCallback((gesture?: Gesture) => {
    const player = playerRef.current
    if (resumeAfterScrub.current && player) playFromGesture(player, gesture)
    resumeAfterScrub.current = false
  }, [])

  const reportFrameError = useCallback(
    (error: Error) => {
      setPlaying(false)
      setFrameError((current) => (current?.error === error ? current : { frame: store.get(), error }))
    },
    [store],
  )
  const renderFrameError = useCallback(
    ({ error }: { error: Error }) => <FrameErrorReport error={error} onError={reportFrameError} />,
    [reportFrameError],
  )

  const sidePanel = (
    <SidePanel
      tabs={sideTabs}
      active={activeSide}
      mode={panelMode}
      width={panelWidth}
      onActive={(view) => {
        if (view === 'pick') {
          setPickTabActive(true)
          return
        }
        setPickTabActive(false)
        showSide(view)
      }}
      onClose={() => {
        if (pickDocked) stopPicking()
        closePanel()
      }}
    />
  )

  const renderLoading = useCallback(
    () => (
      <div className="absolute inset-0 flex items-center justify-center gap-2 text-neutral-400 text-xs">
        <Spinner className="size-3.5" />
        {copy.loading}
      </div>
    ),
    [copy.loading],
  )

  const stage = (
    <div ref={stageRef} className="relative min-h-0 flex-1 bg-muted">
      <div
        ref={attachBox}
        className={cn('absolute flex items-center justify-center', fullscreenBoxClass(fullscreen.active, idle))}
        style={{ inset: fullscreen.active ? 0 : padding }}
        data-fullscreen={fullscreen.active || undefined}
        data-testid="preview-box"
      >
        {fitted.width > 0 ? (
          <div
            ref={playerFrameRef}
            className={playerFrameClass(fullscreen.active)}
            style={{ width: fitted.width, height: fitted.height }}
            data-testid="player-frame"
            {...menuTarget(PREVIEW_MENU)}
          >
            <ErrorBoundary
              key={mount.key}
              onError={(error) => {
                setPlaying(false)
                setFrameError({ frame: store.get(), error })
              }}
              fallback={() => <div className="absolute inset-0 bg-neutral-950" />}
            >
              <TimelineSequenceObserverContext.Provider value={timeline.observe}>
                <Player
                  ref={attachPlayer}
                  component={composition.component as ComponentType<Record<string, unknown>>}
                  inputProps={config.props}
                  durationInFrames={durationInFrames}
                  compositionWidth={width}
                  compositionHeight={height}
                  fps={fps}
                  style={{ width: '100%', height: '100%' }}
                  controls={false}
                  clickToPlay={false}
                  doubleClickToFullscreen={false}
                  spaceKeyToPlayOrPause={false}
                  moveToBeginningWhenEnded
                  playbackRate={rate}
                  initialFrame={clampFrame(mount.initialFrame, durationInFrames)}
                  initiallyMuted={muted}
                  errorFallback={renderFrameError}
                  renderLoading={renderLoading}
                  numberOfSharedAudioTags={SHARED_AUDIO_TAGS}
                  loop={loops}
                  inFrame={looped ? looped.from : null}
                  outFrame={looped ? looped.to - 1 : null}
                  acknowledgeRemotionLicense
                />
              </TimelineSequenceObserverContext.Provider>
            </ErrorBoundary>
            <button
              type="button"
              tabIndex={-1}
              aria-label={playing ? copy.pause : copy.play}
              className="absolute inset-0 cursor-default outline-none"
              onClick={stageClick}
              data-testid="stage-toggle"
            />
            {frameError ? (
              <div
                className="absolute inset-0 flex flex-col items-center justify-center gap-2 overflow-auto bg-neutral-950"
                data-testid="frame-error"
              >
                <ErrorText
                  title={copy.frameError(frameError.frame)}
                  error={frameError.error}
                  hint={hint}
                  repoDir={project.repoDir}
                />
                <Button size="sm" variant="outline" onClick={() => remount(frameError.frame)}>
                  {copy.retry}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
        {fullscreen.active ? (
          <FullscreenBar
            idle={idle}
            fullscreen={fullscreen}
            playing={playing}
            rate={rate}
            muted={muted}
            store={store}
            total={durationInFrames}
            fps={fps}
            rulerRows={rulerRows}
            tracks={tracks}
            readout={<FrameReadout store={store} durationInFrames={durationInFrames} fps={fps} />}
            original={
              onOriginal
                ? {
                    original,
                    onToggle: onOriginal,
                    blurry: previewBlurry({
                      active: fullscreen.active,
                      original,
                      compositionWidth: width,
                      compressedWidth: settings?.videoWidth ?? null,
                      pictureWidth: fitted.width,
                      pixelRatio: window.devicePixelRatio,
                    }),
                  }
                : null
            }
            onToggle={toggle}
            onStep={(frames) => seek(store.get() + frames)}
            onSeek={seek}
            onScrubStart={onScrubStart}
            onScrubEnd={onScrubEnd}
            onRate={setRate}
            onMuted={setMuted}
          />
        ) : null}
      </div>
      <MediaProblems problems={mediaProblems.problems} onDismiss={mediaProblems.dismiss} />
      <PickOverlay
        active={picking && !frameError}
        stageRef={stageRef}
        frameRef={playerFrameRef}
        picker={picker}
        store={store}
        pickMatch={pickMatch}
        dock={pickSlot}
        onDockChange={dockPick}
        onPause={pausePlayer}
        onPicked={setPickTarget}
        moment={momentOf}
        onExit={stopPicking}
        pickAt={pickAt}
      />
      <PreviewMenu
        enabled={!picking && !fullscreen.active}
        playing={playing}
        fps={fps}
        frame={store.get}
        pickBlocker={frameError ? copy.frameErrorPick : onPickingChange ? null : copy.cantPick}
        onPick={pickHere}
        momentBlocker={frameError ? copy.frameErrorShort : null}
        onMoment={onNotingChange ? () => onNotingChange(true) : undefined}
        onToggle={toggle}
      />
      {noting && onNotingChange && !frameError ? (
        <MomentNote
          store={store}
          composition={picker.composition}
          momentAt={momentOf}
          still={picker.still}
          onClose={() => onNotingChange(false)}
        />
      ) : null}
      {clipNoting && selected && selected.item.kind !== 'image' ? (
        <ClipNote
          composition={picker.composition}
          project={project}
          item={selected.item}
          tracks={tracks}
          panels={panels}
          fps={fps}
          pathOf={pathOf}
          onClose={() => setClipNoting(false)}
        />
      ) : null}
      {motionNote?.motion && !frameError ? (
        <MotionNote
          key={motionNote.key}
          motion={motionNote.motion}
          frame={motionNote.from}
          composition={picker.composition}
          momentAt={momentOf}
          still={picker.still}
          onClose={() => setMotionNote(null)}
        />
      ) : null}
    </div>
  )

  const transport = (
    <div ref={transportRef} className="@container/transport shrink-0 border-t bg-background px-4 py-1.5">
      <Transport
        playing={playing}
        rate={rate}
        muted={muted}
        onToggle={toggle}
        onStep={(frames) => seek(store.get() + frames)}
        onStepSeconds={(seconds) => seek(store.get() + Math.round(seconds * fps))}
        onStart={() => seek(0)}
        onEnd={() => seek(durationInFrames - 1)}
        onRate={setRate}
        onMuted={setMuted}
        readout={<FrameReadout store={store} durationInFrames={durationInFrames} fps={fps} />}
        toolsRef={setToolsSlot}
        fullscreen={fullscreen}
      />
    </div>
  )

  return (
    <>
      <EditorBody
        rootRef={rootRef}
        layout={layout}
        stage={stage}
        transport={transport}
        timeline={
          <Timeline
            project={project}
            memoryKey={desk.memoryKey}
            store={store}
            range={desk.range}
            selecting={desk.selecting}
            onSelecting={desk.setSelecting}
            ready
            durationInFrames={durationInFrames}
            fps={fps}
            playing={playing}
            panels={panels}
            tracks={tracks}
            scan={timeline.snapshot}
            mediaOf={mediaOf}
            showAll={showAll}
            rulerRows={rulerRows}
            play={segmentPlay}
            loopRange={loopRange}
            selectedKey={selected?.item.key ?? null}
            segmentKey={desk.segmentKey}
            pickedKeys={pickMatch?.keys ?? null}
            reveal={desk.reveal}
            toolsSlot={toolsSlot}
            onSeek={seek}
            onScrubStart={onScrubStart}
            onScrubEnd={onScrubEnd}
            onPlaySegment={playSegment}
            onPickSegment={desk.pickSegment}
            onNoteSegment={noteSegment}
            onLoopSelection={desk.loopSelection}
            onLoopRange={loopRangeOn}
            onShowAll={setShowAll}
            onSelect={select}
            onMenuSelect={selectFromMenu}
            revealSelected={sheetOpen}
            onContentHeight={noteTimelineContent}
            clipMenu={clipMenu}
          />
        }
        sidePanel={sidePanel}
      >
        <PanelClipMenu tracks={tracks} deps={clipMenu} selected={selected?.item ?? null} />
      </EditorBody>
      <DeskBar
        desk={desk}
        store={store}
        project={project}
        composition={composition.id}
        item={selected?.item ?? null}
        pathOf={pathOf}
        ready
        returnable
        rows={rulerRows}
        tracks={tracks}
        spans={panels}
        fps={fps}
        total={durationInFrames}
      />
      <DeskFinder
        view={finder}
        onClose={() => onFinder(null)}
        onGo={desk.go}
        rows={rulerRows}
        tracks={tracks}
        spans={panels}
        fps={fps}
        total={durationInFrames}
      />
      <ReviewSource
        ready={!timeline.snapshot.scanning && timeline.snapshot.stats !== null}
        composition={picker.composition}
        still={picker.still}
        momentOf={momentOf}
        onJump={(frame) => {
          pausePlayer()
          seek(frame)
        }}
      />
    </>
  )
}
