import { open } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  ASSET_API,
  type CreateUploadBatchResponse,
  copyOf,
  UPLOAD_OFFSET_HEADER,
  type UploadBatchesResponse,
  type UploadPatchResponse,
  type UploadSession,
} from '@dfs/contracts'
import {
  backoffMs,
  type DesktopUploadAction,
  type DesktopUploadCancelResult,
  type DesktopUploadItem,
  type DesktopUploadPhase,
  type DesktopUploadProblem,
  type DesktopUploadRef,
  type DesktopUploadReply,
  matchesUploadSelection,
  nextChunkSize,
  UPLOAD_BATCH_LIMIT,
  UPLOAD_FIRST_CHUNK,
  UPLOAD_LEASE_MS,
  UPLOAD_MOVING_RETRY_MS,
  type UploadBatchTarget,
  uploadPriority,
} from '@dfs/contracts/uploads'
import { desktopUploadsCopy } from '../../copy/client/uploads.ts'
import { checkFile, type FileIdentity, hashFile, identityOf, sampleOf } from './files.ts'
import type { QueueEntry, QueueStore } from './store.ts'

export const ASSETS_BASE = '/plugins/assets/'
const BUSY_RETRY_MS = 30_000
const PAUSED_POLL_MS = 30_000
const PROGRESS_MS = 250
const IDLE_MS = 30_000
const PIECE = 256 * 1024

export interface UploadInput {
  name: string
  size: number
  lastModified: number
  type: string
  folderPath: string | null
  path: string | null
  spool: string | null
}

export interface EngineHttp {
  request(path: string, init?: RequestInit): Promise<Response>
}

export interface EngineOptions {
  connectionId: string
  store: QueueStore
  http: EngineHttp
  onChange: () => void
  log: (message: string) => void
  now?: () => number
}

interface Live {
  offset: number
  sent: number
  speed: number | null
  phase: DesktopUploadPhase
  problem: DesktopUploadProblem | null
  attempts?: number
  retriedAt?: number
}

class NetworkError extends Error {}

function verificationMs(size: number) {
  return Math.min(300_000, Math.floor(size / (16 * 1024 * 1024)) * 1000)
}

function matchesProgress(entry: QueueEntry, session: UploadSession) {
  return (
    session.id === entry.itemId &&
    session.size === entry.size &&
    Number.isSafeInteger(session.offset) &&
    session.offset >= 0 &&
    session.offset <= entry.size &&
    (session.state !== 'done' || session.offset === entry.size)
  )
}

async function watchProgress<T>(
  run: (signal: AbortSignal, progress: () => void) => Promise<T>,
  parent: AbortSignal,
  extraMs = 0,
): Promise<T> {
  parent.throwIfAborted()
  const controller = new AbortController()
  const signal = AbortSignal.any([parent, controller.signal])
  const timer = setTimeout(
    () => controller.abort(new NetworkError(copyOf(desktopUploadsCopy).stalled)),
    IDLE_MS + extraMs,
  )
  let rejectAbort: (reason: unknown) => void
  const interrupted = new Promise<never>((_, reject) => {
    rejectAbort = reject
  })
  const abort = () => rejectAbort(signal.reason)
  signal.addEventListener('abort', abort)
  try {
    return await Promise.race([interrupted, run(signal, () => timer.refresh())])
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
}

function inspectSource(source: string, signal: AbortSignal) {
  return watchProgress(async (current) => {
    const identity = await identityOf(source)
    current.throwIfAborted()
    const sample = identity ? await sampleOf(source, identity.size).catch(() => null) : null
    return { identity, sample }
  }, signal)
}

function folderOf(inputs: readonly { folderPath: string | null }[]) {
  const tops = new Set(inputs.map((input) => input.folderPath?.split('/')[0] ?? null))
  const [only] = [...tops]
  return tops.size === 1 && only ? only : null
}

function sameRef(entry: QueueEntry, ref: DesktopUploadRef) {
  if ('itemId' in ref) return entry.batchId === ref.batchId && entry.itemId === ref.itemId
  return 'batch' in ref ? entry.batchId === ref.batch : entry.itemId === ref.item
}

export class UploadEngine {
  readonly #options: EngineOptions
  readonly #now: () => number
  #entries: QueueEntry[]
  readonly #live = new Map<string, Live>()
  #active: QueueEntry | null = null
  #abort: AbortController | null = null
  readonly #timers = new Map<string, ReturnType<typeof setTimeout>>()
  #pausedTimer: ReturnType<typeof setInterval> | null = null
  #hashing: { entry: QueueEntry; controller: AbortController; done: Promise<void> } | null = null
  #lifetime = new AbortController()
  #offline: { id: string; attempts: number } | null = null
  #registering = Promise.resolve()
  #chunk = UPLOAD_FIRST_CHUNK
  #lastProgress = 0
  #stopped = false
  lastResponseAt = 0

  constructor(options: EngineOptions) {
    this.#options = options
    this.#now = options.now ?? Date.now
    this.#entries = options.store.load(options.connectionId)
  }

  get pending() {
    return this.#entries.filter((entry) => entry.state === 'queued').length
  }

  get failed() {
    return this.#entries.filter((entry) => entry.state === 'failed').length
  }

  get sending() {
    return this.#active !== null
  }

  spools() {
    return this.#entries.flatMap((entry) => (entry.spool ? [entry.spool] : []))
  }

  start() {
    this.#stopped = false
    this.#syncPausedPoll()
    this.wake()
  }

  stop() {
    this.#stopped = true
    this.#abort?.abort()
    this.#hashing?.controller.abort()
    this.#lifetime.abort()
    this.#lifetime = new AbortController()
    this.#clearTimers()
    if (this.#pausedTimer) clearInterval(this.#pausedTimer)
    this.#pausedTimer = null
  }

  #clearTimers() {
    for (const timer of this.#timers.values()) clearTimeout(timer)
    this.#timers.clear()
  }

  wake() {
    this.#clearTimers()
    this.#offline = null
    for (const [id, live] of this.#live) {
      if (live.phase === 'retrying' || live.phase === 'waiting')
        this.#live.set(id, { ...live, phase: 'pending', attempts: 0, problem: null })
    }
    this.#pump()
  }

  state(): DesktopUploadItem[] {
    return this.#entries.map((entry) => {
      const live = this.#live.get(entry.itemId)
      return {
        id: entry.itemId,
        batchId: entry.batchId,
        name: entry.folderPath ?? entry.name,
        size: entry.size,
        offset: live?.offset ?? 0,
        sent: live?.sent ?? 0,
        speed: live?.speed ?? null,
        phase: entry.state === 'failed' ? 'failed' : (live?.phase ?? 'pending'),
        problem: entry.state === 'failed' ? (entry.problem ?? null) : (live?.problem ?? null),
        error: entry.state === 'failed' ? entry.error : null,
        fixes: entry.state === 'failed' ? entry.fixes : [],
      }
    })
  }

  #save() {
    this.#options.store.save(this.#options.connectionId, this.#entries)
    this.#syncPausedPoll()
    this.#options.onChange()
  }

  #setLive(entry: QueueEntry, patch: Partial<Live>) {
    const current = this.#live.get(entry.itemId) ?? { offset: 0, sent: 0, speed: null, phase: 'pending', problem: null }
    this.#live.set(entry.itemId, { ...current, ...patch })
  }

  async #fetch<T>(path: string, init: RequestInit, signal: AbortSignal): Promise<T> {
    const plugin = !path.startsWith('/')
    const res = await this.#options.http.request(plugin ? ASSETS_BASE + path : path, { ...init, signal })
    signal.throwIfAborted()
    this.lastResponseAt = this.#now()
    this.#offline = null
    if (!res.ok) {
      void res.body?.cancel().catch(() => {})
      if (plugin && res.status === 503 && !this.#stopped) await this.#ensureAssets(signal)
      throw new NetworkError(copyOf(desktopUploadsCopy).serverStatus(res.status))
    }
    return (await res.json()) as T
  }

  #request<T>(path: string, init: RequestInit, extraMs = 0) {
    return watchProgress((signal) => this.#fetch<T>(path, init, signal), init.signal ?? this.#lifetime.signal, extraMs)
  }

  #json<T>(path: string, method: string, body?: unknown, signal?: AbortSignal, extraMs = 0) {
    return this.#request<T>(
      path,
      {
        method,
        signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
      },
      extraMs,
    )
  }

  async #ensureAssets(signal: AbortSignal) {
    const plugin = await this.#json<{ state: string }>('/api/plugins/assets/open', 'POST', undefined, signal)
    if (plugin.state !== 'starting') return
    const deadline = Date.now() + 15000
    while (!this.#stopped && Date.now() < deadline) {
      await sleep(250, undefined, { signal })
      const statuses = await this.#json<{ pluginId: string; state: string }[]>('/api/plugins', 'GET', undefined, signal)
      if (statuses.find((entry) => entry.pluginId === 'assets')?.state !== 'starting') return
    }
  }

  add(inputs: UploadInput[], target: UploadBatchTarget, pageIndexes: number[]) {
    const { signal } = this.#lifetime
    const registration = this.#registering.then(() => this.#register(inputs, target, pageIndexes, signal))
    this.#registering = registration.then(
      () => {},
      () => {},
    )
    return registration
  }

  async #register(
    inputs: UploadInput[],
    target: UploadBatchTarget,
    pageIndexes: number[],
    signal: AbortSignal,
  ): Promise<DesktopUploadReply> {
    signal.throwIfAborted()
    const items = await Promise.all(
      inputs.map(async (input, index) => {
        const source = input.path ?? (input.spool ? this.#options.store.spoolPath(input.spool) : null)
        const { identity, sample } =
          source && !pageIndexes.includes(index)
            ? await inspectSource(source, signal)
            : { identity: null, sample: null }
        return { input, source, identity, sample }
      }),
    )
    const body = items.map(({ input, sample }) => ({
      name: input.name,
      size: input.size,
      type: input.type,
      lastModified: input.lastModified,
      folderPath: input.folderPath,
      ...(sample ?? {}),
    }))
    await this.#ensureAssets(signal)
    const created = await this.#json<CreateUploadBatchResponse>(
      ASSET_API.uploadBatches,
      'POST',
      {
        target,
        projectId: target.projectId,
        folder: folderOf(inputs),
        backend: 'desktop',
        items: body.slice(0, UPLOAD_BATCH_LIMIT),
      },
      signal,
    )
    if (!created.ok) return { ok: false, error: created.error }
    if (target.kind === 'thread-selection' && !matchesUploadSelection(target, created))
      return { ok: false, error: copyOf(desktopUploadsCopy).selectionMismatch }
    const batchId = created.batch.id
    const sessions: UploadSession[] = [...created.items]
    for (let start = UPLOAD_BATCH_LIMIT; start < body.length; start += UPLOAD_BATCH_LIMIT) {
      const more = await this.#json<CreateUploadBatchResponse>(
        ASSET_API.uploadBatch(batchId, 'items'),
        'POST',
        {
          items: body.slice(start, start + UPLOAD_BATCH_LIMIT),
        },
        signal,
      )
      if (!more.ok) return { ok: false, error: more.error }
      sessions.push(...more.items)
    }
    const page = new Set(pageIndexes)
    const priority = uploadPriority(target)
    const retired = new Set(inputs.flatMap((input) => (input.spool ? [input.spool] : [])))
    sessions.forEach((session, index) => {
      const item = items[index]
      if (!item || session.batchId !== batchId) return
      const previous = this.#entries.find((entry) => entry.itemId === session.id)
      if (previous) {
        this.#detach(previous)
        if (previous.spool) retired.add(previous.spool)
      }
      if (session.state === 'done' || session.state === 'failed') return
      if (!item.identity || !item.source) {
        page.add(index)
        return
      }
      this.#entries.push({
        itemId: session.id,
        batchId,
        name: item.input.name,
        size: item.input.size,
        folderPath: item.input.folderPath,
        path: item.input.path,
        spool: item.input.spool,
        identity: item.identity,
        sample: item.sample,
        sha256: null,
        state: session.state === 'paused' ? 'paused' : 'queued',
        error: null,
        fixes: [],
        priority,
        addedAt: this.#now(),
      })
    })
    this.#save()
    for (const spool of this.spools()) retired.delete(spool)
    for (const spool of retired) this.#options.store.dropSpool(spool)
    this.#pump()
    return { ok: true, batchId, itemIds: sessions.map((session) => session.id), pageIndexes: [...page] }
  }

  #sourceOf(entry: QueueEntry) {
    return entry.path ?? (entry.spool ? this.#options.store.spoolPath(entry.spool) : null)
  }

  #interrupt(entry: QueueEntry) {
    if (this.#hashing?.entry === entry) this.#hashing.controller.abort()
    if (this.#active === entry) this.#abort?.abort()
    clearTimeout(this.#timers.get(entry.itemId))
    this.#timers.delete(entry.itemId)
    this.#live.delete(entry.itemId)
  }

  #detach(entry: QueueEntry) {
    this.#interrupt(entry)
    this.#entries = this.#entries.filter((candidate) => candidate !== entry)
  }

  #drop(entry: QueueEntry) {
    this.#detach(entry)
    if (entry.spool) this.#options.store.dropSpool(entry.spool)
  }

  #fail(entry: QueueEntry, problem: 'missing' | 'changed' | 'server', message?: string) {
    entry.state = 'failed'
    entry.problem = problem === 'server' ? null : problem
    entry.error = problem === 'server' ? (message ?? null) : null
    entry.fixes = problem === 'missing' ? ['reselect', 'remove'] : ['restart', 'remove']
    this.#live.delete(entry.itemId)
  }

  async act(action: DesktopUploadAction, ref: DesktopUploadRef): Promise<DesktopUploadCancelResult | undefined> {
    const targets = this.#entries.filter((entry) => sameRef(entry, ref))
    if (action === 'cancel') {
      if ('item' in ref) return 'unsupported'
      if (targets.length) {
        for (const entry of targets) this.#drop(entry)
        this.#save()
        this.#pump()
      }
      if ('batch' in ref) {
        await this.#json(ASSET_API.uploadBatch(ref.batch, 'cancel'), 'POST').catch(() => {})
        return
      }
      const reply = await this.#request<{ ok: boolean; cancelled: boolean }>(
        ASSET_API.uploadBatchItem(ref.batchId, ref.itemId),
        { method: 'DELETE' },
      ).catch(() => null)
      if (reply?.ok === true && typeof reply.cancelled === 'boolean')
        return reply.cancelled ? 'cancelled' : 'not-in-batch'
      return targets.length ? 'local-only' : 'failed'
    }
    if ('itemId' in ref) return
    if (action === 'pause') {
      for (const entry of targets) {
        if (entry.state !== 'queued') continue
        entry.state = 'paused'
        this.#interrupt(entry)
      }
      this.#save()
      this.#pump()
      await this.#post(ref, 'pause')
      return
    } else if (action === 'resume') {
      for (const entry of targets) if (entry.state === 'paused') entry.state = 'queued'
      await this.#post(ref, 'resume')
    } else if (action === 'retry') {
      for (const entry of targets) {
        if (entry.state !== 'failed') continue
        if (entry.fixes.includes('reselect')) continue
        entry.state = 'queued'
        entry.problem = null
        entry.error = null
      }
      await this.#post(ref, 'retry')
    } else if (action === 'restart') {
      for (const entry of targets) await this.#restartLocal(entry)
      for (const entry of targets) {
        const changed = { size: entry.size, lastModified: entry.identity?.mtimeMs, ...(entry.sample ?? {}) }
        await this.#json(ASSET_API.uploadAction(entry.itemId, 'restart'), 'POST', changed).catch(() => {})
      }
    }
    this.#save()
    this.#pump()
  }

  async #restartLocal(entry: QueueEntry) {
    const source = this.#sourceOf(entry)
    const { identity, sample } = source
      ? await inspectSource(source, this.#lifetime.signal)
      : { identity: null, sample: null }
    if (!source || !identity) {
      this.#fail(entry, 'missing')
      return
    }
    this.#interrupt(entry)
    entry.identity = identity
    entry.size = identity.size
    entry.sample = sample
    entry.sha256 = null
    entry.state = 'queued'
    entry.problem = null
    entry.error = null
    entry.fixes = []
  }

  async reselect(itemId: string, path: string) {
    const entry = this.#entries.find((candidate) => candidate.itemId === itemId)
    if (!entry) return null
    const { identity, sample } = await inspectSource(path, this.#lifetime.signal)
    const sameContent =
      identity?.size === entry.size &&
      (!entry.sample || (sample?.head === entry.sample.head && sample?.tail === entry.sample.tail))
    if (!identity || !sameContent) return 'mismatch' as const
    entry.path = path
    entry.identity = identity
    entry.sample = sample
    entry.state = 'queued'
    entry.problem = null
    entry.error = null
    entry.fixes = []
    this.#save()
    this.#pump()
    return 'matched' as const
  }

  async #post(ref: Exclude<DesktopUploadRef, { itemId: string }>, action: 'pause' | 'resume' | 'retry') {
    const path = 'batch' in ref ? ASSET_API.uploadBatch(ref.batch, action) : ASSET_API.uploadAction(ref.item, action)
    await this.#json(path, 'POST').catch(() => {})
  }

  clearFinished() {
    return this.#json(ASSET_API.uploadBatchesClear, 'POST').catch(() => {})
  }

  forget() {
    this.stop()
    for (const entry of [...this.#entries]) this.#drop(entry)
    this.#options.store.forget(this.#options.connectionId)
  }

  #syncPausedPoll() {
    const want = !this.#stopped && this.#entries.some((entry) => entry.state === 'paused')
    if (want && !this.#pausedTimer) {
      this.#pausedTimer = setInterval(() => void this.#refreshPaused(), PAUSED_POLL_MS)
    } else if (!want && this.#pausedTimer) {
      clearInterval(this.#pausedTimer)
      this.#pausedTimer = null
    }
  }

  async #refreshPaused() {
    const paused = new Set(this.#entries.filter((entry) => entry.state === 'paused'))
    const body = await this.#json<UploadBatchesResponse>(ASSET_API.uploadBatches, 'GET').catch(() => null)
    if (!body) return
    const batches = new Map(body.batches.map((batch) => [batch.id, batch]))
    let changed = false
    for (const entry of this.#entries) {
      if (!paused.has(entry) || entry.state !== 'paused') continue
      const batch = batches.get(entry.batchId)
      if (!batch) {
        this.#drop(entry)
        changed = true
      } else if (batch.counts.paused === 0) {
        entry.state = 'queued'
        changed = true
      }
    }
    if (changed) {
      this.#save()
      this.#pump()
    }
  }

  #next() {
    const queuedAt = (entry: QueueEntry) => this.#live.get(entry.itemId)?.retriedAt ?? entry.addedAt
    return this.#entries
      .filter((entry) => entry.state === 'queued')
      .filter((entry) => {
        const phase = this.#live.get(entry.itemId)?.phase
        return phase !== 'retrying' && phase !== 'waiting'
      })
      .sort((a, b) => a.priority - b.priority || queuedAt(a) - queuedAt(b))[0]
  }

  #pump() {
    if (this.#stopped || this.#active) return
    if (this.#offline && this.#timers.has(this.#offline.id)) return
    const next = this.#next()
    if (!next) return
    this.#active = next
    this.#abort = new AbortController()
    void this.#run(next, this.#abort.signal).finally(() => {
      if (this.#active === next) this.#active = null
      this.#abort = null
      this.#pump()
    })
  }

  #later(entry: QueueEntry, phase: 'retrying' | 'waiting', ms: number, problem: DesktopUploadProblem | null) {
    if (this.#stopped) return
    this.#setLive(entry, { phase, problem, speed: null, sent: this.#live.get(entry.itemId)?.offset ?? 0 })
    clearTimeout(this.#timers.get(entry.itemId))
    this.#timers.set(
      entry.itemId,
      setTimeout(() => {
        this.#timers.delete(entry.itemId)
        this.#setLive(entry, { phase: 'pending', problem: null })
        this.#pump()
      }, ms),
    )
  }

  #prehash(after: QueueEntry) {
    if (this.#hashing) return
    const next = this.#entries
      .filter(
        (entry) => entry !== after && entry.state === 'queued' && !entry.sha256 && !this.#timers.has(entry.itemId),
      )
      .sort((a, b) => a.priority - b.priority || a.addedAt - b.addedAt)[0]
    const source = next && this.#sourceOf(next)
    if (!next || !source) return
    const controller = new AbortController()
    const done = watchProgress((signal, progress) => hashFile(source, signal, progress), controller.signal)
      .then((hash) => {
        if (!controller.signal.aborted) next.sha256 = hash
      })
      .catch(() => {})
      .finally(() => {
        this.#hashing = null
      })
    this.#hashing = { entry: next, controller, done }
  }

  #retry(entry: QueueEntry, disconnected = false) {
    const attempts = ((disconnected ? this.#offline : this.#live.get(entry.itemId))?.attempts ?? 0) + 1
    if (disconnected) this.#offline = { id: entry.itemId, attempts }
    this.#setLive(entry, { attempts, retriedAt: this.#now() })
    this.#later(entry, 'retrying', backoffMs(attempts), 'offline')
  }

  async #run(entry: QueueEntry, signal: AbortSignal) {
    const source = this.#sourceOf(entry)
    try {
      if (!source || !entry.identity) return this.#fail(entry, 'missing')
      const identity = entry.identity
      this.#setLive(entry, { phase: 'reading', problem: null })
      this.#options.onChange()
      const problem = await watchProgress(() => checkFile(source, identity, entry.sample), signal)
      if (signal.aborted) return
      if (problem === 'busy') return this.#later(entry, 'waiting', BUSY_RETRY_MS, 'busy')
      if (problem) return this.#fail(entry, problem)
      if (!entry.sha256) {
        if (this.#hashing?.entry === entry) await this.#hashing.done
        if (!entry.sha256)
          entry.sha256 = await watchProgress((current, progress) => hashFile(source, current, progress), signal)
      }
      if (signal.aborted) return
      const { session } = await this.#json<{ session: UploadSession | null }>(
        ASSET_API.uploadAction(entry.itemId, 'precheck'),
        'POST',
        { sha256: entry.sha256 },
        signal,
        verificationMs(entry.size),
      )
      if (signal.aborted) return
      if (session === null) return this.#drop(entry)
      if (!session || !matchesProgress(entry, session)) return this.#retry(entry)
      if (session.batchId !== entry.batchId) return this.#drop(entry)
      if (session.state === 'done') return this.#drop(entry)
      if (session.state === 'finishing') return this.#later(entry, 'waiting', BUSY_RETRY_MS, null)
      if (session.state === 'paused') {
        entry.state = 'paused'
        return
      }
      if (session.state === 'failed') return this.#fail(entry, 'server', session.error ?? undefined)
      let offset = session.offset
      this.#setLive(entry, { phase: 'sending', offset, sent: offset })
      this.#prehash(entry)
      for (;;) {
        if (signal.aborted) return
        const again = await watchProgress(() => checkFile(source, identity, null), signal)
        if (signal.aborted) return
        if (again === 'busy') return this.#later(entry, 'waiting', BUSY_RETRY_MS, 'busy')
        if (again) return this.#fail(entry, again)
        const length = Math.min(this.#chunk, entry.size - offset)
        const started = this.#now()
        const body = await watchProgress(
          (current, progress) => this.#patch(entry, source, offset, length, current, progress),
          signal,
          offset + length === entry.size ? verificationMs(entry.size) : 0,
        )
        if (signal.aborted) return
        if (body.session && !matchesProgress(entry, body.session)) return this.#retry(entry)
        if (body.session && body.session.batchId !== entry.batchId) return this.#drop(entry)
        if (body.ok) {
          if (body.session.state === 'done') return this.#drop(entry)
          if (body.session.offset <= offset) return this.#retry(entry)
          this.#chunk = nextChunkSize(length, this.#now() - started)
          offset = body.session.offset
          this.#setLive(entry, { offset, sent: offset, attempts: 0 })
          if (this.#yieldTo(entry)) return this.#setLive(entry, { phase: 'pending', speed: null })
          continue
        }
        if (body.reason === 'offset' && body.session) return this.#retry(entry)
        if (body.reason === 'paused') {
          entry.state = 'paused'
          return
        }
        if (body.reason === 'gone') return this.#drop(entry)
        if (body.reason === 'leased') return this.#later(entry, 'waiting', UPLOAD_LEASE_MS, 'leased')
        if (body.reason === 'moving') return this.#later(entry, 'waiting', UPLOAD_MOVING_RETRY_MS, 'moving')
        return this.#fail(entry, 'server', body.error)
      }
    } catch (error) {
      if (signal.aborted) return
      if (error instanceof TypeError) return this.#retry(entry, true)
      if (error instanceof NetworkError) return this.#retry(entry)
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT') return this.#fail(entry, 'missing')
      if (code === 'ECHANGED') return this.#fail(entry, 'changed')
      if (code) return this.#later(entry, 'waiting', BUSY_RETRY_MS, 'busy')
      this.#options.log((error as Error).message)
      return this.#retry(entry)
    } finally {
      if (entry.state !== 'queued' && this.#entries.includes(entry)) this.#live.delete(entry.itemId)
      if (!this.#stopped) this.#save()
    }
  }

  #yieldTo(entry: QueueEntry) {
    const best = this.#next()
    return best !== undefined && best !== entry && best.priority < entry.priority
  }

  async #patch(
    entry: QueueEntry,
    source: string,
    offset: number,
    length: number,
    signal: AbortSignal,
    progress: () => void,
  ) {
    const handle = await open(source, 'r')
    let sent = 0
    const started = this.#now()
    const stream = new ReadableStream<Uint8Array>({
      pull: async (controller) => {
        signal.throwIfAborted()
        if (sent >= length) {
          controller.close()
          return
        }
        const piece = Buffer.alloc(Math.min(PIECE, length - sent))
        const { bytesRead } = await handle.read(piece, 0, piece.length, offset + sent)
        signal.throwIfAborted()
        progress()
        if (bytesRead === 0) {
          controller.error(Object.assign(new Error('short read'), { code: 'ECHANGED' }))
          return
        }
        sent += bytesRead
        controller.enqueue(piece.subarray(0, bytesRead))
        const now = this.#now()
        if (!signal.aborted && (now - this.#lastProgress >= PROGRESS_MS || sent >= length)) {
          this.#lastProgress = now
          const seconds = (now - started) / 1000
          this.#setLive(entry, { sent: offset + sent, speed: seconds > 0.5 ? sent / seconds : null })
          this.#options.onChange()
        }
      },
    })
    const close = () => handle.close().catch(() => {})
    signal.addEventListener('abort', close, { once: true })
    try {
      signal.throwIfAborted()
      return await this.#fetch<UploadPatchResponse>(
        ASSET_API.upload(entry.itemId),
        {
          method: 'PATCH',
          headers: { [UPLOAD_OFFSET_HEADER]: String(offset), 'content-type': 'application/octet-stream' },
          body: stream,
          duplex: 'half',
        } as RequestInit,
        signal,
      )
    } finally {
      signal.removeEventListener('abort', close)
      await close()
    }
  }
}

export type { FileIdentity }
