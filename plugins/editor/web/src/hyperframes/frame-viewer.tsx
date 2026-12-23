import { copyOf } from '@dfs/contracts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { enterFrameEvents, fetchHyperframes, frameEvent, useServerEvent } from '@/lib/api'
import { viewOwner } from '@/lib/app-url'
import { cannotOpenText, failureOf, UNREACHABLE_TEXT, UNREACHABLE_TITLE } from '@/lib/failure'
import { useHostVisible } from '@/lib/host'
import { notePublicChange, setStaticBase } from '@/remotion/static-files'
import type { PathOf } from '@/timeline/references'
import { usePanelSpans } from '@/timeline/use-panels'
import type { SharedState } from '@/viewer/shared-scan'
import { useScanProvider, useSharedScan } from '@/viewer/use-shared-scan'
import type { viewerParamsOf } from '@/viewer/viewer'
import { type ViewerBoot, ViewerPage, ViewerView } from '@/viewer/viewer-app'
import { type ViewerScan, WAITING_SCAN } from '@/viewer/viewer-scan'
import type { HyperframesInfo, MediaProject } from '../../../shared/api'
import { frameViewerCopy } from '../copy/hyperframes/frame-viewer'
import { FramePlayer } from './frame-player'
import { frameMediaProject } from './frame-project'
import type { FrameFacts, FrameTimeline } from './timeline-message'
import { useFrameTracks } from './use-frame-tracks'
import { useSandboxPass } from './use-sandbox-pass'

const MAIN = 'index.html'
const PUBLIC_SNAPSHOT_WAIT_MS = 3000
const framePathOf: PathOf = (src) => src

interface Ready {
  slug: string
  project: HyperframesInfo
  media: MediaProject
}

async function bootFrameViewer(slug: string): Promise<ViewerBoot<Ready>> {
  try {
    const response = await fetchHyperframes(slug)
    if (!response.ok)
      return {
        kind: 'problem',
        title: copyOf(frameViewerCopy).openFailed,
        message: cannotOpenText(response.message),
        detail: null,
      }
    const { project } = response
    enterFrameEvents(slug, project.dir)
    const published = await frameEvent('frame-public', project.dir, PUBLIC_SNAPSHOT_WAIT_MS)
    if (published) notePublicChange(published.files)
    const media = frameMediaProject(slug, project)
    setStaticBase(media, false)
    return { kind: 'ready', slug, project, media }
  } catch (error) {
    return { kind: 'problem', title: UNREACHABLE_TITLE(), message: UNREACHABLE_TEXT(), detail: failureOf(error).detail }
  }
}

let booting: Promise<ViewerBoot<Ready>> | null = null

function renderFrame({ slug, project, media }: Ready, file: string, initial: ReturnType<typeof viewerParamsOf>) {
  return <FrameViewer slug={slug} project={project} media={media} file={file} initial={initial} />
}

export function FrameViewerApp({ slug }: { slug: string }) {
  const start = useCallback(
    (fresh: boolean) => {
      if (fresh) booting = null
      booting ??= bootFrameViewer(slug)
      return booting
    },
    [slug],
  )
  return <ViewerPage start={start} render={renderFrame} />
}

function FrameViewer({
  slug,
  project,
  media,
  file,
  initial,
}: {
  slug: string
  project: HyperframesInfo
  media: MediaProject
  file: string
  initial: ReturnType<typeof viewerParamsOf>
}) {
  const visible = useHostVisible()
  const [own, setOwn] = useState(false)
  const [askRound, setAskRound] = useState(0)
  const shared = useSharedScan(project.id, viewOwner(), null, !own, askRound)
  const unansweredWhileHidden = useRef(false)
  useEffect(() => {
    if (own || shared.status !== 'none') return
    if (!visible) {
      unansweredWhileHidden.current = true
      return
    }
    if (unansweredWhileHidden.current) {
      unansweredWhileHidden.current = false
      setAskRound((round) => round + 1)
      return
    }
    setOwn(true)
  }, [own, shared.status, visible])
  const [scan, setScan] = useState<ViewerScan>(WAITING_SCAN)
  return (
    <ViewerView
      project={media}
      file={file}
      initial={initial}
      scan={scan}
      pathOf={framePathOf}
      rootProblem={null}
      scanner={
        own ? (
          <FrameOwnScanner slug={slug} project={project} active={visible} onScan={setScan} />
        ) : (
          <FrameSharedScanner shared={shared} onScan={setScan} />
        )
      }
    />
  )
}

function FrameSharedScanner({ shared, onScan }: { shared: SharedState; onScan: (scan: ViewerScan) => void }) {
  const { scan, status } = shared
  useEffect(() => {
    if (!scan?.frame) {
      onScan({ ...WAITING_SCAN, state: 'scanning' })
      return
    }
    const settled = status === 'shared'
    onScan({
      state: settled ? 'ready' : 'scanning',
      message: null,
      compositionId: null,
      fps: scan.fps,
      progress: settled ? 1 : 0,
      tracks: scan.frame.tracks,
      panels: scan.frame.panels,
      srcOfElement: () => null,
    })
  }, [scan, status, onScan])
  return null
}

function FrameOwnScanner({
  slug,
  project,
  active,
  onScan,
}: {
  slug: string
  project: HyperframesInfo
  active: boolean
  onScan: (scan: ViewerScan) => void
}) {
  const { path, error } = useSandboxPass(slug)
  const [timeline, setTimeline] = useState<FrameTimeline | null>(null)
  const [facts, setFacts] = useState<FrameFacts | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const playerRef = useRef<FramePlayer | null>(null)
  const version = useRef(0)
  const pageRef = useRef(path)
  pageRef.current = path
  const loaded = useRef<string | null>(null)
  const { engine } = project
  const attach = useCallback(
    (host: HTMLDivElement | null) => {
      playerRef.current?.destroy()
      playerRef.current = null
      loaded.current = null
      const page = pageRef.current
      if (!host || !page) return
      const player = new FramePlayer(
        host,
        {
          onTimeline: setTimeline,
          onFacts: setFacts,
          onFrame: () => {},
          onPlaying: () => {},
          onEnded: () => {},
          onFaults: (faults) => setFailure(faults.find((fault) => fault.kind === 'error')?.message ?? null),
          onWaiting: () => {},
        },
        { frame: 0, muted: true },
      )
      playerRef.current = player
      loaded.current = page
      player.load(page, engine)
    },
    [engine],
  )
  useEffect(() => {
    if (!path || !playerRef.current || loaded.current === path) return
    loaded.current = path
    playerRef.current.load(path, engine)
  }, [path, engine])
  useServerEvent('hyperframes', (event) => {
    if (event.dir !== project.dir || !pageRef.current) return
    version.current += 1
    playerRef.current?.load(`${pageRef.current}?v=${version.current}`, engine)
  })
  const { tracks } = useFrameTracks(slug, project.dir, path, timeline, facts)
  const panels = usePanelSpans(tracks.panels)
  const shared = useMemo(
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
  useScanProvider(project.id, viewOwner(), { scan: shared, done: shared, scanning: false, active })
  useEffect(() => {
    if (error) {
      onScan({ ...WAITING_SCAN, state: 'failed', message: failureOf(error).detail ?? UNREACHABLE_TEXT() })
      return
    }
    if (failure && !timeline) {
      onScan({ ...WAITING_SCAN, state: 'failed', message: failure })
      return
    }
    if (!timeline) {
      onScan({ ...WAITING_SCAN, state: 'scanning' })
      return
    }
    onScan({
      state: 'ready',
      message: null,
      compositionId: null,
      fps: timeline.fps,
      progress: 1,
      tracks: tracks.tracks,
      panels,
      srcOfElement: () => null,
    })
  }, [error, failure, timeline, tracks.tracks, panels, onScan])
  return path ? (
    <div
      ref={attach}
      aria-hidden
      className="pointer-events-none fixed top-0 left-0 size-px overflow-hidden opacity-0"
    />
  ) : null
}
