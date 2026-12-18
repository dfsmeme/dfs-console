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
}

class NetworkError extends Error {}

class Stop extends Error {}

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
  #hashing: Promise<void> | null = null
  #registering = Promise.resolve()
  #attempts = 0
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
    this.#pump()
  }

  stop() {
    this.#stopped = true
    this.#abort?.abort()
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
    for (const [id, live] of this.#live) {
      if (live.phase === 'retrying' || live.phase === 'waiting') this.#live.set(id, { ...live, phase: 'pending' })
    }
    this.#attempts = 0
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

  async #request<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response
    try {
      res = await this.#options.http.request(`${ASSETS_BASE}${path}`, init)
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw new Stop()
      throw new NetworkError((error as Error).message)
    }
    this.lastResponseAt = this.#now()
    if (res.status === 503 && !this.#stopped) await this.#ensureAssets()
    if (!res.ok) throw new NetworkError(copyOf(desktopUploadsCopy).serverStatus(res.status))
    return (await res.json()) as T
  }

  #json<T>(path: string, method: string, body?: unknown, signal?: AbortSignal) {
    return this.#request<T>(path, {
      method,
      signal,
      ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
    })
  }

  async #ensureAssets() {
    const http = this.#options.http
    const open = await http.request('/api/plugins/assets/open', { method: 'POST' }).catch(() => null)
    if (!open?.ok) return
    const plugin = (await open.json()) as { state: string }
    if (plugin.state !== 'starting') return
    const deadline = Date.now() + 15000
    while (!this.#stopped && Date.now() < deadline) {
      await sleep(250)
      const response = await http.request('/api/plugins')
      if (!response.ok) return
      const statuses = (await response.json()) as { pluginId: string; state: string }[]
      if (statuses.find((entry) => entry.pluginId === 'assets')?.state !== 'starting') return
    }
  }

  add(inputs: UploadInput[], target: UploadBatchTarget, pageIndexes: number[]) {
    const registration = this.#registering.then(() => this.#register(inputs, target, pageIndexes))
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
  ): Promise<DesktopUploadReply> {
    const items = await Promise.all(
      inputs.map(async (input, index) => {
        const source = input.path ?? (input.spool ? this.#options.store.spoolPath(input.spool) : null)
        const identity = source && !pageIndexes.includes(index) ? await identityOf(source) : null
        const sample = identity && source ? await sampleOf(source, identity.size).catch(() => null) : null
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
    await this.#ensureAssets()
    const created = await this.#json<CreateUploadBatchResponse>(ASSET_API.uploadBatches, 'POST', {
      target,
      projectId: target.projectId,
      folder: folderOf(inputs),
      backend: 'desktop',
      items: body.slice(0, UPLOAD_BATCH_LIMIT),
    })
    if (!created.ok) return { ok: false, error: created.error }
    if (target.kind === 'thread-selection' && !matchesUploadSelection(target, created))
      return { ok: false, error: copyOf(desktopUploadsCopy).selectionMismatch }
    const batchId = created.batch.id
    const sessions: UploadSession[] = [...created.items]
    for (let start = UPLOAD_BATCH_LIMIT; start < body.length; start += UPLOAD_BATCH_LIMIT) {
      const more = await this.#json<CreateUploadBatchResponse>(ASSET_API.uploadBatch(batchId, 'items'), 'POST', {
        items: body.slice(start, start + UPLOAD_BATCH_LIMIT),
      })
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

  #detach(entry: QueueEntry) {
    if (this.#active === entry) this.#abort?.abort()
    clearTimeout(this.#timers.get(entry.itemId))
    this.#timers.delete(entry.itemId)
    this.#entries = this.#entries.filter((candidate) => candidate !== entry)
    this.#live.delete(entry.itemId)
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
        this.#attempts = 0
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
      for (const entry of targets) if (entry.state === 'queued') entry.state = 'paused'
      if (this.#active && targets.includes(this.#active)) this.#abort?.abort()
      await this.#post(ref, 'pause')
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
    this.#attempts = 0
    this.#save()
    this.#pump()
  }

  async #restartLocal(entry: QueueEntry) {
    const source = this.#sourceOf(entry)
    const identity = source ? await identityOf(source).catch(() => null) : null
    if (!source || !identity) {
      this.#fail(entry, 'missing')
      return
    }
    if (this.#active === entry) this.#abort?.abort()
    entry.identity = identity
    entry.size = identity.size
    entry.sample = await sampleOf(source, identity.size).catch(() => null)
    entry.sha256 = null
    entry.state = 'queued'
    entry.problem = null
    entry.error = null
    entry.fixes = []
  }

  async reselect(itemId: string, path: string) {
    const entry = this.#entries.find((candidate) => candidate.itemId === itemId)
    if (!entry) return null
    const identity = await identityOf(path)
    const sample = identity ? await sampleOf(path, identity.size).catch(() => null) : null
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
    return this.#entries
      .filter((entry) => entry.state === 'queued')
      .filter((entry) => {
        const phase = this.#live.get(entry.itemId)?.phase
        return phase !== 'retrying' && phase !== 'waiting'
      })
      .sort((a, b) => a.priority - b.priority || a.addedAt - b.addedAt)[0]
  }

  #pump() {
    if (this.#stopped || this.#active) return
    if (this.#entries.some((entry) => entry.state === 'queued' && this.#live.get(entry.itemId)?.phase === 'retrying'))
      return
    const next = this.#next()
    if (!next) return
    this.#active = next
    this.#abort = new AbortController()
    void this.#run(next, this.#abort.signal).finally(() => {
      if (this.#active === next) this.#active = null
      this.#abort = null
      this.#options.onChange()
      this.#pump()
    })
  }

  #later(entry: QueueEntry, phase: 'retrying' | 'waiting', ms: number, problem: DesktopUploadProblem) {
    if (this.#stopped) return
    this.#setLive(entry, { phase, problem, speed: null })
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
      .filter((entry) => entry !== after && entry.state === 'queued' && !entry.sha256)
      .sort((a, b) => a.priority - b.priority || a.addedAt - b.addedAt)[0]
    const source = next && this.#sourceOf(next)
    if (!next || !source) return
    this.#hashing = hashFile(source)
      .then((hash) => {
        next.sha256 = hash
      })
      .catch(() => {})
      .finally(() => {
        this.#hashing = null
      })
  }

  async #run(entry: QueueEntry, signal: AbortSignal) {
    const source = this.#sourceOf(entry)
    try {
      if (!source || !entry.identity) return this.#fail(entry, 'missing')
      this.#setLive(entry, { phase: 'reading', problem: null })
      this.#options.onChange()
      const problem = await checkFile(source, entry.identity, entry.sample)
      if (signal.aborted) return
      if (problem === 'busy') return this.#later(entry, 'waiting', BUSY_RETRY_MS, 'busy')
      if (problem) return this.#fail(entry, problem)
      if (!entry.sha256) {
        if (this.#hashing) await this.#hashing
        if (!entry.sha256) entry.sha256 = await hashFile(source, signal)
      }
      if (signal.aborted) return
      const { session } = await this.#json<{ session: UploadSession | null }>(
        ASSET_API.uploadAction(entry.itemId, 'precheck'),
        'POST',
        { sha256: entry.sha256 },
        signal,
      )
      if (signal.aborted) return
      if (!session || session.state === 'done') return this.#drop(entry)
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
        const again = await checkFile(source, entry.identity, null)
        if (signal.aborted) return
        if (again === 'busy') return this.#later(entry, 'waiting', BUSY_RETRY_MS, 'busy')
        if (again) return this.#fail(entry, again)
        const length = Math.min(this.#chunk, entry.size - offset)
        const started = this.#now()
        const body = await this.#patch(entry, source, offset, length, signal)
        if (signal.aborted) return
        this.#attempts = 0
        if (body.ok) {
          this.#chunk = nextChunkSize(length, this.#now() - started)
          offset = body.session.offset
          this.#setLive(entry, { offset, sent: offset })
          if (body.session.state === 'done') return this.#drop(entry)
          if (this.#yieldTo(entry)) return this.#setLive(entry, { phase: 'pending', speed: null })
          continue
        }
        if (body.reason === 'offset' && body.session) {
          offset = body.session.offset
          continue
        }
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
      if (error instanceof Stop || signal.aborted) return
      if (error instanceof NetworkError || (error as Error).name === 'TypeError') {
        this.#attempts += 1
        return this.#later(entry, 'retrying', backoffMs(this.#attempts), 'offline')
      }
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'ENOENT') return this.#fail(entry, 'missing')
      if (code === 'ECHANGED') return this.#fail(entry, 'changed')
      if (code) return this.#later(entry, 'waiting', BUSY_RETRY_MS, 'busy')
      this.#attempts += 1
      this.#options.log((error as Error).message)
      return this.#later(entry, 'retrying', backoffMs(this.#attempts), 'offline')
    } finally {
      if (entry.state !== 'queued') this.#live.delete(entry.itemId)
      this.#save()
    }
  }

  #yieldTo(entry: QueueEntry) {
    const best = this.#next()
    return best !== undefined && best !== entry && best.priority < entry.priority
  }

  async #patch(entry: QueueEntry, source: string, offset: number, length: number, signal: AbortSignal) {
    const handle = await open(source, 'r')
    let sent = 0
    const started = this.#now()
    const stream = new ReadableStream<Uint8Array>({
      pull: async (controller) => {
        if (sent >= length) {
          controller.close()
          return
        }
        const piece = Buffer.alloc(Math.min(PIECE, length - sent))
        const { bytesRead } = await handle.read(piece, 0, piece.length, offset + sent)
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
    try {
      return await this.#request<UploadPatchResponse>(ASSET_API.upload(entry.itemId), {
        method: 'PATCH',
        headers: { [UPLOAD_OFFSET_HEADER]: String(offset), 'content-type': 'application/octet-stream' },
        body: stream,
        signal,
        duplex: 'half',
      } as RequestInit)
    } finally {
      await handle.close().catch(() => {})
    }
  }
}

export type { FileIdentity }
