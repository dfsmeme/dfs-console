import { EDITOR_EFFECT_KEY, PLUGIN_OWNER_QUERY } from '@dfs/contracts'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Film, Layers2, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { climbAction } from '@/climb/climb-action'
import { menuTarget } from '@/components/page-menu'
import { AddMedia } from '@/edit/add-media'
import { onlyLayers } from '@/edit/edit-store'
import { addMedia } from '@/edit/layer-actions'
import { LayerBox } from '@/edit/layer-box'
import { LayerPanel } from '@/edit/layer-panel'
import { LayerTimeline } from '@/edit/layer-timeline'
import { RoughCut } from '@/edit/rough-cut'
import { useEdit } from '@/edit/use-edit'
import { setCompositionMedia } from '@/editor/composition-media'
import { EditorBody, useEditorLayout } from '@/editor/editor-body'
import { EditorHeader } from '@/editor/editor-header'
import { useFrameStore } from '@/editor/frame-store'
import type { HeaderHint } from '@/editor/header-actions'
import { MomentNote } from '@/editor/moment-note'
import { type PlaybackRange, usePlayback } from '@/editor/playback'
import {
  FullscreenBar,
  fullscreenBoxClass,
  playerFrameClass,
  previewBlurry,
  usePreviewFullscreen,
} from '@/editor/preview-fullscreen'
import { PREVIEW_MENU, PreviewMenu } from '@/editor/preview-menu'
import { ReviewSource } from '@/editor/review-source'
import { SidePanel, type SideTab, useSideView } from '@/editor/side-panel'
import { StatusIndicator } from '@/editor/status-indicator'
import { clampFrame, clockSeconds, fitContain } from '@/editor/timecode'
import { Transport, useTransport } from '@/editor/transport'
import { useElementSize } from '@/editor/use-element-size'
import { usePreviewTools } from '@/editor/use-preview-tools'
import { useJianyingAction } from '@/jianying/export-action'
import { locateHyperframes, useEditorSettings, useFrameCompression, useProjectAssets, useServerEvent } from '@/lib/api'
import { viewOwner } from '@/lib/app-url'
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
import { DeskFinder } from '@/timeline/desk-finder'
import { MotionNote } from '@/timeline/motion-note'
import { motionLabelMarks } from '@/timeline/motions'
import { momentAt, type RulerSegment } from '@/timeline/panels'
import type { PathOf } from '@/timeline/references'
import { SelectionEmpty, SelectionPanel } from '@/timeline/selection-panel'
import { Timeline } from '@/timeline/timeline'
import type { TimelineTool } from '@/timeline/timeline-tools'
import { isDefaultKind, type TimelineItem, type Track } from '@/timeline/tracks'
import { useClipSelection } from '@/timeline/use-clip-selection'
import { useNarration } from '@/timeline/use-narration'
import { usePanelSpans, useRulerRows } from '@/timeline/use-panels'
import { useCompositionStarts } from '@/timeline/use-starts'
import { useTimelineDesk } from '@/timeline/use-timeline-desk'
import { useShowAll } from '@/timeline/use-timeline-tracks'
import { useScanProvider } from '@/viewer/use-shared-scan'
import type { HyperframesInfo } from '../../../shared/api'
import { resolutionLabel } from '../../../shared/render-settings'
import { layersCopy } from '../copy/edit/layers'
import { hyperframesEditorCopy } from '../copy/hyperframes/hyperframes-editor'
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
  onReviewDependencies,
}: {
  slug: string
  project: HyperframesInfo
  page: string
  versions: FrameVersions
  initialOriginal: boolean
  onReviewDependencies: () => void
}) {
  const copy = useCopy(hyperframesEditorCopy)
  const layerCopy = useCopy(layersCopy)
  const store = useFrameStore(project.id, MAIN)
  const [timeline, setTimeline] = useState<FrameTimeline | null>(null)
  const [facts, setFacts] = useState<FrameFacts | null>(null)
  const [faults, setFaults] = useState<readonly FrameFault[]>([])
  const [dismissed, setDismissed] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [buffering, setBuffering] = useState(false)
  const [waiting, setWaiting] = useState(true)
  const playerRef = useRef<FramePlayer | null>(null)
  const version = useRef(0)
  const [reloads, setReloads] = useState(0)
  const pageRef = useRef(page)
  const reload = useCallback(() => {
    version.current += 1
    setReloads(version.current)
    playerRef.current?.load(`${pageRef.current}?v=${version.current}`, project.engine)
  }, [project.engine])
  const layered = project.engine === 'web' && !project.effect
  const edit = useEdit(slug, layered, (doc) => playerRef.current?.setLayers(doc))
  const [timelineView, setTimelineView] = useState<'layers' | 'code' | null>(null)
  const [addingMedia, setAddingMedia] = useState(false)
  const [roughNotes, setRoughNotes] = useState<readonly string[]>([])
  const showLayers =
    layered &&
    (timelineView === 'layers' ||
      (timelineView === null && (edit.state.phase === 'broken' || edit.state.doc.layers.length > 0)))
  const [clipNoting, setClipNoting] = useState(false)
  const [motionNote, setMotionNote] = useState<RulerSegment | null>(null)
  const [pickAt, setPickAt] = useState<PickAt | null>(null)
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
  const setRange = useCallback((range: PlaybackRange | null) => playerRef.current?.setRange(range), [])
  const {
    rate,
    setRate,
    muted,
    changeMuted,
    loopRange,
    loopRangeOn,
    segmentPlay,
    playSegment,
    range,
    ended,
    seek,
    playFrom,
    toggle,
    pausePlayer,
    onScrubStart,
    onScrubEnd,
  } = usePlayback({
    store,
    durationInFrames,
    rows: rulerRows,
    player: () => playerRef.current,
    seekTo: (frame) => playerRef.current?.seek(frame),
    setRange,
  })
  const { actions, finder, setFinder, picking, setPicking, noting, setNoting } = usePreviewTools(
    timeline !== null,
    media.original,
    compression && compression.total > 0 ? media.toggleOriginal : undefined,
  )
  useEffect(() => {
    if (noting) pausePlayer()
    if (noting || picking) {
      setClipNoting(false)
      setMotionNote(null)
    }
  }, [noting, picking, pausePlayer])
  const initialMuted = useRef(muted)
  const rangeRef = useRef(range)
  rangeRef.current = range
  const siteAssets = useProjectAssets()
  const projectAssets = project.effect ? null : siteAssets
  const renderTarget = useMemo(() => ({ engine: project.engine, dir: project.dir }), [project.engine, project.dir])
  const renderCompositions = useMemo(
    () => (timeline ? [{ id: MAIN, width, height, fps, durationInFrames }] : []),
    [timeline, width, height, fps, durationInFrames],
  )
  const renderAction = useRenderAction(renderTarget, renderCompositions)
  const hasLayers = edit.state.phase === 'ready' && edit.state.doc.layers.some((layer) => !layer.hidden)
  const jianyingAction = useJianyingAction(layered, hasLayers)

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
            const start = ended()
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
      player.load(pageRef.current, project.engine)
    },
    [store, bridge, noteTimeline, ended, project.engine],
  )

  useEffect(() => {
    if (pageRef.current === page) return
    pageRef.current = page
    playerRef.current?.load(page, project.engine)
  }, [page, project.engine])

  useServerEvent('hyperframes', (event) => {
    if (event.dir !== project.dir) return
    if (layered) void edit.store.refresh()
    if (layered && edit.state.phase === 'ready' && onlyLayers(event.files)) return
    setDismissed(false)
    reload()
  })

  useEffect(() => playerRef.current?.setMuted(muted), [muted])
  useEffect(() => playerRef.current?.setRate(rate), [rate])
  const { fullscreen, idle, stageClick } = usePreviewFullscreen(toggle, picking)
  const navigation = useTransport({ store, fps, durationInFrames, panels, seek, toggle, setRate })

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
  const stopPicking = useCallback(() => setPicking(false), [setPicking])

  const side = useSideView()
  const panelOpen = side.side === 'selection'
  const layerLength = useCallback((src: string) => lengthOf(encodePublicPath(src)) ?? null, [lengthOf])
  const { selected, select, selectFromMenu, restore, dropSegment, closePanel, revealJumpNote } = useClipSelection(
    lanes,
    side,
    panelOpen,
  )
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
        setPicking(false)
        setNoting(false)
        setMotionNote(null)
      }
      setClipNoting(open)
    },
    [selectFromMenu, setPicking, setNoting],
  )
  const noteSegment = useCallback(
    (segment: RulerSegment) => {
      if (!segment.motion) return
      setPicking(false)
      setNoting(false)
      setClipNoting(false)
      seek(segment.from)
      setMotionNote(segment)
    },
    [seek, setPicking, setNoting],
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
  const starts = useCompositionStarts(timeline, facts)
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
    panelOpen: side.side === (showLayers ? 'layer' : 'selection'),
    timelineContent: content,
  })

  const located = useLocated(slug, faults)
  const shown = visibleFaults(faults, project.issues, page)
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

  if (dismissed && problems.length > 0)
    actions.push({
      kind: 'button',
      id: 'problems',
      rank: 0,
      icon: <TriangleAlert className="text-destructive-foreground" />,
      label: copy.problems(problems.length),
      hint: copy.problems(problems.length),
      ariaLabel: copy.problems(problems.length),
      testId: 'show-problems',
      onClick: () => setDismissed(false),
    })
  if (!project.effect) {
    if (renderAction.action) actions.push(renderAction.action)
    if (jianyingAction.action) actions.push(jianyingAction.action)
    actions.push(climbAction())
  }

  const viewTool: TimelineTool = {
    id: 'timeline-view',
    icon: showLayers ? <Film /> : <Layers2 />,
    label: showLayers ? layerCopy.showCode : layerCopy.showLayers,
    hint: showLayers ? layerCopy.showCodeHint : layerCopy.showLayersHint,
    labeled: true,
    rank: 0,
    onClick: () => {
      setTimelineView(showLayers ? 'code' : 'layers')
      side.close()
    },
  }
  const addMediaFile = (src: string) => {
    setAddingMedia(false)
    addMedia(edit, src, store.get() / fps).then(
      () => side.show('layer'),
      (error: Error) => toastManager.add({ title: layerCopy.addFailed, description: error.message, type: 'error' }),
    )
  }
  const selectedLayer = edit.selected
  const layerTab: SideTab = {
    id: 'layer',
    label: layerCopy.tab,
    content: (
      <LayerPanel
        edit={edit}
        canvas={{ width, height }}
        filmSeconds={durationInFrames / fps}
        notes={roughNotes}
        lengthOf={layerLength}
      />
    ),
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
      tabs={showLayers ? [layerTab] : sideTabs}
      active={side.side}
      mode={layout.panelMode}
      width={layout.panelWidth}
      onActive={side.show}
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
            {timeline ? (
              <span
                className={cn(
                  'shrink-0 whitespace-nowrap text-muted-foreground text-sm tabular-nums',
                  level !== 'full' && 'invisible absolute',
                )}
                data-fit="frame-meta"
                title={`${width}×${height} · ${Number(fps.toFixed(3))} fps · ${clockSeconds(durationInFrames / fps)}`}
                data-testid="frame-meta"
              >
                {copy.frameShape(
                  width === height ? 'square' : width < height ? 'portrait' : 'landscape',
                  resolutionLabel(Math.min(width, height)),
                )}
              </span>
            ) : null}
            <StatusIndicator
              level={level}
              assets={projectAssets}
              typecheck={null}
              compression={compression}
              faulty={problems.length > 0}
            />
          </>
        )}
        hints={hints}
        actions={actions}
      />
      {renderAction.dialog}
      {jianyingAction.dialog}
      {layered ? (
        <AddMedia
          open={addingMedia}
          assets={projectAssets}
          onPick={addMediaFile}
          onClose={() => setAddingMedia(false)}
        />
      ) : null}
      <EditorBody
        rootRef={rootRef}
        layout={layout}
        stage={
          <div ref={stageRef} className="relative min-h-0 min-w-0 flex-1 bg-muted/70">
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
                {showLayers &&
                selectedLayer &&
                selectedLayer.kind !== 'audio' &&
                !playing &&
                !picking &&
                !fullscreen.active ? (
                  <LayerBox
                    edit={edit}
                    layer={selectedLayer}
                    canvas={{ width, height }}
                    scale={width ? fitted.width / width : 0}
                    fps={fps}
                    store={store}
                  />
                ) : null}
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
                  onStep={navigation.step}
                  onSeek={seek}
                  onScrubStart={onScrubStart}
                  onScrubEnd={onScrubEnd}
                  onRate={setRate}
                  onMuted={changeMuted}
                />
              ) : null}
            </div>
            {dismissed ? null : (
              <ProblemList
                problems={problems}
                onReview={project.dependencies ? onReviewDependencies : undefined}
                onDismiss={() => setDismissed(true)}
              />
            )}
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
          <Transport
            ref={transportRef}
            navigation={navigation}
            store={store}
            fps={fps}
            durationInFrames={durationInFrames}
            playing={playing}
            rate={rate}
            muted={muted}
            onToggle={toggle}
            onRate={setRate}
            onMuted={changeMuted}
            toolsRef={setToolsSlot}
            fullscreen={fullscreen}
          />
        }
        timeline={
          showLayers ? (
            <LayerTimeline
              edit={edit}
              store={store}
              fps={fps}
              total={durationInFrames}
              playing={playing}
              toolsSlot={toolsSlot}
              viewTool={viewTool}
              lengthOf={layerLength}
              empty={
                <RoughCut
                  edit={edit}
                  onNotes={(notes) => {
                    setRoughNotes(notes)
                    if (notes.length) side.show('layer')
                  }}
                />
              }
              onSeek={seek}
              onScrubStart={onScrubStart}
              onScrubEnd={onScrubEnd}
              onOpenLayer={() => side.show('layer')}
              onAddMedia={() => setAddingMedia(true)}
              onContentHeight={setContent}
            />
          ) : (
            <Timeline
              leadTool={layered ? viewTool : null}
              desk={desk}
              playing={playing}
              mediaOf={mediaOf}
              play={segmentPlay}
              toolsSlot={toolsSlot}
              onScrubStart={onScrubStart}
              onScrubEnd={onScrubEnd}
              onPlaySegment={playSegment}
              onNoteSegment={noteSegment}
              onSelect={select}
              onMenuSelect={selectFromMenu}
              revealSelected={layout.sheetOpen}
              onContentHeight={setContent}
              clipMenu={clipMenu}
            />
          )
        }
        sidePanel={sidePanel}
      >
        <PanelClipMenu tracks={lanes} deps={clipMenu} selected={selected?.item ?? null} />
      </EditorBody>
      <DeskBar desk={desk} returnable={!project.effect} />
      <DeskFinder desk={desk} view={finder} onClose={() => setFinder(null)} />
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
