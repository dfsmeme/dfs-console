import { useCopy } from '@dfs/ui/lib/language'
import { type ComponentType, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ErrorBoundary } from '@/components/error-boundary'
import { pickComposition } from '@/editor/compositions'
import { useResolvedConfig } from '@/editor/use-resolved-config'
import { appUrl, viewOwner } from '@/lib/app-url'
import { readStored, storageKeys } from '@/lib/storage'
import { CompositionRegistry } from '@/remotion/composition-registry'
import type { AnyComposition } from '@/remotion/internals'
import { publicPathFromSrc } from '@/timeline/media'
import type { ObservedElement } from '@/timeline/observed'
import { codeSpansOf, type PanelSpan } from '@/timeline/panels'
import type { PathOf } from '@/timeline/references'
import { buildTracks, type Track } from '@/timeline/tracks'
import { useMediaLengths } from '@/timeline/use-media-lengths'
import { usePanelSpans } from '@/timeline/use-panels'
import { useTimelineItems } from '@/timeline/use-timeline-items'
import type { MediaProject, ProjectInfo } from '../../../shared/api'
import { viewerScanCopy } from '../copy/viewer/viewer-scan'
import { type SharedScan, type SharedState, settledScan } from './shared-scan'
import { useScanProvider } from './use-shared-scan'

export interface ViewerScan {
  state: 'waiting' | 'scanning' | 'ready' | 'failed'
  message: string | null
  compositionId: string | null
  fps: number
  progress: number
  tracks: Track[]
  panels: PanelSpan[]
  srcOfElement: (key: string) => string | null
}

export const WAITING_SCAN: ViewerScan = {
  state: 'waiting',
  message: null,
  compositionId: null,
  fps: 30,
  progress: 0,
  tracks: [],
  panels: [],
  srcOfElement: () => null,
}

export function usePathOf(project: MediaProject): PathOf {
  const bases = useMemo(() => [appUrl(project.staticPath), appUrl(project.originalStaticPath)], [project])
  return useCallback((src: string | null) => publicPathFromSrc(src, bases, window.location.origin), [bases])
}

export function useRememberedComposition(projectId: string) {
  const key = storageKeys.composition(projectId)
  const [remembered, setRemembered] = useState(() => readStored(key))
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) setRemembered(event.newValue)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [key])
  return remembered
}

function ScanRunner({
  project,
  composition,
  config,
  active,
  onScan,
}: {
  project: ProjectInfo
  composition: AnyComposition
  config: { width: number; height: number; fps: number; durationInFrames: number; props: Record<string, unknown> }
  active: boolean
  onScan: (scan: ViewerScan) => void
}) {
  const { width, height, fps, durationInFrames } = config
  const timeline = useTimelineItems(
    {
      component: composition.component as ComponentType<Record<string, unknown>>,
      props: config.props,
      width,
      height,
      fps,
      durationInFrames,
    },
    () => 0,
    () => null,
    active,
  )
  const { elements, scanning, progress, stats } = timeline.snapshot
  const firstPass = useRef<object | null>(null)
  const { rescan } = timeline
  useEffect(() => {
    if (firstPass.current || !stats || scanning) return
    firstPass.current = stats
    rescan()
  }, [stats, scanning, rescan])
  const { tracks, panels, srcOfElement } = useViewerTracks(project, elements)
  const done = settledScan(stats, firstPass.current, scanning, progress)
  const scan = useMemo(
    () => ({ compositionId: composition.id, fps, durationInFrames, elements }),
    [composition.id, fps, durationInFrames, elements],
  )
  useScanProvider(project.id, viewOwner(), {
    scan,
    done: done ? stats : null,
    scanning: !done,
    active: active || scanning,
  })
  useEffect(() => {
    onScan({
      state: done ? 'ready' : 'scanning',
      message: null,
      compositionId: composition.id,
      fps,
      progress,
      tracks,
      panels,
      srcOfElement,
    })
  }, [onScan, done, progress, composition.id, fps, tracks, panels, srcOfElement])
  return null
}

function useViewerTracks(project: ProjectInfo, elements: ObservedElement[]) {
  const pathOf = usePathOf(project)
  const { mediaLength } = useMediaLengths(elements, pathOf)
  const codeSpans = useMemo(() => codeSpansOf(elements), [elements])
  const panels = usePanelSpans(codeSpans)
  const tracks = useMemo(() => buildTracks(elements, panels, true, mediaLength), [elements, panels, mediaLength])
  const srcOfElement = useMemo(() => {
    const sources = new Map(elements.map((entry) => [entry.element.key, entry.element.src]))
    return (key: string) => sources.get(key) ?? null
  }, [elements])
  return { tracks, panels, srcOfElement }
}

function SharedTracks({
  project,
  scan,
  settled,
  onScan,
}: {
  project: ProjectInfo
  scan: SharedScan
  settled: boolean
  onScan: (scan: ViewerScan) => void
}) {
  const { compositionId, fps, elements } = scan
  const { tracks, panels, srcOfElement } = useViewerTracks(project, elements)
  useEffect(() => {
    onScan({
      state: settled ? 'ready' : 'scanning',
      message: null,
      compositionId,
      fps,
      progress: settled ? 1 : 0,
      tracks,
      panels,
      srcOfElement,
    })
  }, [onScan, settled, compositionId, fps, tracks, panels, srcOfElement])
  return null
}

export function SharedScanner({
  project,
  shared,
  onScan,
}: {
  project: ProjectInfo
  shared: SharedState
  onScan: (scan: ViewerScan) => void
}) {
  const empty = shared.scan === null
  useEffect(() => {
    if (empty) onScan({ ...WAITING_SCAN, state: 'scanning' })
  }, [empty, onScan])
  return shared.scan ? (
    <SharedTracks project={project} scan={shared.scan} settled={shared.status === 'shared'} onScan={onScan} />
  ) : null
}
function ResolvedScan({
  project,
  composition,
  active,
  onScan,
}: {
  project: ProjectInfo
  composition: AnyComposition
  active: boolean
  onScan: (scan: ViewerScan) => void
}) {
  const copy = useCopy(viewerScanCopy)

  const resolved = useResolvedConfig(composition)
  const failure = resolved?.status === 'error' ? resolved.error.message : null
  useEffect(() => {
    if (failure) onScan({ ...WAITING_SCAN, state: 'failed', message: copy.badProps(composition.id, failure) })
  }, [failure, composition.id, onScan, copy.badProps])
  if (resolved?.status !== 'ready') return null
  return (
    <ScanRunner project={project} composition={composition} config={resolved.config} active={active} onScan={onScan} />
  )
}

export function ViewerScanner({
  project,
  Root,
  active,
  onScan,
}: {
  project: ProjectInfo
  Root: React.FC
  active: boolean
  onScan: (scan: ViewerScan) => void
}) {
  const copy = useCopy(viewerScanCopy)

  const [compositions, setCompositions] = useState<AnyComposition[]>([])
  const [registryKey, setRegistryKey] = useState(0)
  const [rootFailed, setRootFailed] = useState(false)
  const remembered = useRememberedComposition(project.id)
  const selected = rootFailed ? null : pickComposition(compositions, { requested: null, remembered })
  const failed = useCallback(
    (error: Error) => {
      setRootFailed(true)
      onScan({ ...WAITING_SCAN, state: 'failed', message: copy.rootError(error.message) })
    },
    [onScan, copy.rootError],
  )
  useEffect(() => {
    const hot = import.meta.hot
    if (!hot || !rootFailed) return
    const retry = () => {
      setRootFailed(false)
      setRegistryKey((key) => key + 1)
    }
    hot.on('vite:afterUpdate', retry)
    return () => hot.off('vite:afterUpdate', retry)
  }, [rootFailed])
  return (
    <>
      <div hidden>
        <ErrorBoundary key={registryKey} fallback={() => null} onError={failed}>
          <CompositionRegistry Root={Root} onChange={setCompositions} />
        </ErrorBoundary>
      </div>
      {selected ? (
        <ResolvedScan key={selected.id} project={project} composition={selected} active={active} onScan={onScan} />
      ) : null}
    </>
  )
}
