import '@hyperframes/player'
import { copyOf, type EditDoc, type Engine, editScene } from '@dfs/contracts'
import type { HyperframesPlayer } from '@hyperframes/player'
import type { PlaybackRange } from '@/editor/playback'
import { framePlayerCopy } from '../copy/hyperframes/frame-player'
import { type FrameMediaBridge, type FrameMediaPayload, parseFrameMediaUse } from './frame-media'
import { type FramePickReply, parsePickReply } from './frame-pick'
import {
  clipIds,
  type FrameFacts,
  type FrameTimeline,
  parseFacts,
  parseMarkers,
  parseTimeline,
  sameTimeline,
} from './timeline-message'
import { createWebPlayer } from './web-player'

export interface FrameFault {
  kind: 'error' | 'resource' | 'blocked'
  message: string
  url: string | null
  line: number | null
  column: number | null
  lines: string[]
}

export interface FilmElement extends HTMLElement {
  readonly iframeElement: HTMLIFrameElement
  readonly ready: boolean
  readonly assetsReady: boolean
  muted: boolean
  playbackRate: number
  loop: boolean
  rangeStart: number | null
  rangeEnd: number | null
  open(src: string): void
  play(): void
  pause(): void
  seek(time: number, options?: { keepPlaying?: boolean }): void
  edit?(layers: readonly unknown[]): void
}

function createHyperframesPlayer(): FilmElement {
  const element = document.createElement('hyperframes-player') as HyperframesPlayer
  for (const name of ['src-carries-runtime', 'disable-click-to-play', 'disable-fullscreen', 'no-load-timeout'])
    element.setAttribute(name, '')
  element.setAttribute('sandbox-origin', 'opaque')
  element.setAttribute('assets-loading-ui', 'none')
  return Object.assign(element, { open: (src: string) => element.setAttribute('src', src) })
}

export interface FrameHandlers {
  onTimeline: (timeline: FrameTimeline) => void
  onFacts: (facts: FrameFacts) => void
  onFrame: (frame: number) => void
  onPlaying: (playing: boolean) => void
  onEnded: () => void
  onFaults: (faults: FrameFault[], fresh: boolean) => void
  onBuffering?: (buffering: boolean) => void
  onWaiting: (waiting: boolean) => void
}

export const READY_TIMEOUT_MS = 12_000
const SEEK_GRACE_MS = 4000
const BUFFER_TIMEOUT_MS = 30_000
const PICK_TIMEOUT_MS = 2000
const LOAD_FAILED = (): string => copyOf(framePlayerCopy).loadFailed
const FILM_STYLE = 'position:absolute;inset:0;width:100%;height:100%;z-index:0;filter:opacity(1)'
const NO_MEDIA: FrameMediaPayload = { files: [], versions: {}, original: false }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function text(value: unknown) {
  return typeof value === 'string' && value ? value : null
}

function count(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null
}

const DIAGNOSTICS: Record<string, (details: Record<string, unknown>) => string> = {
  external_composition_load_failed: (details) =>
    copyOf(framePlayerCopy).compositionFailed(text(details.hostCompositionSrc) ?? '', text(details.errorMessage) ?? ''),
  external_composition_script_load_issue: (details) =>
    copyOf(framePlayerCopy).scriptFailed(text(details.resolvedScriptSrc) ?? ''),
  runtime_media_load_failed: (details) => copyOf(framePlayerCopy).mediaFailed(text(details.asset) ?? null),
}

function faultOf(data: Record<string, unknown>): FrameFault | null {
  const kind = data.type === 'resource' || data.type === 'blocked' ? data.type : data.type === 'error' ? 'error' : null
  if (!kind) return null
  return {
    kind,
    message: text(data.message) ?? '',
    url: text(data.url),
    line: count(data.line),
    column: count(data.column),
    lines: (Array.isArray(data.lines) ? data.lines : []).filter((line): line is string => typeof line === 'string'),
  }
}

export function faultKey({ kind, message, url, line }: FrameFault) {
  return JSON.stringify([kind, message, url, line])
}

interface Loaded {
  element: FilmElement
  timeline: FrameTimeline | null
  faults: Map<string, FrameFault>
  stopWaiting: () => void
  dispose: () => void
}

export class FramePlayer {
  readonly #host: HTMLElement
  readonly #handlers: FrameHandlers
  #current: Loaded | null = null
  #next: Loaded | null = null
  #frame: number
  #playing = false
  #muted: boolean
  #rate = 1
  #range: PlaybackRange | null = null
  #pickId = 0
  #frameRequest = 0
  #pendingFrame: { id: number; seeking: boolean } | null = null
  #bufferTimer: number | null = null
  #previewTimer: number | null = null
  readonly #picks = new Map<number, (reply: FramePickReply | null) => void>()
  readonly #media: FrameMediaBridge | null
  #doc: EditDoc | null = null

  constructor(
    host: HTMLElement,
    handlers: FrameHandlers,
    options: { frame: number; muted: boolean; media?: FrameMediaBridge },
  ) {
    this.#host = host
    this.#handlers = handlers
    this.#media = options.media ?? null
    this.#frame = options.frame
    this.#muted = options.muted
    window.addEventListener('message', this.#onMessage)
    document.addEventListener('securitypolicyviolation', this.#onViolation)
  }

  load(src: string, engine: Engine) {
    this.#stopPreviewCheck()
    this.#media?.pauseDownloads(true)
    this.#pendingFrame = null
    this.#next?.dispose()
    this.#next = this.#create(src, engine)
    if (!this.#current) this.#handlers.onWaiting(true)
  }

  play() {
    if (!this.#current) return
    this.#setPlaying(true)
    if (this.#media && (this.#next || !this.#current.element.assetsReady)) {
      if (this.#bufferTimer === null) {
        this.#handlers.onBuffering?.(true)
        this.#bufferTimer = window.setTimeout(() => {
          this.pause()
          if (this.#current) this.#fault(this.#current, { message: copyOf(framePlayerCopy).bufferTimeout })
        }, BUFFER_TIMEOUT_MS)
      }
      return
    }
    this.#stopBuffering()
    this.#current.element.play()
  }

  #stopBuffering() {
    if (this.#bufferTimer === null) return
    window.clearTimeout(this.#bufferTimer)
    this.#bufferTimer = null
    this.#handlers.onBuffering?.(false)
  }

  pause() {
    this.#setPlaying(false)
    this.#current?.element.pause()
  }

  get frame() {
    return this.#frame
  }

  pick(mode: 'hover' | 'select', x: number, y: number): Promise<FramePickReply | null> {
    const target = this.#current?.element.iframeElement?.contentWindow
    if (!target) return Promise.resolve(null)
    const id = ++this.#pickId
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.#picks.delete(id)
        resolve(null)
      }, PICK_TIMEOUT_MS)
      this.#picks.set(id, (reply) => {
        clearTimeout(timer)
        resolve(reply)
      })
      target.postMessage({ source: 'dfs-host', type: 'pick', id, mode, x, y }, '*')
    })
  }

  isPlaying() {
    return this.#playing
  }

  seek(frame: number) {
    const resume = this.#playing
    this.#frame = frame
    const loaded = this.#current
    if (!loaded?.timeline) return
    loaded.element.seek(frame / loaded.timeline.fps, { keepPlaying: resume && (!this.#media || !this.#next) })
    if (this.#next && this.#media) this.#prepareFrame(this.#next)
  }

  setLayers(doc: EditDoc | null) {
    this.#doc = doc
    for (const loaded of [this.#current, this.#next]) if (loaded) this.#drawLayers(loaded)
  }

  #drawLayers({ element, timeline }: Loaded) {
    if (this.#doc && timeline) element.edit?.(editScene(this.#doc, timeline))
  }

  setMuted(muted: boolean) {
    this.#muted = muted
    for (const loaded of [this.#current, this.#next]) if (loaded) loaded.element.muted = muted
  }

  setRange(range: PlaybackRange | null) {
    this.#range = range
    for (const loaded of [this.#current, this.#next]) if (loaded) this.#applyRange(loaded)
  }

  #applyRange(loaded: Loaded) {
    const fps = loaded.timeline?.fps
    const range = fps ? this.#range : null
    loaded.element.loop = range?.loop ?? false
    loaded.element.rangeStart = range && fps ? range.from / fps : null
    loaded.element.rangeEnd = range && fps ? range.to / fps : null
  }

  setRate(rate: number) {
    this.#rate = rate
    for (const loaded of [this.#current, this.#next]) if (loaded) loaded.element.playbackRate = rate
  }

  destroy() {
    this.#stopBuffering()
    this.#stopPreviewCheck()
    this.#media?.pauseDownloads(true)
    window.removeEventListener('message', this.#onMessage)
    document.removeEventListener('securitypolicyviolation', this.#onViolation)
    this.#current?.dispose()
    this.#next?.dispose()
    this.#current = null
    this.#next = null
  }

  #create(src: string, engine: Engine): Loaded {
    const element = engine === 'web' ? createWebPlayer() : createHyperframesPlayer()
    element.style.cssText = FILM_STYLE
    element.muted = this.#muted
    element.playbackRate = this.#rate
    const faults = new Map<string, FrameFault>()
    const swap = () => this.#swap(loaded)
    const timeout = () => {
      if (!loaded.timeline && faults.size === 0) this.#fault(loaded, { message: LOAD_FAILED() })
      if (loaded.timeline && this.#media) this.#fault(loaded, { message: copyOf(framePlayerCopy).frameTimeout })
      swap()
    }
    let timer = setTimeout(() => {
      if (this.#pendingFrame?.seeking && faults.size === 0) timer = setTimeout(timeout, SEEK_GRACE_MS)
      else timeout()
    }, READY_TIMEOUT_MS)
    const loaded: Loaded = {
      element,
      timeline: null,
      faults,
      stopWaiting: () => clearTimeout(timer),
      dispose: () => {
        clearTimeout(timer)
        element.remove()
      },
    }
    const here = (listener: () => void) => () => {
      if (this.#current === loaded) listener()
    }
    element.addEventListener('ready', () => {
      if (this.#media) {
        if (this.#next === loaded) this.#prepareFrame(loaded)
        else if (this.#current === loaded) this.#position(loaded)
      } else {
        element.seek(this.#frame / (loaded.timeline?.fps ?? 30))
        if (element.assetsReady) swap()
      }
    })
    element.addEventListener('assetsready', () => {
      if (!this.#media) swap()
      else if (this.#current === loaded && !this.#next) this.#checkPreview()
    })
    element.addEventListener('error', (event) => {
      this.#fault(loaded, {
        message: (event as Event as CustomEvent<{ message?: string }>).detail?.message ?? LOAD_FAILED(),
      })
      if (!this.#current || !this.#media) swap()
    })
    element.addEventListener(
      'ended',
      here(() => {
        this.#setPlaying(false)
        this.#handlers.onEnded()
      }),
    )
    element.addEventListener(
      'playbackerror',
      here(() => this.#fault(loaded, { message: copyOf(framePlayerCopy).audioBlocked })),
    )
    this.#host.prepend(element)
    element.open(src)
    return loaded
  }

  #position(loaded: Loaded) {
    if (!loaded.timeline) return
    const time = Math.min(this.#frame, loaded.timeline.durationInFrames - 1) / loaded.timeline.fps
    loaded.element.seek(time)
    return time
  }

  #prepareFrame(loaded: Loaded) {
    if (!loaded.timeline) return
    if (!this.#current) {
      this.#swap(loaded)
      return
    }
    this.#current.element.pause()
    this.#pendingFrame = null
    if (!loaded.element.ready) return
    const id = ++this.#frameRequest
    this.#pendingFrame = { id, seeking: false }
    const time = this.#position(loaded)
    loaded.element.iframeElement.contentWindow?.postMessage(
      { source: 'dfs-host', type: 'check-frame', id, time, fps: loaded.timeline.fps },
      '*',
    )
  }

  #stopPreviewCheck() {
    if (this.#previewTimer !== null) window.clearTimeout(this.#previewTimer)
    this.#previewTimer = null
  }

  #checkPreview() {
    this.#stopPreviewCheck()
    const element = this.#current?.element
    if (!element || this.#next) return
    if (element.assetsReady) {
      if (this.#bufferTimer !== null) this.play()
      element.iframeElement.contentWindow?.postMessage({ source: 'dfs-host', type: 'check-preview' }, '*')
    }
    this.#previewTimer = window.setTimeout(() => this.#checkPreview(), 1000)
  }

  #swap(loaded: Loaded) {
    if (this.#next !== loaded) return
    loaded.stopWaiting()
    const positioned = this.#pendingFrame !== null
    this.#pendingFrame = null
    this.#next = null
    this.#current?.dispose()
    this.#current = loaded
    this.#handlers.onWaiting(false)
    this.#handlers.onFaults([...loaded.faults.values()], true)
    if (!loaded.timeline) {
      this.#setPlaying(false)
      return
    }
    this.#announce(loaded)
    if (!positioned) this.#position(loaded)
    if (this.#playing) this.play()
    if (this.#media) this.#checkPreview()
  }

  #announce(loaded: Loaded) {
    if (!loaded.timeline) return
    this.#handlers.onTimeline(loaded.timeline)
    loaded.element.iframeElement.contentWindow?.postMessage(
      { source: 'dfs-host', type: 'facts', ids: clipIds(loaded.timeline) },
      '*',
    )
  }

  #fault(loaded: Loaded, given: Partial<FrameFault>) {
    const fault: FrameFault = {
      kind: 'error',
      message: '',
      url: null,
      line: null,
      column: null,
      lines: [],
      ...given,
    }
    const key = faultKey(fault)
    if (loaded.faults.has(key)) return
    loaded.faults.set(key, fault)
    if (this.#current === loaded) this.#handlers.onFaults([...loaded.faults.values()], false)
  }

  #setPlaying(playing: boolean) {
    if (!playing) this.#stopBuffering()
    if (this.#playing === playing) return
    this.#playing = playing
    this.#handlers.onPlaying(playing)
  }

  #onViolation = (event: SecurityPolicyViolationEvent) => {
    const loaded = this.#current ?? this.#next
    if (loaded && event.effectiveDirective === 'frame-src')
      this.#fault(loaded, { kind: 'blocked', url: event.blockedURI })
  }

  #onMessage = (event: MessageEvent) => {
    const loaded = [this.#current, this.#next].find(
      (candidate) => candidate?.element.iframeElement.contentWindow === event.source,
    )
    if (!loaded || !event.source || !isRecord(event.data)) return
    if (event.data.source === 'dfs-frame') this.#onFrameMessage(loaded, event.data)
    else if (event.data.source === 'hf-preview' || event.data.source === 'dfs-video')
      this.#onRuntimeMessage(loaded, event.data)
  }

  #onFrameMessage(loaded: Loaded, data: Record<string, unknown>) {
    if (data.type === 'frame-ready' || data.type === 'frame-seeking') {
      if (loaded !== this.#next || !this.#pendingFrame || data.id !== this.#pendingFrame.id) return
      if (data.type === 'frame-ready') this.#swap(loaded)
      else this.#pendingFrame.seeking = data.seeking === true
      return
    }
    if (data.type === 'preview-ready') {
      if (loaded === this.#current && !this.#next && loaded.element.assetsReady) {
        this.#stopPreviewCheck()
        this.#media?.pauseDownloads(false)
      }
      return
    }
    if (data.type === 'media-hello') {
      const media = this.#media?.payload() ?? Promise.resolve(NO_MEDIA)
      void media
        .catch(() => NO_MEDIA)
        .then((payload) =>
          loaded.element.iframeElement.contentWindow?.postMessage(
            { source: 'dfs-host', type: 'media', ...payload },
            '*',
          ),
        )
      return
    }
    if (data.type === 'media-used') {
      this.#media?.used(parseFrameMediaUse(data))
      return
    }
    if (data.type === 'pick') {
      const id = typeof data.id === 'number' ? data.id : null
      const settle = id === null || this.#current !== loaded ? null : this.#picks.get(id)
      if (id !== null && settle) {
        this.#picks.delete(id)
        settle(parsePickReply(data))
      }
      return
    }
    if (data.type === 'facts') {
      if (this.#current === loaded)
        this.#handlers.onFacts({ clips: parseFacts(data.facts), markers: parseMarkers(data.markers) })
      return
    }
    const fault = faultOf(data)
    if (fault) this.#fault(loaded, fault)
  }

  #onRuntimeMessage(loaded: Loaded, data: Record<string, unknown>) {
    if (data.type === 'timeline') {
      const timeline = parseTimeline(data)
      if (!timeline || sameTimeline(loaded.timeline, timeline)) return
      const first = !loaded.timeline
      loaded.timeline = timeline
      if (first) this.#drawLayers(loaded)
      this.#applyRange(loaded)
      if (this.#current === loaded) {
        this.#announce(loaded)
        if (first && this.#media) {
          this.#position(loaded)
          this.#checkPreview()
        }
      } else if (this.#media) this.#prepareFrame(loaded)
      return
    }
    if (data.type === 'diagnostic') {
      const describe = DIAGNOSTICS[text(data.code) ?? '']
      if (describe) this.#fault(loaded, { message: describe(isRecord(data.details) ? data.details : {}) })
      return
    }
    if (this.#next?.timeline && this.#media) return
    if (data.type !== 'state' || this.#current !== loaded || !this.#playing || data.isPlaying !== true) return
    if (typeof data.frame !== 'number' || !loaded.timeline) return
    this.#frame = Math.min(Math.max(0, Math.floor(data.frame)), loaded.timeline.durationInFrames - 1)
    this.#handlers.onFrame(this.#frame)
  }
}
