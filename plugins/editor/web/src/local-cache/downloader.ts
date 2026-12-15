import { copyOf } from '@dfs/contracts'
import {
  deleteLocalCacheFiles,
  evictionPlan,
  getLocalCacheFile,
  LOCAL_CACHE_CHUNK_BYTES,
  type LocalCacheFile,
  type LocalCachePersistence,
  listLocalCacheFiles,
  listLocalCachePath,
  localCacheKeyOf,
  newLocalCacheFileId,
  nextChunkRange,
  putLocalCacheFile,
  replaceLocalCacheFile,
  writeLocalCacheChunk,
} from '@dfs/contracts/local-cache'
import {
  isBorrowedVersion,
  isTransientMedia,
  keptHeaders,
  LOCAL_CACHE_DOWNLOAD_HEADER,
  parseContentRange,
  servesVersion,
} from '../../../shared/local-cache'
import { downloaderCopy } from '../copy/local-cache/downloader'
import { admission, type UsedShare, usedShare } from './admission'

export interface CacheOwner {
  plugin: string
  project: string
}

export interface CacheLimits {
  maxBytes: number
  maxAgeMs: number
}

export interface FrameSpan {
  from: number
  to: number
}

export interface CacheTarget {
  path: string
  spans: readonly FrameSpan[]
  seconds?: number
}

export type LengthOf = (path: string) => number | null | undefined

export interface DownloadSnapshot {
  stored: number
  total: number
  onDemand: number
  bytes: number
  maxBytes: number
  downloading: string | null
  problem: string | null
  persistence: LocalCachePersistence
}

export interface DownloaderDeps {
  db: IDBDatabase
  owner: CacheOwner
  scope?: string
  urlOf: (path: string) => string
  check: (paths: string[]) => Promise<Record<string, string | null>>
  fetch?: typeof fetch
  now?: () => number
  limits: CacheLimits
  retryMs?: number
  exclusive?: Exclusive
}

export type Exclusive = <T>(signal: AbortSignal, task: () => Promise<T>) => Promise<T>

type Outcome = 'complete' | 'missing' | 'retry' | 'pending' | 'too-big' | 'aborted' | 'lost' | 'stopped' | 'on-demand'

const RETRY_MS = 30_000
const LOST_RETRY_MS = 1000
const QUOTA_RELIEF_BYTES = 64 * LOCAL_CACHE_CHUNK_BYTES
const MAX_RESTARTS = 2

export const OVER_LIMIT = (): string => copyOf(downloaderCopy).overLimit
export const OUT_OF_SPACE = (): string => copyOf(downloaderCopy).noSpace

function isQuotaError(error: unknown) {
  return error instanceof DOMException && /quota/i.test(error.name)
}

function isAbort(error: unknown) {
  return error instanceof DOMException && error.name === 'AbortError'
}

function sumReceived(files: readonly LocalCacheFile[]) {
  return files.reduce((sum, file) => sum + file.received, 0)
}

export function distanceToSpans(spans: readonly FrameSpan[], frame: number) {
  let best = Number.POSITIVE_INFINITY
  for (const span of spans) {
    if (frame >= span.from && frame < span.to) return 0
    best = Math.min(best, frame < span.from ? span.from - frame : frame - (span.to - 1))
  }
  return best
}

export class LocalCacheDownloader {
  private targets: CacheTarget[] = []
  private settled = false
  private wants = new Set<string>()
  private playhead: () => number = () => 0
  private completed = new Map<string, string | null>()
  private skipped = new Map<string, number>()
  private active: { key: string; path: string; abort: AbortController } | null = null
  private paused = false
  private pumping = false
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private stopped: string | null = null
  private tooBig = new Set<string>()
  private lengthOf: LengthOf | null = null
  private sizes = new Map<string, number | null>()
  private bytes = 0
  private persistence: LocalCachePersistence = 'unknown'
  private disposed = false
  private listeners = new Set<() => void>()
  private snapshot: DownloadSnapshot
  private readonly db: IDBDatabase
  private readonly owner: CacheOwner
  private readonly scope: string
  private readonly urlOf: (path: string) => string
  private readonly check: (paths: string[]) => Promise<Record<string, string | null>>
  private readonly fetcher: typeof fetch
  private readonly now: () => number
  private readonly retryMs: number
  private readonly exclusive: Exclusive
  private limits: CacheLimits

  constructor(deps: DownloaderDeps) {
    this.db = deps.db
    this.owner = deps.owner
    this.scope = deps.scope ?? '/'
    this.urlOf = deps.urlOf
    this.check = deps.check
    this.fetcher = deps.fetch ?? ((input, init) => fetch(input, init))
    this.now = deps.now ?? Date.now
    this.retryMs = deps.retryMs ?? RETRY_MS
    this.exclusive = deps.exclusive ?? ((_signal, task) => task())
    this.limits = deps.limits
    this.snapshot = this.buildSnapshot()
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = () => this.snapshot

  async prepare() {
    const files = (await listLocalCacheFiles(this.db, this.owner)).filter(this.owns)
    const statics = files.filter((file) => file.kind === 'static' && file.etag !== null)
    const etags = statics.length ? await this.check([...new Set(statics.map((file) => file.path))]) : {}
    const validPaths = new Set<string>()
    const stale: LocalCacheFile[] = []
    const reversioned: LocalCacheFile[] = []
    for (const file of files) {
      if (file.kind !== 'static' || isBorrowedVersion(this.keyOf(file.path).version)) continue
      if (file.etag !== null && etags[file.path] === file.etag) {
        const { version } = this.keyOf(file.path)
        validPaths.add(file.path)
        if (file.version !== version) reversioned.push({ ...file, version })
        if (file.complete) this.completed.set(file.key, version)
      } else {
        stale.push(file)
      }
    }
    for (const file of files) {
      if (file.kind !== 'derived') continue
      const { version } = this.keyOf(file.path)
      if (!validPaths.has(file.path)) stale.push(file)
      else if (file.version !== version) reversioned.push({ ...file, version })
    }
    await deleteLocalCacheFiles(this.db, stale)
    for (const file of reversioned) await putLocalCacheFile(this.db, file)
    await this.evict()
    this.publish()
    this.pump()
  }

  setTargets(targets: CacheTarget[], playhead: () => number, settled = true) {
    const justSettled = settled && !this.settled
    if (justSettled) this.tooBig.clear()
    this.targets = targets
    this.playhead = playhead
    this.settled = settled
    const active = this.active
    if (settled && active && !this.isWanted(active.path)) active.abort.abort()
    this.stopOnDemand()
    this.publish()
    if (!justSettled) {
      this.pump()
      return
    }
    void this.evict()
      .catch(() => {})
      .then(() => {
        this.publish()
        this.pump()
      })
  }

  async want(path: string) {
    const { key } = this.keyOf(path)
    if (this.completed.has(key) && !(await getLocalCacheFile(this.db, key))?.complete) this.completed.delete(key)
    this.wants.add(path)
    this.publish()
    this.pump()
  }

  setLengths(lengthOf: LengthOf) {
    this.lengthOf = lengthOf
    this.stopOnDemand()
    this.publish()
    this.pump()
  }

  setLimits(limits: CacheLimits) {
    if (limits.maxBytes === this.limits.maxBytes && limits.maxAgeMs === this.limits.maxAgeMs) return
    const grew = limits.maxBytes > this.limits.maxBytes
    this.limits = limits
    if (grew) this.tooBig.clear()
    void this.evict().then(() => {
      this.publish()
      this.pump()
    })
  }

  setPersistence(persistence: LocalCachePersistence) {
    this.persistence = persistence
    this.publish()
  }

  async recheckPaths(paths: readonly string[]) {
    const changed = [...new Set(paths)]
    if (changed.length === 0) return
    if (this.active && changed.includes(this.active.path)) this.active.abort.abort()
    const etags = await this.check(changed).catch(() => null)
    for (const path of changed) {
      const { key, version } = this.keyOf(path)
      this.skipped.delete(key)
      const files = (await listLocalCachePath(this.db, this.owner.plugin, this.owner.project, path)).filter(this.owns)
      const stored = files.find((file) => file.kind === 'static')
      if (isBorrowedVersion(version)) continue
      if (etags && stored?.etag && etags[path] === stored.etag) {
        for (const file of files) {
          if (file.version !== version) await putLocalCacheFile(this.db, { ...file, version })
        }
        if (stored.complete) this.completed.set(key, version)
        continue
      }
      this.completed.delete(key)
      await deleteLocalCacheFiles(this.db, files)
      this.bytes = Math.max(0, this.bytes - sumReceived(files))
    }
    this.publish()
    this.pump()
  }

  async cleared() {
    this.active?.abort.abort()
    this.completed.clear()
    this.skipped.clear()
    this.tooBig.clear()
    this.bytes = sumReceived(await listLocalCacheFiles(this.db, { plugin: this.owner.plugin }))
    this.publish()
    this.pump()
  }

  dispose() {
    this.disposed = true
    this.active?.abort.abort()
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.listeners.clear()
  }

  private owns = (file: LocalCacheFile) => file.key.startsWith(this.scope)

  private shareOf(path: string): UsedShare {
    if (!this.lengthOf) return null
    const target = this.targets.find((item) => item.path === path)
    if (!target) return this.settled ? null : undefined
    return usedShare(target.seconds, this.lengthOf(path))
  }

  private sizeKey(path: string) {
    const { key, version } = this.keyOf(path)
    return `${key}\n${version ?? ''}`
  }

  private admissionOf(path: string) {
    if (isBorrowedVersion(this.keyOf(path).version)) return 'borrowed'
    return admission(this.shareOf(path), this.sizes.get(this.sizeKey(path)))
  }

  private isOnDemand(path: string) {
    return this.admissionOf(path) === 'on-demand'
  }

  private held(path: string) {
    const decision = this.admissionOf(path)
    return decision === 'borrowed' || decision === 'on-demand' || decision === 'wait'
  }

  private stopOnDemand() {
    if (this.active && this.held(this.active.path)) this.active.abort.abort()
  }

  private keyOf(path: string) {
    return localCacheKeyOf(new URL(this.urlOf(path)))
  }

  private isComplete(path: string) {
    const { key, version } = this.keyOf(path)
    return this.completed.has(key) && this.completed.get(key) === version
  }

  private isWanted(path: string) {
    return this.wants.has(path) || this.targets.some((target) => target.path === path)
  }

  private inUse = (file: LocalCacheFile) => {
    if (file.plugin !== this.owner.plugin || file.project !== this.owner.project) return false
    if (this.active?.key === file.key) return true
    if (file.kind === 'derived') return this.targets.some((target) => target.path === file.path)
    return this.isWanted(file.path) && file.key === this.keyOf(file.path).key
  }

  private pinned = (file: LocalCacheFile) =>
    this.inUse(file) || (!this.settled && file.plugin === this.owner.plugin && file.project === this.owner.project)

  private nextPath(): string | null {
    const now = this.now()
    const pending = (path: string) => {
      const { key } = this.keyOf(path)
      return !this.isComplete(path) && !this.tooBig.has(key) && (this.skipped.get(key) ?? 0) <= now && !this.held(path)
    }
    const frame = this.playhead()
    let best: { path: string; distance: number } | null = null
    for (const target of this.targets) {
      if (!pending(target.path)) continue
      const distance = distanceToSpans(target.spans, frame)
      if (!best || distance < best.distance || (distance === best.distance && target.path < best.path)) {
        best = { path: target.path, distance }
      }
    }
    if (best) return best.path
    for (const path of this.wants) if (pending(path)) return path
    return null
  }

  setPaused(paused: boolean) {
    this.paused = paused
    if (paused) {
      this.active?.abort.abort()
      this.publish()
    } else this.pump()
  }

  private pump() {
    if (this.paused || this.pumping || this.stopped || this.disposed) return
    this.pumping = true
    void (async () => {
      try {
        for (
          let path = this.nextPath();
          path && !this.paused && !this.stopped && !this.disposed;
          path = this.nextPath()
        ) {
          if (this.admissionOf(path) === 'measure') await this.measure(path)
          else await this.download(path)
        }
      } finally {
        this.pumping = false
        this.publish()
        this.scheduleRetry()
      }
    })()
  }

  private scheduleRetry() {
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = null
    const now = this.now()
    const next = Math.min(...[...this.skipped.values()].filter((until) => until > now && Number.isFinite(until)))
    if (!Number.isFinite(next) || this.disposed) return
    this.retryTimer = setTimeout(() => this.pump(), next - now)
  }

  private async measure(path: string) {
    const url = this.urlOf(path)
    const { key } = localCacheKeyOf(new URL(url))
    const abort = new AbortController()
    this.active = { key, path, abort }
    try {
      const response = await this.fetcher(url, {
        method: 'HEAD',
        signal: abort.signal,
        headers: { [LOCAL_CACHE_DOWNLOAD_HEADER]: '1' },
        cache: 'no-store',
        priority: 'low',
      } as RequestInit)
      if (response.status === 404 || response.status === 410) {
        this.skipped.set(key, Number.POSITIVE_INFINITY)
      } else if (!response.ok || isTransientMedia(response.headers)) {
        this.skipped.set(key, this.now() + this.retryMs)
      } else {
        const length = Number(response.headers.get('Content-Length') ?? Number.NaN)
        this.sizes.set(this.sizeKey(path), Number.isFinite(length) && length >= 0 ? length : null)
      }
    } catch {
      if (!abort.signal.aborted) this.skipped.set(key, this.now() + this.retryMs)
    } finally {
      this.active = null
    }
    this.publish()
  }

  private async download(path: string) {
    const url = this.urlOf(path)
    const { key, version } = localCacheKeyOf(new URL(url))
    const abort = new AbortController()
    this.active = { key, path, abort }
    this.publish()
    let outcome: Outcome
    try {
      outcome = await this.exclusive(abort.signal, () => this.fetchInto(url, key, version, path, abort.signal))
    } catch (error) {
      outcome = isAbort(error) ? 'aborted' : 'retry'
    }
    this.active = null
    if (outcome === 'complete') {
      this.completed.set(key, version)
      await this.evict().catch(() => {})
    } else if (outcome === 'missing') {
      this.skipped.set(key, Number.POSITIVE_INFINITY)
    } else if (outcome === 'too-big') {
      this.tooBig.add(key)
    } else if (outcome === 'retry' || outcome === 'pending') {
      this.skipped.set(key, this.now() + this.retryMs)
    } else if (outcome === 'lost') {
      this.skipped.set(key, this.now() + LOST_RETRY_MS)
    }
    this.publish()
  }

  private freshFile(key: string, version: string | null, path: string): LocalCacheFile {
    const now = this.now()
    return {
      key,
      id: newLocalCacheFileId(),
      plugin: this.owner.plugin,
      project: this.owner.project,
      path,
      kind: 'static',
      version,
      etag: null,
      contentType: 'application/octet-stream',
      headers: {},
      size: null,
      received: 0,
      complete: false,
      lastUsed: now,
      storedAt: now,
    }
  }

  private async startOver(key: string, version: string | null, path: string) {
    const file = this.freshFile(key, version, path)
    await replaceLocalCacheFile(this.db, file)
    return file
  }

  private async fetchInto(
    url: string,
    key: string,
    version: string | null,
    path: string,
    signal: AbortSignal,
  ): Promise<Outcome> {
    let file = await getLocalCacheFile(this.db, key)
    if (file && servesVersion(file, version)) return 'complete'
    const resumable = file && file.kind === 'static' && file.etag !== null && file.version === version
    if (!file || !resumable) file = await this.startOver(key, version, path)
    let restarts = 0
    for (;;) {
      if (signal.aborted) return 'aborted'
      if (file.size !== null) this.sizes.set(this.sizeKey(path), file.size)
      if (this.held(path)) return 'on-demand'
      const range = nextChunkRange(file)
      if (!range) return 'complete'
      const headers: Record<string, string> = {
        Range: `bytes=${range.start}-${range.end}`,
        [LOCAL_CACHE_DOWNLOAD_HEADER]: '1',
      }
      if (file.etag) headers['If-Range'] = file.etag
      const init = { headers, signal, cache: 'no-store', priority: 'low' } as RequestInit
      const response = await this.fetcher(url, init)
      if (isTransientMedia(response.headers)) {
        await response.body?.cancel()
        await deleteLocalCacheFiles(this.db, [file])
        return 'pending'
      }
      const etag = response.headers.get('ETag')
      if (response.status === 206) {
        const got = parseContentRange(response.headers.get('Content-Range'))
        const changed = (file.etag !== null && etag !== file.etag) || (file.size !== null && got?.size !== file.size)
        if (!got || got.start !== range.start || changed) {
          await response.body?.cancel()
          if (!changed || ++restarts > MAX_RESTARTS) return 'retry'
          file = await this.startOver(key, version, path)
          continue
        }
        const data = await response.blob()
        if (data.size !== got.end - got.start + 1) return 'retry'
        if (file.size === null && !(await this.ensureRoom(got.size, key))) {
          await deleteLocalCacheFiles(this.db, [file])
          return 'too-big'
        }
        const next = await this.writeChunk(
          {
            ...file,
            etag,
            size: got.size,
            contentType: response.headers.get('Content-Type') ?? file.contentType,
            headers: keptHeaders(response.headers),
            lastUsed: this.now(),
          },
          range.index,
          data,
        )
        if (!next) return this.stopped ? 'stopped' : 'lost'
        file = next
        continue
      }
      if (response.status === 200) {
        if (range.start > 0) {
          await response.body?.cancel()
          if (++restarts > MAX_RESTARTS) return 'retry'
          file = await this.startOver(key, version, path)
          continue
        }
        return this.storeWhole(file, response)
      }
      await response.body?.cancel()
      if (response.status === 416 && parseEmptyRange(response.headers.get('Content-Range'))) {
        return (await this.writeEmpty({ ...file, etag, size: 0 })) ? 'complete' : 'lost'
      }
      if (response.status === 204 || response.status === 404 || response.status === 410) {
        await deleteLocalCacheFiles(this.db, [file])
        return 'missing'
      }
      return 'retry'
    }
  }

  private async storeWhole(file: LocalCacheFile, response: Response): Promise<Outcome> {
    const data = await response.blob()
    if (!(await this.ensureRoom(data.size, file.key))) {
      await deleteLocalCacheFiles(this.db, [file])
      return 'too-big'
    }
    let current: LocalCacheFile | null = {
      ...file,
      etag: response.headers.get('ETag'),
      size: data.size,
      contentType: response.headers.get('Content-Type') ?? file.contentType,
      headers: keptHeaders(response.headers),
    }
    if (data.size === 0) return (await this.writeEmpty(current)) ? 'complete' : 'lost'
    for (let index = 0; current && index * LOCAL_CACHE_CHUNK_BYTES < data.size; index++) {
      const from = index * LOCAL_CACHE_CHUNK_BYTES
      current = await this.writeChunk(current, index, data.slice(from, from + LOCAL_CACHE_CHUNK_BYTES))
    }
    return current?.complete ? 'complete' : this.stopped ? 'stopped' : 'lost'
  }

  private async writeEmpty(file: LocalCacheFile) {
    const stored = await getLocalCacheFile(this.db, file.key)
    if (stored?.id !== file.id) return false
    await putLocalCacheFile(this.db, { ...file, received: 0, complete: true })
    return true
  }

  private async writeChunk(file: LocalCacheFile, index: number, data: Blob) {
    try {
      const written = await writeLocalCacheChunk(this.db, file, index, data)
      if (written) this.bytes += data.size
      return written
    } catch (error) {
      if (!isQuotaError(error)) throw error
    }
    await this.relieve(QUOTA_RELIEF_BYTES + data.size)
    try {
      const written = await writeLocalCacheChunk(this.db, file, index, data)
      if (written) this.bytes += data.size
      return written
    } catch (error) {
      if (!isQuotaError(error)) throw error
      this.stopped = OUT_OF_SPACE()
      return null
    }
  }

  private async relieve(bytes: number) {
    const all = await listLocalCacheFiles(this.db, { plugin: this.owner.plugin })
    const total = sumReceived(all)
    const plan = evictionPlan(all, {
      now: this.now(),
      maxBytes: Math.max(0, total - bytes),
      maxAgeMs: this.limits.maxAgeMs,
      pinned: this.pinned,
    })
    await this.drop(plan)
    this.bytes = total - sumReceived(plan)
  }

  private async ensureRoom(size: number, key: string) {
    const all = await listLocalCacheFiles(this.db, { plugin: this.owner.plugin })
    const others = all.filter((file) => file.key !== key)
    const pinnedBytes = sumReceived(others.filter(this.pinned))
    if (pinnedBytes + size > this.limits.maxBytes) return false
    const plan = evictionPlan(others, {
      now: this.now(),
      maxBytes: this.limits.maxBytes - size,
      maxAgeMs: this.limits.maxAgeMs,
      pinned: this.pinned,
    })
    await this.drop(plan)
    this.bytes = sumReceived(all) - sumReceived(plan)
    return true
  }

  private async evict() {
    const all = await listLocalCacheFiles(this.db, { plugin: this.owner.plugin })
    const now = this.now()
    const expired = evictionPlan(all, {
      now,
      maxBytes: Number.POSITIVE_INFINITY,
      maxAgeMs: this.limits.maxAgeMs,
      pinned: this.inUse,
    })
    const rest = all.filter((file) => !expired.includes(file))
    const plan = [
      ...expired,
      ...evictionPlan(rest, {
        now,
        maxBytes: this.limits.maxBytes,
        maxAgeMs: Number.POSITIVE_INFINITY,
        pinned: this.pinned,
      }),
    ]
    await this.drop(plan)
    this.bytes = sumReceived(all) - sumReceived(plan)
  }

  private async drop(files: readonly LocalCacheFile[]) {
    await deleteLocalCacheFiles(this.db, files)
    for (const file of files) {
      if (file.project === this.owner.project) this.completed.delete(file.key)
    }
  }

  private buildSnapshot(): DownloadSnapshot {
    const paths = new Set([...this.targets.map((target) => target.path), ...this.wants])
    let stored = 0
    let onDemand = 0
    let borrowed = 0
    let overLimit = false
    for (const path of paths) {
      if (isBorrowedVersion(this.keyOf(path).version)) borrowed += 1
      else if (this.isComplete(path)) stored += 1
      else if (this.isOnDemand(path)) onDemand += 1
      else if (this.tooBig.has(this.keyOf(path).key)) overLimit = true
    }
    return {
      stored,
      total: paths.size - onDemand - borrowed,
      onDemand,
      bytes: this.bytes,
      maxBytes: this.limits.maxBytes,
      downloading: this.paused ? null : (this.active?.path ?? null),
      problem: this.stopped ?? (overLimit ? OVER_LIMIT() : null),
      persistence: this.persistence,
    }
  }

  private publish() {
    if (this.disposed) return
    const next = this.buildSnapshot()
    const previous = this.snapshot
    if (
      next.stored === previous.stored &&
      next.total === previous.total &&
      next.onDemand === previous.onDemand &&
      next.bytes === previous.bytes &&
      next.maxBytes === previous.maxBytes &&
      next.downloading === previous.downloading &&
      next.problem === previous.problem &&
      next.persistence === previous.persistence
    ) {
      return
    }
    this.snapshot = next
    for (const listener of this.listeners) listener()
  }
}

function parseEmptyRange(header: string | null) {
  return header?.trim() === 'bytes */0'
}
