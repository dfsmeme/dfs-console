import { Thumbnail } from '@remotion/player'
import { Component, type ComponentType, type ReactNode, useLayoutEffect } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { useCurrentFrame } from 'remotion'
import { containerRootOf } from '@/pick/fiber'
import { type RegistrationSources, registrationSources } from '@/pick/registrations'
import {
  RemotionContextProvider,
  SequenceManagerProvider,
  SequenceRegistrationContext,
  type SequenceRegistry,
  type TSequence,
  useContextsWithPreloads,
  useSequenceRegistry,
} from '@/remotion/internals'
import { placeholderPreloads } from './placeholders'
import { scanFrames } from './sequences'

export interface ScanTarget {
  component: ComponentType<Record<string, unknown>>
  props: Record<string, unknown>
  width: number
  height: number
  fps: number
  durationInFrames: number
}

export interface ScanHandlers {
  onSequences: (sequences: readonly TSequence[], frame: number, sources: RegistrationSources) => void
  onFrameError: (frame: number, message: string) => void
  onProgress: (done: number, total: number) => void
  onDone: (stats: ScanStats) => void
}

export interface ScanStats {
  steps: number
  elapsedMs: number
  busyMs: number
}

export const SCAN_STEP_SECONDS = 0.5
const IDLE_TIMEOUT_MS = 500
const MIN_SLICE_MS = 4

interface Probe {
  registry: SequenceRegistry | null
  rendered: number
}

interface FrameBoundaryProps {
  frame: number
  onError: (frame: number, error: Error) => void
  children: ReactNode
}

class FrameBoundary extends Component<FrameBoundaryProps, { failedAt: number | null }> {
  state = { failedAt: null as number | null }

  static getDerivedStateFromError() {
    return { failedAt: Number.NaN }
  }

  static getDerivedStateFromProps(props: { frame: number }, state: { failedAt: number | null }) {
    if (state.failedAt === null || Number.isNaN(state.failedAt) || state.failedAt === props.frame) return null
    return { failedAt: null }
  }

  componentDidCatch(error: Error) {
    this.setState({ failedAt: this.props.frame })
    this.props.onError(this.props.frame, error)
  }

  render() {
    return this.state.failedAt === null ? this.props.children : null
  }
}

function RegistryProbe({ probe }: { probe: Probe }) {
  const registry = useSequenceRegistry()
  useLayoutEffect(() => {
    probe.registry = registry
  }, [probe, registry])
  return null
}

function makeContent(
  Target: ComponentType<Record<string, unknown>>,
  probe: Probe,
  onError: (frame: number, error: Error) => void,
) {
  return function ScanContent(props: Record<string, unknown>) {
    const contexts = useContextsWithPreloads(placeholderPreloads)
    const frame = useCurrentFrame()
    useLayoutEffect(() => {
      probe.rendered = frame
    })
    return (
      <RemotionContextProvider contexts={contexts}>
        <FrameBoundary frame={frame} onError={onError}>
          <Target {...props} />
        </FrameBoundary>
      </RemotionContextProvider>
    )
  }
}

function idle(callback: (deadline: IdleDeadline | null) => void) {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(callback, { timeout: IDLE_TIMEOUT_MS })
    return () => window.cancelIdleCallback(handle)
  }
  const handle = setTimeout(() => callback(null), 0)
  return () => clearTimeout(handle)
}

export function startScan(target: ScanTarget, handlers: ScanHandlers, step = SCAN_STEP_SECONDS * target.fps) {
  const frames = scanFrames(target.durationInFrames, step)
  const probe: Probe = { registry: null, rendered: -1 }
  const Content = makeContent(target.component, probe, (frame, error) => {
    if (!cancelled) handlers.onFrameError(frame, error?.message || String(error))
  })
  const container = document.createElement('div')
  const root = createRoot(container, {
    onCaughtError: () => {},
    onUncaughtError: () => {},
    onRecoverableError: () => {},
  })
  const started = performance.now()
  let busyMs = 0
  let index = 0
  let cancelled = false
  let cancelIdle: (() => void) | null = null
  let costMs = 8

  const render = (frame: number) => (
    <SequenceRegistrationContext.Provider value>
      <SequenceManagerProvider>
        <RegistryProbe probe={probe} />
        <Thumbnail
          component={Content}
          inputProps={target.props}
          frameToDisplay={frame}
          compositionWidth={target.width}
          compositionHeight={target.height}
          fps={target.fps}
          durationInFrames={target.durationInFrames}
          errorFallback={() => null}
        />
      </SequenceManagerProvider>
    </SequenceRegistrationContext.Provider>
  )

  const report = (registry: SequenceRegistry, frame: number) => {
    handlers.onSequences(registry.getSnapshot(), frame, registrationSources(containerRootOf(container)))
  }

  const settled = () => {
    if (probe.rendered < 0 || !probe.registry) return
    report(probe.registry, probe.rendered)
  }

  const finish = () => {
    settled()
    cancelled = true
    root.unmount()
    handlers.onDone({ steps: frames.length, elapsedMs: performance.now() - started, busyMs })
  }

  const runStep = () => {
    const frame = frames[index] as number
    const begin = performance.now()
    flushSync(() => root.render(render(frame)))
    const done = probe.rendered === frame && probe.registry !== null
    if (done && probe.registry) report(probe.registry, frame)
    const spent = performance.now() - begin
    busyMs += spent
    costMs = costMs * 0.8 + spent * 0.2
    if (!done) return false
    index += 1
    return true
  }

  const tick = (deadline: IdleDeadline | null) => {
    cancelIdle = null
    if (cancelled) return
    settled()
    const remaining = () => (deadline ? deadline.timeRemaining() : MIN_SLICE_MS * 2)
    do {
      if (index >= frames.length) {
        finish()
        return
      }
      if (!runStep()) break
    } while (remaining() > Math.max(MIN_SLICE_MS, costMs))
    handlers.onProgress(index, frames.length)
    cancelIdle = idle(tick)
  }

  cancelIdle = idle(tick)
  return () => {
    if (cancelled) return
    cancelled = true
    cancelIdle?.()
    queueMicrotask(() => root.unmount())
  }
}
