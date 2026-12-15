import { type FSWatcher, watch } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import { type CompressionStatus, MEDIA_KINDS, type MediaKind } from '../../shared/api.ts'
import { compressionCopy } from '../copy/compression/manager.ts'
import { hasAlphaPixels, type VideoProbe } from '../probe.ts'
import { defaultEncoder, type EncodeResult, type Encoder, tail } from './encoders.ts'
import {
  type CompressionConfig,
  isFresh,
  isSmaller,
  KEEP_ORIGINAL_SUFFIX,
  keepOriginalMarkerFor,
  kindOf,
  OUTPUT_EXTENSIONS,
  PART_SUFFIX,
  type Profile,
  profileKey,
  profileOf,
} from './kinds.ts'
import { type Throttled, throttle } from './throttle.ts'
import { type FindPreview, VideoPreviews } from './video-previews.ts'

export type PreviewDecision = 'compressed' | 'waiting' | 'original'

export const RESCAN_DEBOUNCE_MS = 1500
export const HOLD_MS = 120_000
export const STATUS_INTERVAL_MS = 250
export const SERVED_INTERVAL_MS = 1000
const LEGACY_DIR = 'proxies'
const SCAN_BATCH = 8

export type Prober = (file: string) => Promise<VideoProbe | null>

export type Choice =
  | { kind: 'compressed'; file: string }
  | { kind: 'original'; pending: boolean }
  | { kind: 'unavailable' }

export interface ChooseOptions {
  remote: boolean
  version?: number
  signal?: AbortSignal
}

type Decision =
  | { kind: 'compressed'; file: string }
  | { kind: 'original' }
  | { kind: 'pending' }
  | { kind: 'unscanned' }

interface Entry {
  rel: string
  kind: MediaKind
  src: string
  profile: Profile
  key: string
  out: string
  marker: string
  sourceMtimeMs: number
}

interface Job {
  controller: AbortController
  key: string
}

interface ProbeRecord {
  size: number
  mtimeMs: number
  probe: VideoProbe | null
}

interface Failure {
  error: string
  sourceMtimeMs: number
  key: string
}

export interface CompressionManagerOptions {
  publicDir: string
  cacheDir: string
  descends?: (name: string) => boolean
  config: CompressionConfig
  probe: Prober
  encode?: Encoder
  findPreview?: FindPreview
  debounceMs?: number
  holdMs?: number
  statusIntervalMs?: number
  servedIntervalMs?: number
  onStatus?: (status: CompressionStatus) => void
  onServedChange?: (files: string[]) => number
}

const ORIGINAL: Decision = { kind: 'original' }
const PENDING: Decision = { kind: 'pending' }
const UNSCANNED: Decision = { kind: 'unscanned' }

async function mtimeOf(file: string) {
  const info = await stat(file).catch(() => null)
  return info?.isFile() ? info.mtimeMs : null
}

async function markNewer(file: string, sourceMtimeMs: number) {
  const mtime = await mtimeOf(file)
  if (mtime !== null && mtime > sourceMtimeMs) return
  const time = new Date(Math.floor(sourceMtimeMs) + 1)
  await utimes(file, time, time)
}

const everyDir = () => true

async function walkMedia(dir: string, base: string, out: string[], descends: (name: string) => boolean) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (descends(entry.name)) await walkMedia(full, base, out, descends)
    } else if ((entry.isFile() || entry.isSymbolicLink()) && kindOf(entry.name)) {
      out.push(path.relative(base, full).split(path.sep).join('/'))
    }
  }
  return out
}

function emptyQueues(): Record<MediaKind, Set<string>> {
  return { font: new Set(), image: new Set(), audio: new Set(), video: new Set() }
}

export class CompressionManager {
  readonly compressedDir: string
  private readonly probeFile: string
  private readonly legacyDir: string
  private readonly publicDir: string
  private readonly descends: (name: string) => boolean
  readonly previews = new VideoPreviews()
  private readonly findPreview?: FindPreview
  private starting: Promise<void> | null = null
  private selecting: Promise<Record<string, string>> | null = null
  private readonly probe: Prober
  private readonly encode: Encoder
  private readonly debounceMs: number
  private readonly holdMs: number
  private readonly statusThrottle: Throttled
  private readonly servedThrottle: Throttled
  private readonly servedChanges = new Set<string>()
  private config: CompressionConfig
  private entries = new Map<string, Entry>()
  private served = new Set<string>()
  private publishedAt = new Map<string, number>()
  private kept = new Set<string>()
  private queues = emptyQueues()
  private requested = new Set<string>()
  private waiters = new Map<string, Set<() => void>>()
  private running = new Map<string, Job>()
  private inFlight = new Set<Promise<void>>()
  private finished = new Map<string, { order: number; key: string; sourceMtimeMs: number }>()
  private finishes = 0
  private failed = new Map<string, Failure>()
  private probes = new Map<string, ProbeRecord>()
  private probesLoaded = false
  private scanned = false
  private scanning: Promise<void> | null = null
  private rescanRequested = false
  private watcher: FSWatcher | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private closed = false
  private idleWaiters: (() => void)[] = []

  constructor(options: CompressionManagerOptions) {
    this.publicDir = options.publicDir
    this.descends = options.descends ?? everyDir
    this.config = options.config
    this.findPreview = options.findPreview
    this.probe = options.probe
    this.encode = options.encode ?? defaultEncoder
    this.debounceMs = options.debounceMs ?? RESCAN_DEBOUNCE_MS
    this.holdMs = options.holdMs ?? HOLD_MS
    const { onStatus, onServedChange } = options
    this.statusThrottle = throttle(() => onStatus?.(this.status()), options.statusIntervalMs ?? STATUS_INTERVAL_MS)
    this.servedThrottle = throttle(() => {
      const files = [...this.servedChanges]
      this.servedChanges.clear()
      if (files.length === 0) return
      const version = onServedChange?.(files) ?? 0
      for (const rel of files) {
        if (this.served.has(rel)) this.publishedAt.set(rel, version)
      }
    }, options.servedIntervalMs ?? SERVED_INTERVAL_MS)
    this.compressedDir = path.join(options.cacheDir, 'compressed')
    this.probeFile = path.join(options.cacheDir, 'probe.json')
    this.legacyDir = path.join(options.cacheDir, LEGACY_DIR)
  }

  status(): CompressionStatus {
    const kinds = Object.fromEntries(
      MEDIA_KINDS.map((kind) => [kind, { total: 0, ready: 0 }]),
    ) as CompressionStatus['kinds']
    const pending: string[] = []
    let ready = 0
    for (const entry of this.entries.values()) {
      const done = this.served.has(entry.rel) || this.kept.has(entry.rel)
      kinds[entry.kind].total += 1
      if (done) {
        kinds[entry.kind].ready += 1
        ready += 1
      } else if (!this.failed.has(entry.rel)) {
        pending.push(entry.rel)
      }
    }
    return {
      enabled: this.config.enabled,
      scanning: this.scanning !== null,
      total: this.entries.size,
      ready,
      running: [...this.running.keys()],
      queued: MEDIA_KINDS.reduce((sum, kind) => sum + this.queues[kind].size, 0),
      pending,
      failed: [...this.failed]
        .filter(([rel]) => this.entries.has(rel))
        .map(([rel, failure]) => ({ path: rel, error: failure.error })),
      kinds,
    }
  }

  videoVersions() {
    this.selecting ??= this.selectVideos().finally(() => {
      this.selecting = null
    })
    return this.selecting
  }

  private async selectVideos() {
    await this.starting
    if (!this.scanned || this.timer) this.flushScan()
    await this.scanning
    const versions: Record<string, string> = {}
    const videos = [...this.entries.values()].filter((entry) => entry.kind === 'video')
    for (let i = 0; i < videos.length && !this.closed; i += SCAN_BATCH) {
      await Promise.all(
        videos.slice(i, i + SCAN_BATCH).map(async ({ rel }) => {
          const decision = await this.decide(rel)
          if (
            decision.kind !== 'compressed' &&
            (decision.kind !== 'pending' || !this.probes.get(rel)?.probe?.pixelFormat)
          )
            return
          const own = decision.kind === 'compressed' ? decision.file : null
          const version = await this.previews
            .select(this.publicDir, rel, own, this.findPreview, this.probe)
            .catch(() => null)
          if (version && !this.closed && this.config.enabled) versions[rel] = version
        }),
      )
    }
    return versions
  }

  publishedVersions(): Record<string, number> {
    return Object.fromEntries([...this.publishedAt].filter(([, version]) => version > 0))
  }

  async compressedFile(rel: string): Promise<string | null> {
    const decision = await this.decide(rel)
    return decision.kind === 'compressed' ? decision.file : null
  }

  async previewOf(rel: string): Promise<PreviewDecision> {
    const decision = await this.decide(rel)
    if (decision.kind === 'compressed') return 'compressed'
    return decision.kind === 'original' ? 'original' : 'waiting'
  }

  async choose(rel: string, options: ChooseOptions): Promise<Choice> {
    const deadline = Date.now() + this.holdMs
    for (;;) {
      const decision = await this.decide(rel)
      if (decision.kind === 'compressed') {
        if (options.remote || this.isPublished(rel, options.version ?? 0)) return decision
        return { kind: 'original', pending: true }
      }
      if (decision.kind === 'original') return { kind: 'original', pending: false }
      if (!options.remote) {
        this.requested.add(rel)
        if (decision.kind === 'unscanned' && !this.scanning && !this.timer) this.scheduleScan()
        return { kind: 'original', pending: true }
      }
      if (decision.kind === 'unscanned') this.flushScan()
      const outcome = await this.waitForChange(rel, deadline, options.signal)
      if (outcome !== 'changed') return { kind: 'unavailable' }
    }
  }

  configure(next: CompressionConfig) {
    const previous = this.config
    this.config = next
    if (this.closed) return
    if (!next.enabled) {
      if (previous.enabled) this.disable()
      return
    }
    if (!previous.enabled) {
      void this.scan()
      return
    }
    const changed = MEDIA_KINDS.filter(
      (kind) => profileKey(profileOf(kind, previous)) !== profileKey(profileOf(kind, next)),
    )
    if (changed.length === 0) {
      this.pump()
      return
    }
    this.dropKinds(new Set(changed))
    void this.scan()
  }

  start() {
    this.starting = this.cleanUp().then(() => {
      if (!this.closed) return this.scan()
    })
    try {
      this.watcher = watch(this.publicDir, { recursive: true }, (_, name) => {
        if (!name || this.watches(name.toString())) this.scheduleScan()
      })
      this.watcher.on('error', () => {})
    } catch {
      this.watcher = null
    }
  }

  private watches(name: string) {
    return name.split(/[\\/]/).slice(0, -1).every(this.descends)
  }

  scheduleScan() {
    if (this.closed) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      void this.scan()
    }, this.debounceMs)
  }

  scan(): Promise<void> {
    if (this.scanning) {
      this.rescanRequested = true
      return this.scanning
    }
    this.scanning = this.runScan().finally(() => {
      this.scanning = null
      this.emit()
      this.wakeAll()
      if (this.rescanRequested && !this.closed) {
        this.rescanRequested = false
        void this.scan()
      } else {
        this.checkIdle()
      }
    })
    this.emit()
    return this.scanning
  }

  whenIdle(): Promise<void> {
    if (this.isIdle()) return Promise.resolve()
    return new Promise((resolve) => this.idleWaiters.push(resolve))
  }

  async close() {
    this.closed = true
    if (this.timer) clearTimeout(this.timer)
    this.statusThrottle.cancel()
    this.servedThrottle.cancel()
    this.watcher?.close()
    this.queues = emptyQueues()
    for (const job of this.running.values()) job.controller.abort()
    this.wakeAll()
    await Promise.allSettled([this.starting, this.scanning, ...this.inFlight])
  }

  private flushScan() {
    if (this.closed) return
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (!this.scanning) void this.scan()
  }

  private async decide(rel: string): Promise<Decision> {
    const config = this.config
    const kind = kindOf(rel)
    if (!config.enabled || !kind || this.closed) return ORIGINAL
    const key = profileKey(profileOf(kind, config))
    const out = this.outputFor(rel, kind, key)
    const [source, outMtime, markerMtime] = await Promise.all([
      stat(path.join(this.publicDir, ...rel.split('/'))).catch(() => null),
      mtimeOf(out),
      mtimeOf(keepOriginalMarkerFor(this.compressedDir, rel, key)),
    ])
    if (config !== this.config) return this.decide(rel)
    if (!source?.isFile()) return ORIGINAL
    const known = this.probes.get(rel)
    if (known?.probe?.alpha && known.size === source.size && known.mtimeMs === source.mtimeMs) return ORIGINAL
    if (isFresh(outMtime, source.mtimeMs)) return { kind: 'compressed', file: out }
    if (isFresh(markerMtime, source.mtimeMs)) return ORIGINAL
    const failure = this.failed.get(rel)
    if (failure && failure.key === key && failure.sourceMtimeMs === source.mtimeMs) return ORIGINAL
    const entry = this.entries.get(rel)
    const scanPending = !this.scanned || this.scanning !== null || this.timer !== null
    const matches = entry !== undefined && entry.key === key && entry.sourceMtimeMs === source.mtimeMs
    if (matches && (this.isQueued(rel) || this.running.get(rel)?.key === key)) return PENDING
    if (entry || scanPending) return UNSCANNED
    return ORIGINAL
  }

  private isPublished(rel: string, version: number) {
    return !this.scanned || version >= (this.publishedAt.get(rel) ?? Number.POSITIVE_INFINITY)
  }

  private unserve(rel: string) {
    this.publishedAt.delete(rel)
    return this.served.delete(rel)
  }

  private outputFor(rel: string, kind: MediaKind, key: string) {
    return `${path.join(this.compressedDir, key, ...rel.split('/'))}${OUTPUT_EXTENSIONS[kind]}`
  }

  private waitForChange(rel: string, deadline: number, signal?: AbortSignal) {
    return new Promise<'changed' | 'timeout' | 'aborted'>((resolve) => {
      if (signal?.aborted) return resolve('aborted')
      const remaining = deadline - Date.now()
      if (remaining <= 0) return resolve('timeout')
      let set = this.waiters.get(rel)
      if (!set) {
        set = new Set()
        this.waiters.set(rel, set)
      }
      const waiters = set
      const finish = (outcome: 'changed' | 'timeout' | 'aborted') => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        waiters.delete(wake)
        if (waiters.size === 0 && this.waiters.get(rel) === waiters) this.waiters.delete(rel)
        resolve(outcome)
      }
      const wake = () => finish('changed')
      const onAbort = () => finish('aborted')
      const timer = setTimeout(() => finish('timeout'), remaining)
      signal?.addEventListener('abort', onAbort)
      waiters.add(wake)
      this.pump()
    })
  }

  private wake(rel: string) {
    for (const wake of [...(this.waiters.get(rel) ?? [])]) wake()
  }

  private wakeAll() {
    for (const rel of [...this.waiters.keys()]) this.wake(rel)
  }

  private abortRunning(filter: (rel: string) => boolean) {
    for (const [rel, job] of this.running) {
      if (filter(rel)) job.controller.abort()
    }
  }

  private dropKinds(kinds: Set<MediaKind>) {
    const dropped: string[] = []
    for (const entry of this.entries.values()) {
      if (!kinds.has(entry.kind)) continue
      if (this.unserve(entry.rel)) dropped.push(entry.rel)
      this.kept.delete(entry.rel)
      this.failed.delete(entry.rel)
      this.entries.delete(entry.rel)
    }
    for (const kind of kinds) this.queues[kind].clear()
    this.abortRunning((rel) => kinds.has(kindOf(rel) as MediaKind))
    if (dropped.length) this.servedChanged(dropped)
    this.emit()
    this.wakeAll()
  }

  private disable() {
    const dropped = [...this.served]
    this.queues = emptyQueues()
    this.requested.clear()
    this.abortRunning(() => true)
    this.entries = new Map()
    this.served.clear()
    this.publishedAt.clear()
    this.kept.clear()
    this.failed.clear()
    if (dropped.length) this.servedChanged(dropped)
    this.emit()
    this.wakeAll()
    this.checkIdle()
  }

  private isIdle() {
    return (
      !this.scanning &&
      !this.rescanRequested &&
      this.running.size === 0 &&
      MEDIA_KINDS.every((kind) => this.queues[kind].size === 0)
    )
  }

  private checkIdle() {
    if (!this.isIdle()) return
    const waiters = this.idleWaiters
    this.idleWaiters = []
    for (const resolve of waiters) resolve()
  }

  private emit() {
    if (!this.closed) this.statusThrottle.call()
  }

  private servedChanged(files: string[]) {
    if (files.length === 0 || this.closed) return
    for (const file of files) this.servedChanges.add(file)
    this.servedThrottle.call()
  }

  private async cleanUp() {
    await rm(this.legacyDir, { recursive: true, force: true }).catch(() => {})
    const walk = async (dir: string): Promise<void> => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
      for (const entry of entries) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) await walk(full)
        else if (entry.name.endsWith(PART_SUFFIX)) await rm(full, { force: true })
      }
    }
    await walk(this.compressedDir)
  }

  private async removeOtherProfiles(entry: Entry) {
    const dirs = await readdir(this.compressedDir, { withFileTypes: true }).catch(() => [])
    for (const dir of dirs) {
      if (!dir.isDirectory() || dir.name === entry.key) continue
      const base = path.join(this.compressedDir, dir.name, ...entry.rel.split('/'))
      await rm(`${base}${OUTPUT_EXTENSIONS[entry.kind]}`, { force: true })
      await rm(`${base}${KEEP_ORIGINAL_SUFFIX}`, { force: true })
    }
  }

  private async loadProbes() {
    if (this.probesLoaded) return
    this.probesLoaded = true
    try {
      const saved = JSON.parse(await readFile(this.probeFile, 'utf8')) as Record<string, ProbeRecord>
      for (const [rel, record] of Object.entries(saved)) {
        if (record.probe && hasAlphaPixels(record.probe.pixelFormat)) record.probe.alpha = true
        this.probes.set(rel, record)
      }
    } catch {}
  }

  private async saveProbes() {
    await mkdir(path.dirname(this.probeFile), { recursive: true })
    await writeFile(this.probeFile, JSON.stringify(Object.fromEntries(this.probes)))
  }

  private async probeFor(rel: string, file: string, size: number, mtimeMs: number) {
    const cached = this.probes.get(rel)
    if (cached && cached.size === size && cached.mtimeMs === mtimeMs) return { probe: cached.probe, changed: false }
    const probe = await this.probe(file)
    this.probes.set(rel, { size, mtimeMs, probe })
    return { probe, changed: true }
  }

  private async runScan() {
    const config = this.config
    const since = this.finishes
    if (!config.enabled) {
      this.entries = new Map()
      this.scanned = true
      return
    }
    await this.loadProbes()
    const files = await walkMedia(this.publicDir, this.publicDir, [], this.descends)
    const next = new Map<string, Entry>()
    let probesChanged = false
    for (let i = 0; i < files.length; i += SCAN_BATCH) {
      await Promise.all(
        files.slice(i, i + SCAN_BATCH).map(async (rel) => {
          const kind = kindOf(rel)
          const src = path.join(this.publicDir, ...rel.split('/'))
          const info = await stat(src).catch(() => null)
          if (!kind || !info?.isFile()) return
          if (kind === 'video') {
            const { probe, changed } = await this.probeFor(rel, src, info.size, info.mtimeMs)
            probesChanged ||= changed
            if (probe?.alpha) return
          }
          const profile = profileOf(kind, config)
          const key = profileKey(profile)
          next.set(rel, {
            rel,
            kind,
            src,
            profile,
            key,
            out: this.outputFor(rel, kind, key),
            marker: keepOriginalMarkerFor(this.compressedDir, rel, key),
            sourceMtimeMs: info.mtimeMs,
          })
        }),
      )
    }
    const present = new Set(files.filter((rel) => kindOf(rel) === 'video'))
    for (const rel of this.probes.keys()) {
      if (!present.has(rel)) {
        this.probes.delete(rel)
        probesChanged = true
      }
    }
    if (this.closed) return
    if (probesChanged) await this.saveProbes().catch(() => {})
    if (this.closed || config !== this.config) return
    const states = await Promise.all(
      [...next.values()].map(async (entry) => {
        const [outMtime, markerMtime] = await Promise.all([mtimeOf(entry.out), mtimeOf(entry.marker)])
        return { entry, outMtime, markerMtime }
      }),
    )
    if (this.closed || config !== this.config) return
    this.apply(next, states, since)
  }

  private finishedSince(entry: Entry, since: number) {
    const done = this.finished.get(entry.rel)
    return (
      done !== undefined &&
      done.order > since &&
      done.key === entry.key &&
      done.sourceMtimeMs === entry.sourceMtimeMs &&
      (this.served.has(entry.rel) || this.kept.has(entry.rel))
    )
  }

  private apply(
    next: Map<string, Entry>,
    states: { entry: Entry; outMtime: number | null; markerMtime: number | null }[],
    since: number,
  ) {
    const servedBefore = new Set(this.served)
    const firstScan = !this.scanned
    this.entries = new Map([...next].sort(([a], [b]) => a.localeCompare(b)))
    this.scanned = true
    this.queues = emptyQueues()
    for (const rel of [...this.requested]) {
      if (!next.has(rel)) this.requested.delete(rel)
    }
    this.abortRunning((rel) => this.running.get(rel)?.key !== next.get(rel)?.key)
    const pending: Entry[] = []
    for (const { entry, outMtime, markerMtime } of states) {
      if (this.running.get(entry.rel)?.key === entry.key || this.finishedSince(entry, since)) continue
      if (isFresh(outMtime, entry.sourceMtimeMs)) {
        this.served.add(entry.rel)
        if (firstScan) this.publishedAt.set(entry.rel, 0)
        this.kept.delete(entry.rel)
        this.failed.delete(entry.rel)
        continue
      }
      this.unserve(entry.rel)
      if (isFresh(markerMtime, entry.sourceMtimeMs)) {
        this.kept.add(entry.rel)
        this.failed.delete(entry.rel)
        continue
      }
      this.kept.delete(entry.rel)
      const failure = this.failed.get(entry.rel)
      if (failure && failure.key === entry.key && failure.sourceMtimeMs === entry.sourceMtimeMs) continue
      this.failed.delete(entry.rel)
      pending.push(entry)
    }
    for (const rel of [...this.served]) {
      if (!next.has(rel)) this.unserve(rel)
    }
    for (const rel of [...this.kept]) {
      if (!next.has(rel)) this.kept.delete(rel)
    }
    pending.sort((a, b) => a.rel.localeCompare(b.rel))
    for (const entry of pending) {
      if (this.running.get(entry.rel)?.key !== entry.key) this.queues[entry.kind].add(entry.rel)
    }
    const changed = [
      ...[...this.served].filter((rel) => !servedBefore.has(rel)),
      ...[...servedBefore].filter((rel) => !this.served.has(rel)),
    ]
    if (changed.length && !firstScan) this.servedChanged(changed)
    this.pump()
  }

  private isQueued(rel: string) {
    const kind = kindOf(rel)
    return kind !== null && this.queues[kind].has(rel)
  }

  private nextJob(): { rel: string; urgent: boolean } | null {
    for (const rel of this.waiters.keys()) {
      if (this.isQueued(rel)) return { rel, urgent: true }
    }
    for (const rel of this.requested) {
      if (this.isQueued(rel)) return { rel, urgent: false }
    }
    for (const kind of MEDIA_KINDS) {
      const [rel] = this.queues[kind]
      if (rel !== undefined) return { rel, urgent: false }
    }
    return null
  }

  private pump() {
    while (!this.closed && this.config.enabled) {
      const next = this.nextJob()
      if (!next) break
      const limit = this.config.concurrency + (next.urgent ? 1 : 0)
      if (this.running.size >= limit) break
      this.startJob(next.rel)
    }
    this.emit()
  }

  private startJob(rel: string) {
    const kind = kindOf(rel)
    if (kind) this.queues[kind].delete(rel)
    this.requested.delete(rel)
    const entry = this.entries.get(rel)
    if (!entry) return
    const job: Job = { controller: new AbortController(), key: entry.key }
    this.running.set(rel, job)
    const servedBefore = this.served.has(rel)
    const work: Promise<void> = this.compress(entry, job.controller.signal)
      .catch((error: Error) => {
        this.failed.set(rel, { error: tail(error.message), sourceMtimeMs: entry.sourceMtimeMs, key: entry.key })
      })
      .finally(() => {
        this.finished.set(rel, { order: ++this.finishes, key: entry.key, sourceMtimeMs: entry.sourceMtimeMs })
        if (this.running.get(rel) === job) this.running.delete(rel)
        if (!servedBefore && this.served.has(rel)) this.servedChanged([rel])
        this.wake(rel)
        this.pump()
        this.inFlight.delete(work)
        this.checkIdle()
      })
    this.inFlight.add(work)
  }

  private async compress(entry: Entry, signal: AbortSignal) {
    const before = await stat(entry.src).catch(() => null)
    if (!before || signal.aborted) return
    const part = entry.out + PART_SUFFIX
    await mkdir(path.dirname(entry.out), { recursive: true })
    if (signal.aborted) return
    const result = await this.encode(
      { kind: entry.kind, src: entry.src, out: part, profile: entry.profile },
      signal,
    ).catch((error: Error): EncodeResult => ({ ok: false, error: error.message }))
    const [after, partInfo] = await Promise.all([stat(entry.src).catch(() => null), stat(part).catch(() => null)])
    const unchanged = after !== null && after.mtimeMs === before.mtimeMs && after.size === before.size
    const current = this.entries.get(entry.rel)?.key === entry.key && this.config.enabled
    if (result.ok && partInfo && unchanged && current && !signal.aborted) {
      if (isSmaller(partInfo.size, before.size)) {
        await rename(part, entry.out)
        await markNewer(entry.out, before.mtimeMs)
        await rm(entry.marker, { force: true })
        this.served.add(entry.rel)
        this.kept.delete(entry.rel)
      } else {
        await rm(part, { force: true })
        await writeFile(entry.marker, '')
        await markNewer(entry.marker, before.mtimeMs)
        await rm(entry.out, { force: true })
        this.kept.add(entry.rel)
      }
      this.failed.delete(entry.rel)
      await this.removeOtherProfiles(entry)
      return
    }
    await rm(part, { force: true })
    if (signal.aborted || !current) return
    if (!result.ok) {
      this.failed.set(entry.rel, { error: tail(result.error), sourceMtimeMs: before.mtimeMs, key: entry.key })
    } else if (!partInfo) {
      this.failed.set(entry.rel, {
        error: copyOf(compressionCopy).noFile,
        sourceMtimeMs: before.mtimeMs,
        key: entry.key,
      })
    } else {
      this.scheduleScan()
    }
  }
}
