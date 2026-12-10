import type { Fiber } from '@/pick/fiber'
import type { RegistrationCandidates } from '@/pick/layers'
import { NO_SOURCES, type RegistrationSources, registrationSources } from '@/pick/registrations'
import type { PickKeys } from '@/pick/selection'
import type { TSequence } from '@/remotion/internals'
import { LiveObservations, type ObservedElement, ScanObservations } from './observed'
import { SCAN_STEP_SECONDS, type ScanStats, type ScanTarget, startScan } from './scanner'
import { flatten, type TimelineElement } from './sequences'

export interface FrameFailure {
  frame: number
  message: string
}

export interface ItemsSnapshot {
  elements: ObservedElement[]
  frameFailures: FrameFailure[]
  scanning: boolean
  progress: number
  stats: ScanStats | null
}

const PUBLISH_INTERVAL_MS = 250

function liveFor(target: ScanTarget | null) {
  return new LiveObservations(Math.round(SCAN_STEP_SECONDS * (target?.fps ?? 30)))
}

export class TimelineItemsSource {
  private shown = new ScanObservations()
  private next: ScanObservations | null = null
  private live = liveFor(null)
  private cancelScan: (() => void) | null = null
  private target: ScanTarget | null = null
  private pendingLive: readonly TSequence[] | null = null
  private lastLive: readonly TSequence[] | null = null
  private liveElements: readonly TimelineElement[] = []
  private liveFrame = 0
  private publishTimer: ReturnType<typeof setTimeout> | null = null
  private listeners = new Set<() => void>()
  private snapshot: ItemsSnapshot = { elements: [], frameFailures: [], scanning: false, progress: 0, stats: null }
  private shownFailures: FrameFailure[] = []
  private published = { source: [] as FrameFailure[], length: 0 }
  private progress = 0
  private stats: ScanStats | null = null
  private liveSources: RegistrationSources = NO_SOURCES
  private located = new Set<string>()

  private readonly currentFrame: () => number
  private readonly liveRoot: () => Fiber | null

  constructor(currentFrame: () => number, liveRoot: () => Fiber | null = () => null) {
    this.currentFrame = currentFrame
    this.liveRoot = liveRoot
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = () => this.snapshot

  observe = (sequences: TSequence[]) => {
    this.pendingLive = sequences
    this.lastLive = sequences
    this.scheduleLive()
  }

  elementKeysFor = (candidates: RegistrationCandidates) => elementKeysFor(this.liveElements, candidates)

  private scheduleLive() {
    if (this.liveFrame || !this.pendingLive || !this.target) return
    this.liveFrame = requestAnimationFrame(() => {
      this.liveFrame = 0
      const list = this.pendingLive
      this.pendingLive = null
      if (!list || !this.target) return
      const { durationInFrames, fps } = this.target
      let elements = flatten(list, durationInFrames, fps, this.liveSources)
      const unlocated = elements.filter(
        (element) =>
          element.kind !== 'sequence' &&
          element.at === null &&
          !this.known(element.key) &&
          !this.located.has(element.key),
      )
      if (unlocated.length > 0) {
        for (const element of unlocated) this.located.add(element.key)
        this.liveSources = registrationSources(this.liveRoot())
        elements = flatten(list, durationInFrames, fps, this.liveSources)
      }
      this.liveElements = elements
      if (this.live.add(this.currentFrame(), elements, this.known)) this.schedulePublish()
    })
  }

  scan(target: ScanTarget) {
    this.cancelScan?.()
    const sameShape = this.target?.durationInFrames === target.durationInFrames && this.target?.fps === target.fps
    this.target = target
    if (!sameShape) this.shown = new ScanObservations()
    this.live = liveFor(target)
    this.located.clear()
    this.pendingLive ??= this.lastLive
    this.scheduleLive()
    const fresh = new ScanObservations()
    const failures: FrameFailure[] = []
    const progressive = this.shown.size === 0
    if (progressive) {
      this.shown = fresh
      this.shownFailures = failures
    }
    this.next = fresh
    this.progress = 0
    this.cancelScan = startScan(target, {
      onSequences: (sequences, frame, sources) => {
        const changed = fresh.add(frame, flatten(sequences, target.durationInFrames, target.fps, sources))
        if (progressive && changed) this.schedulePublish()
      },
      onFrameError: (frame, message) => {
        failures.push({ frame, message })
        if (progressive) this.schedulePublish()
      },
      onProgress: (done, total) => {
        this.progress = total > 0 ? done / total : 1
        this.schedulePublish()
      },
      onDone: (stats) => {
        this.cancelScan = null
        this.next = null
        this.stats = stats
        this.progress = 1
        this.shown = fresh
        this.shownFailures = failures
        this.publish()
      },
    })
    this.publish()
  }

  dispose() {
    this.cancelScan?.()
    this.cancelScan = null
    if (this.liveFrame) cancelAnimationFrame(this.liveFrame)
    if (this.publishTimer) clearTimeout(this.publishTimer)
    this.listeners.clear()
  }

  private known = (key: string) => this.shown.has(key) || (this.next?.has(key) ?? false)

  private schedulePublish() {
    if (this.publishTimer) return
    this.publishTimer = setTimeout(() => {
      this.publishTimer = null
      this.publish()
    }, PUBLISH_INTERVAL_MS)
  }

  private publish() {
    const scanned = this.shown.observed()
    const live = this.live.observed(this.known)
    const elements = live.length === 0 ? scanned : [...scanned, ...live]
    const previous = this.snapshot.elements
    const same =
      elements === previous ||
      (elements.length === previous.length && elements.every((entry, index) => entry === previous[index]))
    const unchanged =
      this.published.source === this.shownFailures && this.published.length === this.shownFailures.length
    const failures = unchanged ? this.snapshot.frameFailures : [...this.shownFailures]
    this.published = { source: this.shownFailures, length: this.shownFailures.length }
    this.snapshot = {
      elements: same ? previous : elements,
      frameFailures: failures,
      scanning: this.cancelScan !== null,
      progress: this.progress,
      stats: this.stats,
    }
    for (const listener of this.listeners) listener()
  }
}

export function elementKeysFor(elements: readonly TimelineElement[], candidates: RegistrationCandidates): PickKeys {
  const inner: string[] = []
  const outer: string[] = []
  const add = (list: string[], element: TimelineElement | undefined) => {
    if (element && !inner.includes(element.key) && !outer.includes(element.key)) list.push(element.key)
  }
  if (candidates.own)
    add(
      inner,
      elements.find((element) => element.id === candidates.own),
    )
  const media = candidates.media
  if (media) {
    add(
      inner,
      elements.find(
        (element) => element.kind !== 'sequence' && element.src === media.src && element.parentId === media.parent,
      ),
    )
  }
  for (const id of candidates.ancestors)
    add(
      outer,
      elements.find((element) => element.id === id),
    )
  return { inner, outer }
}
