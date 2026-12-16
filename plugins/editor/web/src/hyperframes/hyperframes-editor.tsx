import { EDITOR_EFFECT_KEY, PLUGIN_OWNER_QUERY } from '@dfs/contracts'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { ScanEye, SquareMousePointer, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { climbAction } from '@/climb/climb-action'
import { menuTarget } from '@/components/page-menu'
import { setCompositionMedia } from '@/editor/composition-media'
import { EditorBody, useEditorLayout } from '@/editor/editor-body'
import { EditorHeader, type HeaderHint } from '@/editor/editor-header'
import { frameKeyOf, rememberOwned } from '@/editor/frame-memory'
import { createFrameStore } from '@/editor/frame-store'
import type { HeaderAction } from '@/editor/header-actions'
import { MomentNote, momentAction } from '@/editor/moment-note'
import {
  FullscreenBar,
  fullscreenBoxClass,
  playerFrameClass,
  previewBlurry,
  usePreviewFullscreen,
} from '@/editor/preview-fullscreen'
import { PREVIEW_MENU, PreviewMenu } from '@/editor/preview-menu'
import { ReviewSource } from '@/editor/review-source'
import { FrameReadout } from '@/editor/scrubber'
import { SidePanel, type SideTab, useSideView } from '@/editor/side-panel'
import { StatusIndicator } from '@/editor/status-indicator'
import { clampFrame, clockSeconds, fitContain } from '@/editor/timecode'
import { PLAYBACK_RATES, Transport } from '@/editor/transport'
import { useElementSize } from '@/editor/use-element-size'
import { useShortcuts } from '@/editor/use-shortcuts'
import { locateHyperframes, useEditorSettings, useFrameCompression, useProjectAssets, useServerEvent } from '@/lib/api'
import { viewOwner } from '@/lib/app-url'
import { readStored, storageKeys, writeStored } from '@/lib/storage'
import {
  pauseLocalCacheDownloads,
  setLocalCacheLengths,
  setLocalCacheLimits,
  setLocalCacheTargets,
  touchLocalCacheFiles,
  wantLocalCacheFiles,
} from '@/local-cache/local-cache'
import { type PickAt, PickOverlay } from '@/pick/pick-overlay'
import {
  encodePublicPath,
  notePublicChange,
  publicVersion,
  setStaticBase,
  usePublicRevision,
} from '@/remotion/static-files'
import { useRenderAction } from '@/renders/render-button'
import { useFileJump } from '@/solo/use-file-jump'
import { type ClipMenuDeps, PanelClipMenu } from '@/timeline/clip-menu'
import { ClipNote } from '@/timeline/clip-note'
import { DeskBar } from '@/timeline/desk-bar'
import { DeskFinder, type FinderView, finderActions } from '@/timeline/desk-finder'
import { canLoop, type LoopRange, rangeLoopAfterSeek } from '@/timeline/loop'
import { MotionNote } from '@/timeline/motion-note'
import { motionLabelMarks } from '@/timeline/motions'
import {
  findSegment,
  momentAt,
  panelJumpTarget,
  type RulerSegment,
  type SegmentPlay,
  segmentPlayAfterSeek,
} from '@/timeline/panels'
import { type PathOf, reselect, type Selected } from '@/timeline/references'
import { SelectionEmpty, SelectionPanel } from '@/timeline/selection-panel'
import { Timeline } from '@/timeline/timeline'
import { isDefaultKind, type TimelineItem, type Track } from '@/timeline/tracks'
import { useNarration } from '@/timeline/use-narration'
import { usePanelSpans, useRulerRows } from '@/timeline/use-panels'
import { useCompositionStarts } from '@/timeline/use-starts'
import { useTimelineDesk } from '@/timeline/use-timeline-desk'
import { useShowAll } from '@/timeline/use-timeline-tracks'
import { useScanProvider } from '@/viewer/use-shared-scan'
import type { HyperframesInfo } from '../../../shared/api'
import { resolutionLabel } from '../../../shared/render-settings'
import { hyperframesEditorCopy } from '../copy/hyperframes/hyperframes-editor'
import { focusCopy } from '../copy/timeline/focus'
import { framePayload } from './frame-cache'
import { type FrameMediaBridge, type FrameMediaUse, type FrameVersions, frameRelOf, frameTargets } from './frame-media'
import { hyperframesPicker } from './frame-picker'
import { type FrameFault, FramePlayer, faultKey } from './frame-player'
import { frameMediaProject } from './frame-project'
import { ProblemList } from './problem-list'
import { blockedUrls, faultProblem, issueProblems, versionNote, visibleFaults } from './problems'
import type { FrameFacts, FrameTimeline } from './timeline-message'
import { useFrameTracks } from './use-frame-tracks'

const MAIN = 'index.html'
const ADDRESS_PARAMS: ReadonlySet<string> = new Set([PLUGIN_OWNER_QUERY, EDITOR_EFFECT_KEY, 'token', 'theme'])
const noDock = () => {}
const framePathOf: PathOf = (src) => src
const isDefaultTrack = (track: Track) => track.kind !== 'narration' && isDefaultKind(track.kind)

function useLocated(slug: string, faults: readonly FrameFault[]) {
  const [located, setLocated] = useState<ReadonlyMap<string, { file: string; line: number }>>(new Map())
  const asked = useRef(new Set<string>())
  useEffect(() => {
    for (const fault of faults) {
      const key = faultKey(fault)
      if (!fault.lines.length || asked.current.has(key)) continue
      asked.current.add(key)
      void locateHyperframes(slug, { lines: fault.lines })
        .catch(() => null)
        .then((found) => {
          if (found) setLocated((current) => new Map(current).set(key, found))
          else asked.current.delete(key)
        })
    }
  }, [slug, faults])
  return located
}

function useFrameMedia(versions: FrameVersions, initialOriginal: boolean, reload: () => void) {
  const [original, setOriginal] = useState(initialOriginal)
  const originalRef = useRef(original)
  const used = useRef(new Set<string>())
  const timelineRels = useRef<string[]>([])
  const reloadRef = useRef(reload)
  reloadRef.current = reload
  const report = useCallback(() => {
    setCompositionMedia([...new Set([...timelineRels.current, ...used.current])].sort())
  }, [])
  const bridge = useMemo<FrameMediaBridge>(
    () => ({
      pauseDownloads: pauseLocalCacheDownloads,
      payload: () => framePayload(versions, originalRef.current),
      used: ({ local, network }: FrameMediaUse) => {
        for (const rel of [...local, ...network]) used.current.add(rel)
        if (!originalRef.current) wantLocalCacheFiles([...local, ...network].map(encodePublicPath))
        touchLocalCacheFiles(local.map(encodePublicPath))
        report()
      },
    }),
    [versions, report],
  )
  useEffect(() => setCompositionMedia([]), [])
  const noteTimeline = useCallback(
    (timeline: FrameTimeline, page: string, playhead: () => number) => {
      const targets = frameTargets(timeline, page, window.location.origin)
      timelineRels.current = timeline.clips
        .map((clip) => frameRelOf(clip.assetUrl, page, window.location.origin))
        .filter((rel): rel is string => rel !== null)
      setLocalCacheTargets(targets, playhead, true)
      report()
    },
    [report],
  )
  const toggleOriginal = useCallback(() => {
    originalRef.current = !originalRef.current
    setOriginal(originalRef.current)
    reloadRef.current()
  }, [])
  return { bridge, original, toggleOriginal, noteTimeline }
}

export function HyperframesEditor({
  slug,
  project,
  page,
  versions,
  initialOriginal,
}: {
  slug: string
  project: HyperframesInfo
  page: string
  versions: FrameVersions
  initialOriginal: boolean
}) {
  const copy = useCopy(hyperframesEditorCopy)
  const words = useCopy(focusCopy)
  const [finder, setFinder] = useState<FinderView | null>(null)

  const frameKey = frameKeyOf(project.id, MAIN, viewOwner())
  const [store] = useState(() => createFrameStore(Math.max(0, Math.round(Number(readStored(frameKey) ?? 0)) || 0)))
  const [timeline, setTimeline] = useState<FrameTimeline | null>(null)
  const [facts, setFacts] = useState<FrameFacts | null>(null)
  const [faults, setFaults] = useState<readonly FrameFault[]>([])
  const [dismissed, setDismissed] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [buffering, setBuffering] = useState(false)
  const [waiting, setWaiting] = useState(true)
  const [rate, setRate] = useState(1)
  const [muted, setMuted] = useState(() => readStored(storageKeys.muted) === '1')
  const playerRef = useRef<FramePlayer | null>(null)
  const resumeAfterScrub = useRef(false)
  const initialMuted = useRef(muted)
  const version = useRef(0)
  const [reloads, setReloads] = useState(0)
  const pageRef = useRef(page)
  const reload = useCallback(() => {
    version.current += 1
    setReloads(version.current)
    playerRef.current?.load(`${pageRef.current}?v=${version.current}`)
  }, [])
  const [picking, setPickingState] = useState(false)
  const [noting, setNotingState] = useState(false)
  const [clipNoting, setClipNoting] = useState(false)
  const [motionNote, setMotionNote] = useState<RulerSegment | null>(null)
  const [pickAt, setPickAt] = useState<PickAt | null>(null)
  const setPicking = useCallback((next: boolean) => {
    setPickingState(next)
    if (next) {
      setNotingState(false)
      setClipNoting(false)
      setMotionNote(null)
    }
  }, [])
  const setNoting = useCallback((next: boolean) => {
    setNotingState(next)
    if (next) {
      setPickingState(false)
      setClipNoting(false)
      setMotionNote(null)
      playerRef.current?.pause()
    }
  }, [])
  const media = useFrameMedia(versions, initialOriginal, reload)
  const { bridge, noteTimeline } = media
  const mediaProject = useMemo(
    () => frameMediaProject(slug, { id: project.id, dir: project.dir, repoDir: project.repoDir }),
    [slug, project.id, project.dir, project.repoDir],
  )
  useEffect(() => setStaticBase(mediaProject, media.original), [mediaProject, media.original])
  useServerEvent('public', (event) => {
    notePublicChange(event.files, event.sourceChanged)
  })
  const frameCompression = useFrameCompression(project.dir)
  const compression = project.effect ? null : frameCompression
  const settings = useEditorSettings()
  useEffect(() => setLocalCacheLimits(settings), [settings])

  const fps = timeline?.fps ?? 30
  const width = timeline?.width ?? 0
  const height = timeline?.height ?? 0
  const durationInFrames = timeline?.durationInFrames ?? 1
  const { tracks, lookup: lengthOf } = useFrameTracks(slug, project.dir, page, timeline, facts)
  useEffect(() => setLocalCacheLengths(lengthOf), [lengthOf])
  const panels = usePanelSpans(tracks.panels)
  const { showAll, setShowAll, expand } = useShowAll()
  const shownTracks = useMemo(() => (showAll ? tracks.all : tracks.all.filter(isDefaultTrack)), [tracks.all, showAll])
  const publicRevision = usePublicRevision()
  const mediaOf = useCallback(
    (src: string | null) => {
      const version = src && publicRevision ? publicVersion(src) : null
      return src ? { path: encodePublicPath(src), version: version === null ? null : String(version) } : null
    },
    [publicRevision],
  )
  const lanes = useNarration(mediaProject, shownTracks, framePathOf, fps)
  const sharedScan = useMemo(
    () =>
      timeline
        ? {
            compositionId: MAIN,
            fps: timeline.fps,
            durationInFrames: timeline.durationInFrames,
            elements: [],
            frame: { tracks: tracks.tracks, panels },
          }
        : null,
    [timeline, tracks.tracks, panels],
  )
  useScanProvider(project.id, viewOwner(), { scan: sharedScan, done: sharedScan, scanning: false, active: true })
  const panelsRef = useRef(panels)
  panelsRef.current = panels
  const momentOf = useCallback((frame: number) => momentAt(panelsRef.current, frame, fps), [fps])
  const marks = useMemo(
    () => motionLabelMarks(facts?.markers ?? [], fps, durationInFrames),
    [facts, fps, durationInFrames],
  )
  const rulerRows = useRulerRows(panels, marks)
  const rulerRowsRef = useRef(rulerRows)
  rulerRowsRef.current = rulerRows
  const [segmentPlayState, setSegmentPlay] = useState<SegmentPlay | null>(null)
  const playedSegment = findSegment(rulerRows, segmentPlayState?.key ?? null)
  const segmentPlay = playedSegment && canLoop(playedSegment) ? segmentPlayState : null
  const [loopRange, setLoopRange] = useState<LoopRange | null>(null)
  const loopRangeRef = useRef(loopRange)
  loopRangeRef.current = loopRange
  const range = loopRange
    ? { from: loopRange.from, to: loopRange.to, loop: true }
    : segmentPlay && playedSegment
      ? { from: playedSegment.from, to: playedSegment.to, loop: segmentPlay.loop }
      : null
  const playRef = useRef(segmentPlay)
  playRef.current = segmentPlay
  const rangeRef = useRef(range)
  rangeRef.current = range
  const siteAssets = useProjectAssets()
  const projectAssets = project.effect ? null : siteAssets
  const renderTarget = useMemo(() => ({ engine: 'hyperframes' as const, dir: project.dir }), [project.dir])
  const renderCompositions = useMemo(
    () => (timeline ? [{ id: MAIN, width, height, fps, durationInFrames }] : []),
    [timeline, width, height, fps, durationInFrames],
  )
  const renderAction = useRenderAction(renderTarget, renderCompositions)

  const attach = useCallback(
    (host: HTMLDivElement | null) => {
      playerRef.current?.destroy()
      playerRef.current = null
      if (!host) return
      const player = new FramePlayer(
        host,
        {
          onTimeline: (next) => {
            setTimeline(next)
            store.set(clampFrame(player.frame, next.durationInFrames))
            noteTimeline(next, pageRef.current, store.get)
          },
          onFacts: setFacts,
          onFrame: store.set,
          onPlaying: setPlaying,
          onEnded: () => {
            const once = rangeRef.current && !rangeRef.current.loop ? rangeRef.current : null
            if (once) setSegmentPlay(null)
            const start = once?.from ?? 0
            store.set(start)
            player.seek(start)
          },
          onFaults: (next, fresh) => {
            setFaults(next)
            if (fresh) setDismissed(false)
          },
          onWaiting: setWaiting,
          onBuffering: setBuffering,
        },
        { frame: store.get(), muted: initialMuted.current, media: bridge },
      )
      playerRef.current = player
      player.setRange(rangeRef.current)
      player.load(pageRef.current)
    },
    [store, bridge, noteTimeline],
  )

  useEffect(() => {
    if (pageRef.current === page) return
    pageRef.current = page
    playerRef.current?.load(page)
  }, [page])

  useServerEvent('hyperframes', (event) => {
    if (event.dir !== project.dir) return
    setDismissed(false)
    reload()
  })

  useEffect(() => playerRef.current?.setMuted(muted), [muted])
  useEffect(() => playerRef.current?.setRate(rate), [rate])
  const rangeFrom = range?.from ?? null
  const rangeTo = range?.to ?? null
  const rangeLoop = range?.loop ?? false
  useEffect(() => {
    playerRef.current?.setRange(
      rangeFrom === null || rangeTo === null ? null : { from: rangeFrom, to: rangeTo, loop: rangeLoop },
    )
  }, [rangeFrom, rangeTo, rangeLoop])
  useEffect(() => {
    const save = () => {
      writeStored(frameKey, String(playerRef.current?.frame ?? store.get()))
      if (viewOwner()) rememberOwned(localStorage, frameKey)
    }
    const timer = setInterval(save, 1000)
    window.addEventListener('pagehide', save)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pagehide', save)
    }
  }, [frameKey, store])

  const seek = useCallback(
    (frame: number) => {
      const next = clampFrame(frame, durationInFrames)
      store.set(next)
      playerRef.current?.seek(next)
      if (loopRangeRef.current) {
        if (!rangeLoopAfterSeek(loopRangeRef.current, next)) setLoopRange(null)
        return
      }
      const current = playRef.current
      const kept = segmentPlayAfterSeek(rulerRowsRef.current, current, next)
      if (kept !== current) setSegmentPlay(kept)
    },
    [store, durationInFrames],
  )
  const playSegment = useCallback(
    (segment: RulerSegment | null, loop: boolean, gesture?: unknown) => {
      loopRangeRef.current = null
      setLoopRange(null)
      const next = segment ? { key: segment.key, loop } : null
      playRef.current = next
      setSegmentPlay(next)
      if (!segment) return
      const nextRange = { from: segment.from, to: segment.to, loop }
      if (!loop || store.get() < segment.from || store.get() >= segment.to) seek(segment.from)
      rangeRef.current = nextRange
      playerRef.current?.setRange(nextRange)
      if (gesture) playerRef.current?.play()
    },
    [seek, store],
  )
  const loopRangeOn = useCallback(
    (next: LoopRange | null) => {
      playRef.current = null
      setSegmentPlay(null)
      loopRangeRef.current = next
      setLoopRange(next)
      if (!next) return
      const nextRange = { from: next.from, to: next.to, loop: true }
      rangeRef.current = nextRange
      playerRef.current?.setRange(nextRange)
      if (store.get() < next.from || store.get() >= next.to) seek(next.from)
    },
    [seek, store],
  )
  const playFrom = useCallback(
    (frame: number) => {
      seek(frame)
      playerRef.current?.play()
    },
    [seek],
  )
  const toggle = useCallback(() => {
    const player = playerRef.current
    if (!player) return
    if (player.isPlaying()) player.pause()
    else player.play()
  }, [])
  const { fullscreen, idle, stageClick } = usePreviewFullscreen(toggle, picking)
  const changeRate = useCallback((direction: 1 | -1) => {
    setRate((current) => PLAYBACK_RATES[PLAYBACK_RATES.indexOf(current) + direction] ?? current)
  }, [])
  const changeMuted = useCallback((next: boolean) => {
    setMuted(next)
    writeStored(storageKeys.muted, next ? '1' : '0')
  }, [])
  const onScrubStart = useCallback(() => {
    resumeAfterScrub.current = playerRef.current?.isPlaying() ?? false
    if (resumeAfterScrub.current) playerRef.current?.pause()
  }, [])
  const onScrubEnd = useCallback(() => {
    if (resumeAfterScrub.current) playerRef.current?.play()
    resumeAfterScrub.current = false
  }, [])
  const jumpPanel = (direction: 1 | -1) => {
    const target = panelJumpTarget(panels, store.get(), fps, direction)
    if (target !== null) seek(target)
  }
  useShortcuts({
    toggle,
    step: (frames) => seek(store.get() + frames),
    stepSeconds: (seconds) => seek(store.get() + Math.round(seconds * fps)),
    toStart: () => seek(0),
    toEnd: () => seek(durationInFrames - 1),
    faster: () => changeRate(1),
    slower: () => changeRate(-1),
    previousPanel: () => jumpPanel(-1),
    nextPanel: () => jumpPanel(1),
  })

  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const picker = useMemo(
    () =>
      hyperframesPicker(
        slug,
        { id: MAIN, width: width || 1, height: height || 1, fps, durationInFrames },
        {
          pick: (mode, x, y) => playerRef.current?.pick(mode, x, y) ?? Promise.resolve(null),
          frame: () => frameRef.current,
        },
      ),
    [slug, width, height, fps, durationInFrames],
  )
  const pausePlayer = useCallback(() => playerRef.current?.pause(), [])
  const stopPicking = useCallback(() => setPicking(false), [setPicking])

  const side = useSideView()
  const { show: showSide, close: closeSide } = side
  const [selected, setSelected] = useState<Selected | null>(null)
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  useEffect(() => {
    const current = selectedRef.current
    if (!current) return
    const next = reselect(lanes, current)
    if (!next) setSelected(null)
    else if (next.item !== current.item) setSelected(next)
  }, [lanes])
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
  const closePanel = useCallback(() => {
    setSelected(null)
    selectedRef.current = null
    closeSide()
  }, [closeSide])
  const revealJumpNote = useCallback(() => {
    setSelected(null)
    showSide('selection')
  }, [showSide])
  const fileJumpNote = useFileJump({
    project: mediaProject,
    tracks: lanes,
    pathOf: framePathOf,
    waiting: timeline === null,
    ignored: ADDRESS_PARAMS,
    expand,
    select,
    reveal: revealJumpNote,
  })
  useEffect(() => {
    if (!selected || selected.item.kind === 'image') setClipNoting(false)
  }, [selected])
  const clipNote = useCallback(
    (item: TimelineItem, open: boolean) => {
      if (open) {
        selectFromMenu({ kind: 'reference', item })
        setPickingState(false)
        setNotingState(false)
        setMotionNote(null)
      }
      setClipNoting(open)
    },
    [selectFromMenu],
  )
  const noteSegment = useCallback(
    (segment: RulerSegment) => {
      if (!segment.motion) return
      setPickingState(false)
      setNotingState(false)
      setClipNoting(false)
      seek(segment.from)
      setMotionNote(segment)
    },
    [seek],
  )
  const assistant = useCallback((item: TimelineItem) => clipNote(item, true), [clipNote])
  const clipMenu = useMemo<ClipMenuDeps>(
    () => ({
      project: mediaProject,
      pathOf: framePathOf,
      loopRange,
      onLoopRange: loopRangeOn,
      onPlayFrom: playFrom,
      onAssistant: assistant,
    }),
    [mediaProject, loopRange, loopRangeOn, playFrom, assistant],
  )
  const boxRef = useRef<HTMLDivElement | null>(null)
  const attachBox = useCallback(
    (element: HTMLDivElement | null) => {
      boxRef.current = element
      fullscreen.ref(element)
    },
    [fullscreen.ref],
  )
  const transportRef = useRef<HTMLDivElement>(null)
  const rootSize = useElementSize(rootRef)
  const boxSize = useElementSize(boxRef)
  const transportSize = useElementSize(transportRef)
  const [content, setContent] = useState<number | null>(null)
  const fitted = fitContain(boxSize.width, boxSize.height, width || 16, height || 9)
  const panelOpen = side.side === 'selection'
  menuSelectsQuietly.current = !panelOpen
  const starts = useCompositionStarts(timeline, facts)
  const restore = useCallback(
    (next: Selected | null, panel: boolean) => {
      dropSegment.current()
      setSelected(next)
      if (panel) showSide('selection')
    },
    [showSide],
  )
  const desk = useTimelineDesk({
    project: mediaProject,
    compositionId: MAIN,
    composition: null,
    store,
    fps,
    total: durationInFrames,
    ready: timeline !== null,
    settled: timeline !== null && facts !== null,
    spans: panels,
    rows: rulerRows,
    tracks: lanes,
    starts,
    pathOf: framePathOf,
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
    timelineContent: content,
  })

  const located = useLocated(slug, faults)
  const shown = visibleFaults(faults, project.issues)
  const problems = [
    ...issueProblems(project.issues),
    ...shown.map((fault) => faultProblem(fault, page, located.get(faultKey(fault)) ?? null)),
  ].filter((problem, index, all) => all.findIndex(({ key }) => key === problem.key) === index)
  const blocked = blockedUrls(faults)
  const hints: HeaderHint[] = []
  const note = versionNote(project.versions)
  if (note)
    hints.push({
      key: 'version',
      text: note,
      title: copy.versionMismatch(note),
      testId: 'version-chip',
    })
  if (blocked.length)
    hints.push({
      key: 'blocked',
      text: copy.blocked(blocked.length),
      title: copy.blockedBody(blocked.join('\n')),
      testId: 'blocked-chip',
    })

  const actions: HeaderAction[] = timeline ? finderActions(words, setFinder) : []
  if (compression && compression.total > 0)
    actions.push({
      kind: 'toggle',
      id: 'original',
      rank: 6,
      icon: <ScanEye />,
      label: media.original ? copy.viewingSource : copy.viewSource,
      menuLabel: copy.viewSource,
      trail: media.original ? <X /> : null,
      hint: media.original ? copy.viewingSource : copy.viewSource,
      ariaLabel: copy.viewSource,
      testId: 'original-toggle',
      pressed: media.original,
      onPressedChange: media.toggleOriginal,
    })
  if (timeline) {
    actions.push({
      kind: 'toggle',
      id: 'pick',
      rank: 1,
      icon: <SquareMousePointer />,
      label: copy.select,
      hint: picking ? copy.exitSelect : copy.select,
      ariaLabel: copy.select,
      testId: 'pick-toggle',
      pressed: picking,
      onPressedChange: setPicking,
    })
    actions.push(momentAction(noting, setNoting))
  }
  if (!project.effect) {
    if (renderAction.action) actions.push(renderAction.action)
    actions.push(climbAction())
  }

  const sideTabs: SideTab[] = [
    {
      id: 'selection',
      label: copy.segment,
      content: selected ? (
        <SelectionPanel
          project={mediaProject}
          selected={selected}
          tracks={lanes}
          panels={panels}
          fps={fps}
          pathOf={framePathOf}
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
    },
  ]
  const sidePanel = (
    <SidePanel
      tabs={sideTabs}
      active={side.side}
      mode={layout.panelMode}
      width={layout.panelWidth}
      onActive={showSide}
      onClose={closePanel}
    />
  )

  return (
    <div className="flex h-view flex-col">
      <EditorHeader
        project={project}
        composition={null}
        status={(level) => (
          <>
            {timeline && level !== 'icon' ? (
              <span
                className="min-w-0 shrink-[200] truncate text-muted-foreground text-sm tabular-nums"
                title={`${width}×${height} · ${Number(fps.toFixed(3))} fps · ${clockSeconds(durationInFrames / fps)}`}
                data-testid="frame-meta"
              >
                {copy.frameShape(
                  width === height ? 'square' : width < height ? 'portrait' : 'landscape',
                  resolutionLabel(Math.min(width, height)),
                )}
              </span>
            ) : null}
            <StatusIndicator level={level} assets={projectAssets} typecheck={null} compression={compression} />
          </>
        )}
        hints={hints}
        actions={actions}
      />
      {renderAction.dialog}
      <EditorBody
        rootRef={rootRef}
        layout={layout}
        stage={
          <div ref={stageRef} className="relative min-h-0 flex-1 bg-muted">
            <div
              ref={attachBox}
              className={cn('absolute flex items-center justify-center', fullscreenBoxClass(fullscreen.active, idle))}
              style={{ inset: fullscreen.active ? 0 : layout.padding }}
              data-fullscreen={fullscreen.active || undefined}
              data-testid="preview-box"
            >
              <div
                ref={frameRef}
                className={playerFrameClass(fullscreen.active)}
                style={{ width: fitted.width, height: fitted.height }}
                data-testid="player-frame"
                {...menuTarget(PREVIEW_MENU)}
              >
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={playing ? copy.pause : copy.play}
                  className="absolute inset-0 z-[2] cursor-default outline-none"
                  onClick={stageClick}
                  data-testid="stage-toggle"
                />
                <div ref={attach} className="absolute -inset-px" data-testid="frame-host" />
                {buffering ? (
                  <div
                    role="status"
                    className="pointer-events-none absolute inset-x-0 bottom-3 z-[1] flex justify-center"
                  >
                    <span className="flex items-center gap-2 rounded-md bg-black/75 px-2 py-1 text-white text-xs">
                      <Spinner className="size-3.5" />
                      {copy.buffering}
                    </span>
                  </div>
                ) : null}
                {waiting ? (
                  <div className="absolute inset-0 z-[1] flex items-center justify-center gap-2 bg-black text-neutral-400 text-xs">
                    <Spinner className="size-3.5" />
                    {copy.loading}
                  </div>
                ) : null}
              </div>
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
                  tracks={lanes}
                  readout={<FrameReadout store={store} durationInFrames={durationInFrames} fps={fps} />}
                  original={
                    compression && compression.total > 0
                      ? {
                          original: media.original,
                          onToggle: media.toggleOriginal,
                          blurry: previewBlurry({
                            active: fullscreen.active,
                            original: media.original,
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
                  onMuted={changeMuted}
                />
              ) : null}
            </div>
            {dismissed ? null : <ProblemList problems={problems} onDismiss={() => setDismissed(true)} />}
            <PickOverlay
              active={picking && timeline !== null}
              stageRef={stageRef}
              frameRef={frameRef}
              picker={picker}
              store={store}
              dock={null}
              onDockChange={noDock}
              onPause={pausePlayer}
              moment={momentOf}
              onExit={stopPicking}
              pickAt={pickAt}
              refreshKey={reloads}
            />
            <PreviewMenu
              enabled={!picking && !fullscreen.active}
              playing={playing}
              fps={fps}
              frame={store.get}
              pickBlocker={timeline ? null : copy.notLoaded}
              onPick={(point) => {
                setPickAt({ point, nonce: performance.now() })
                setPicking(true)
              }}
              momentBlocker={timeline ? null : copy.notLoaded}
              onMoment={() => setNoting(true)}
              onToggle={toggle}
            />
            {noting && timeline ? (
              <MomentNote
                store={store}
                composition={picker.composition}
                momentAt={momentOf}
                still={picker.still}
                onClose={() => setNoting(false)}
              />
            ) : null}
            {clipNoting && selected && selected.item.kind !== 'image' ? (
              <ClipNote
                composition={picker.composition}
                project={mediaProject}
                item={selected.item}
                tracks={lanes}
                panels={panels}
                fps={fps}
                pathOf={framePathOf}
                onClose={() => setClipNoting(false)}
              />
            ) : null}
            {motionNote?.motion && timeline ? (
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
        }
        transport={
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
              onMuted={changeMuted}
              readout={<FrameReadout store={store} durationInFrames={durationInFrames} fps={fps} />}
              toolsRef={setToolsSlot}
              fullscreen={fullscreen}
            />
          </div>
        }
        timeline={
          <Timeline
            project={mediaProject}
            memoryKey={desk.memoryKey}
            store={store}
            range={desk.range}
            selecting={desk.selecting}
            onSelecting={desk.setSelecting}
            durationInFrames={durationInFrames}
            ready={timeline !== null}
            fps={fps}
            playing={playing}
            panels={panels}
            rulerRows={rulerRows}
            tracks={lanes}
            mediaOf={mediaOf}
            showAll={showAll}
            play={segmentPlay}
            loopRange={loopRange}
            selectedKey={selected?.item.key ?? null}
            segmentKey={desk.segmentKey}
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
            revealSelected={layout.sheetOpen}
            onContentHeight={setContent}
            clipMenu={clipMenu}
          />
        }
        sidePanel={sidePanel}
      >
        <PanelClipMenu tracks={lanes} deps={clipMenu} selected={selected?.item ?? null} />
      </EditorBody>
      <DeskBar
        desk={desk}
        store={store}
        project={mediaProject}
        composition={null}
        item={selected?.item ?? null}
        pathOf={framePathOf}
        ready={timeline !== null}
        returnable={!project.effect}
        rows={rulerRows}
        tracks={lanes}
        spans={panels}
        fps={fps}
        total={durationInFrames}
      />
      <DeskFinder
        view={finder}
        onClose={() => setFinder(null)}
        onGo={desk.go}
        rows={rulerRows}
        tracks={lanes}
        spans={panels}
        fps={fps}
        total={durationInFrames}
      />
      <ReviewSource
        ready={timeline !== null && facts !== null}
        composition={picker.composition}
        still={picker.still}
        momentOf={momentOf}
        onJump={(frame) => {
          pausePlayer()
          seek(frame)
        }}
      />
    </div>
  )
}
