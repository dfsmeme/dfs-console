import {
  ASSET_API,
  type CreateUploadBatchResponse,
  copyOf,
  parseRemoteRef,
  UPLOAD_GRANT_HEADER,
  UPLOAD_OFFSET_HEADER,
  UPLOAD_SENDER_HEADER,
  type UploadBatchesResponse,
  type UploadBatchItemsResponse,
  type UploadBatchSummary,
  type UploadClaimResponse,
  type UploadEvent,
  type UploadItemInput,
  type UploadPatchResponse,
  type UploadSession,
  withDetail,
} from '@dfs/contracts'
import { isStalePageBody, STALE_PAGE_STATUS } from '@dfs/contracts/page-version'
import {
  backoffMs,
  type DesktopUploadFix,
  type DesktopUploadItem,
  type DesktopUploadProblem,
  type DesktopUploadReply,
  type DesktopUploadState,
  type DfsUploadsApi,
  desktopUploads,
  matchesUploadSelection,
  nextChunkSize,
  parseUploadBatchTarget,
  parseUploadTarget,
  UPLOAD_BATCH_LIMIT,
  UPLOAD_FIRST_CHUNK,
  UPLOAD_LEASE_MS,
  UPLOAD_MOVING_RETRY_MS,
  UPLOAD_SPEED_WINDOW_MS,
  type UploadCancelRef,
  type UploadTarget,
  uploadBatchTarget,
  uploadPriority,
  uploadSample,
} from '@dfs/contracts/uploads'
import { uploadCenterCopy } from '../copy/lib/upload-center'
import { type Closable, openEventSocket } from './event-socket'
import type { PickedFile } from './pick-files'
import { randomUuid } from './random-uuid'
import { sha256OfBlob } from './sha256'
import type { UploadBatchView } from './upload-format'
import { grantRead, type HandleStore, indexedDbHandles, pickedFromHandles, rootsOf } from './upload-handles'

export type BatchRef = { batch: string } | { item: string }

export type LocalPhase = 'pending' | 'reading' | 'sending' | 'retrying' | 'waiting' | 'failed'

export interface LocalItem {
  id: string
  selectionId?: string
  batchId: string
  name: string
  size: number
  sent: number
  speed: number | null
  phase: LocalPhase
  error: string | null
  fixes: DesktopUploadFix[]
  pageOnly: boolean
}

export interface HeldBatch {
  id: string
  target: UploadTarget
}

export interface UploadSnapshot {
  held: readonly HeldBatch[]
  loaded: boolean
  device: string | null
  batches: UploadBatchView[]
  items: Readonly<Record<string, UploadSession[]>>
  local: Readonly<Record<string, LocalItem>>
  localByBatch: ReadonlyMap<string, readonly LocalItem[]>
  moving: boolean
  error: string | null
  cancelWarning?: string | null
  resumable: readonly string[]
  unmatched: Readonly<Record<string, readonly UploadSession[]>>
  sender: string | null
}

export type ResumeOutcome = { ok: true; matched: number } | { ok: false }

export interface SubmitResult {
  batchId: string
  itemIds: (string | null)[]
}

interface Entry {
  generation?: number
  local: LocalItem
  state: UploadSession['state']
  file: File
  priority: number
  offset: number
  chunk: number
  attempts: number
  leasedUntil: number
  xhr: XMLHttpRequest | null
  timer: ReturnType<typeof setTimeout> | null
  hashed: boolean
}

interface Held extends HeldBatch {
  roots: readonly FileSystemHandle[]
  files: Map<string, { picked: PickedFile; index: number }>
  count: number
  phase: 'reading' | 'retrying' | 'failed'
  error: string | null
  attempts: number
  timer: ReturnType<typeof setTimeout> | null
  onResult?: (result: SubmitResult) => void
}

interface RelayAnswer {
  code?: unknown
  unreachable?: unknown
  refused?: unknown
  error?: unknown
}

const POLL_MS = 4000
const DESKTOP_READ_MS = 10_000
const DESKTOP_START_MS = 45_000

async function desktopPreparation<T>(work: Promise<T>, ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(copyOf(uploadCenterCopy).preparationTimeout)), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

let heldCount = 0

export interface UploadCenterOptions {
  base: string | ((generation?: number) => string)
  remote?: { projectId: string; check: (generation: number) => Promise<'current' | 'changed' | 'offline'> }
  ensure?: () => Promise<void>
  events?: boolean
  hashFirst?: boolean
  holdOffline?: boolean
  offlineText?: () => string
  onNetworkError?: () => void
  onCancelWarning?: (message: string) => void
  live?: boolean
  desktop?: DfsUploadsApi | null
  handles?: HandleStore | null
  sender?: string
}

class NetworkError extends Error {}

class Refused extends Error {
  readonly code?: unknown

  constructor(message: string, code?: unknown) {
    super(message)
    this.code = code
  }
}

export class UploadBatchNotCreated extends Refused {}

class RequestNotExecuted extends Refused {}

function selectionProblem(detail?: string) {
  return withDetail(copyOf(uploadCenterCopy).selectionUnsupported, detail)
}

const SENDER_KEY = 'dfs-upload-sender'

function pageSender() {
  try {
    const saved = sessionStorage.getItem(SENDER_KEY)
    if (saved) return saved
  } catch {
    return randomUuid()
  }
  const fresh = randomUuid()
  try {
    sessionStorage.setItem(SENDER_KEY, fresh)
  } catch {}
  return fresh
}

type PatchOutcome = { kind: 'response'; body: UploadPatchResponse } | { kind: 'aborted' }

const SAMPLE_CONCURRENCY = 4

async function mapLimit<T, R>(values: readonly T[], limit: number, run: (value: T) => Promise<R>) {
  const out: R[] = new Array(values.length)
  let next = 0
  const worker = async () => {
    while (next < values.length) {
      const index = next++
      out[index] = await run(values[index] as T)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, worker))
  return out
}

function problemText(problem: DesktopUploadProblem | null) {
  const copy = copyOf(uploadCenterCopy)
  switch (problem) {
    case 'missing':
      return copy.missing
    case 'changed':
      return copy.changed
    case 'busy':
      return copy.busy
    case 'offline':
      return copy.offline
    case 'moving':
      return copy.storageMoving
    case 'leased':
      return copy.leased
    default:
      return null
  }
}

export function uploadFolder(files: readonly PickedFile[]) {
  const folders = new Set(files.map((file) => file.folderPath?.split('/')[0] ?? null))
  const [only] = [...folders]
  return folders.size === 1 && only ? only : null
}

export async function itemInputOf({ file, folderPath }: PickedFile): Promise<UploadItemInput> {
  const sample = await uploadSample(file).catch(() => ({}))
  return {
    name: file.name,
    size: file.size,
    type: file.type,
    lastModified: file.lastModified,
    folderPath,
    ...sample,
  }
}

export function batchTarget(batch: Pick<UploadBatchSummary, 'target'>): UploadTarget | null {
  return parseUploadTarget(batch.target)
}

function isWaiting(item: UploadSession) {
  return item.state === 'queued' || item.state === 'uploading' || item.state === 'paused'
}

export function unfinishedOf(batch: UploadBatchSummary) {
  return batch.counts.queued + batch.counts.paused
}

export function uploadPhase(batch: UploadBatchSummary, item?: UploadSession, local?: LocalItem) {
  if (item?.state === 'done' || (batch.state === 'done' && batch.counts.done === batch.counts.total)) return 'done'
  if (item?.state === 'failed' || local?.phase === 'failed') return 'failed'
  if (item?.state === 'paused' || batch.state === 'paused' || (!batch.counts.queued && batch.counts.paused))
    return 'paused'
  if (item?.state === 'finishing' || (local?.phase === 'sending' && local.sent >= local.size)) return 'finishing'
  return local?.phase ?? 'pending'
}

interface DesktopHandoff {
  known: Set<string>
  target: string
  sizes: Map<number, number>
  batchId?: string
}

function desktopHandoff(files: readonly PickedFile[], target: UploadTarget, known: Iterable<string>): DesktopHandoff {
  const sizes = new Map<number, number>()
  let bytes = 0
  for (const [index, { file }] of files.entries()) {
    bytes += file.size
    if ((index + 1) % UPLOAD_BATCH_LIMIT === 0 || index + 1 === files.length) sizes.set(index + 1, bytes)
  }
  return { known: new Set(known), target: JSON.stringify(parseUploadTarget(target)), sizes }
}

interface ClosingItems {
  total: number
  done: Set<string>
  finishing: Map<string, string>
}

function awaitingSummary(batch: UploadBatchSummary, items?: UploadSession[], closing?: ClosingItems) {
  if (items) return items.length === batch.counts.total && items.every((item) => !isWaiting(item))
  return !!closing && closing.done.size + closing.finishing.size === batch.counts.total
}

interface SpeedSample {
  first: number
  last: number
  received: number
  sent: number
}

export class UploadCenter {
  readonly #base: (generation?: number) => string
  readonly #remote: UploadCenterOptions['remote']
  readonly #ensure: () => Promise<void>
  readonly #events: boolean
  readonly #hashFirst: boolean
  readonly #holdOffline: boolean
  readonly #offlineText: () => string
  readonly #onNetworkError: () => void
  readonly #held = new Map<string, Held>()
  #poll: ReturnType<typeof setInterval> | null = null
  readonly #entries = new Map<string, Entry>()
  readonly #listeners = new Set<() => void>()
  readonly #doneListeners = new Set<(item: UploadSession) => void>()
  #batches = new Map<string, UploadBatchSummary>()
  readonly #restored = new WeakSet<UploadBatchSummary>()
  readonly #samples = new Map<string, SpeedSample>()
  readonly #closing = new Map<string, ClosingItems>()
  #disconnected = false
  #items: Record<string, UploadSession[]> = {}
  #device: string | null = null
  #listRevision = 0
  readonly #registrations = new Set<Set<string>>()
  readonly #cancelling = new Set<Extract<UploadCancelRef, { itemId: string }>>()
  readonly #moved = new Map<string, Set<string>>()
  #loaded = false
  #moving = false
  #error: string | null = null
  #active: Entry | null = null
  #runId = 0
  #snapshot: UploadSnapshot
  #started = false
  #socket: Closable | null = null
  #watchers = 0
  #reload: ReturnType<typeof setTimeout> | null = null
  #reloads = 0
  readonly #desktop: DfsUploadsApi | null
  readonly #onCancelWarning: UploadCenterOptions['onCancelWarning']
  #cancelWarning: string | null = null
  #canCancelBatchItem: boolean | null = null
  readonly #desktopAdds = new Set<DesktopHandoff>()
  readonly #desktopChecks = new Set<string>()
  readonly #pendingDetails = new Map<string, Promise<void> | null>()
  #canUploadSelections = false
  #desktopRevision = 0
  #desktopItems: DesktopUploadItem[] = []
  #desktopReady: Promise<void> | null = null
  readonly #handles: HandleStore | null
  #resumable = new Set<string>()
  #unmatched = new Map<string, Set<string>>()
  #handlesLoaded: Promise<void> | null = null
  readonly #sender: string

  constructor(options: UploadCenterOptions) {
    this.#remote = options.remote
    this.#onCancelWarning = options.onCancelWarning
    const base = options.base
    this.#base = typeof base === 'string' ? () => base : base
    this.#ensure = options.ensure ?? (async () => {})
    this.#events = options.events !== false
    this.#hashFirst = options.hashFirst === true
    this.#holdOffline = options.holdOffline === true
    this.#offlineText = options.offlineText ?? (() => copyOf(uploadCenterCopy).offline)
    this.#onNetworkError = options.onNetworkError ?? (() => {})
    const live = options.live !== false && typeof window !== 'undefined'
    this.#sender = options.sender ?? (live ? pageSender() : randomUuid())
    this.#desktop = options.desktop !== undefined ? options.desktop : live ? desktopUploads() : null
    this.#handles = this.#desktop
      ? null
      : options.handles !== undefined
        ? options.handles
        : live
          ? indexedDbHandles()
          : null
    this.#snapshot = this.#build()
    if (live) {
      this.#start()
      if (!options.ensure) void this.refresh()
    }
  }

  get desktop() {
    return this.#desktop !== null
  }

  onOpenPanel(listener: () => void) {
    return this.#desktop?.onOpenPanel(listener) ?? (() => {})
  }

  #listenDesktop() {
    const desktop = this.#desktop
    if (!desktop || this.#desktopReady) return this.#desktopReady
    desktop.onState((state) => this.#setDesktop(state))
    this.#desktopReady = this.#readDesktop(desktop)
    return this.#desktopReady
  }

  async #readDesktop(desktop: DfsUploadsApi) {
    const revision = ++this.#desktopRevision
    const state = await desktopPreparation(desktop.state(), DESKTOP_READ_MS).catch(() => null)
    if (revision !== this.#desktopRevision) return
    if (state) this.#setDesktop(state)
    else if (this.#desktopChecks.size) {
      this.#desktopChecks.clear()
      this.#emit()
    }
  }

  #setDesktop({ items, canCancelBatchItem, canUploadSelections }: DesktopUploadState) {
    this.#desktopRevision++
    this.#desktopChecks.clear()
    this.#canCancelBatchItem = canCancelBatchItem === true
    this.#canUploadSelections = canUploadSelections === true
    const before = new Set(this.#desktopItems.map((item) => item.id))
    this.#desktopItems = items
    const now = new Set(items.map((item) => item.id))
    const left = [...before].some((id) => !now.has(id))
    this.#emit()
    if (left) void this.refresh()
  }

  #url(path: string, generation?: number) {
    return `${this.#base(generation)}${path}`
  }

  #generation(target: UploadTarget | null, restored = false) {
    const value = target?.kind === 'thread' ? target.grantGeneration : undefined
    const remote = this.#remote
    if (
      remote &&
      (!value ||
        !Number.isSafeInteger(value) ||
        value < 1 ||
        (target?.projectId !== remote.projectId &&
          (!restored || target?.projectId !== parseRemoteRef(remote.projectId)?.id)))
    )
      throw new Refused(copyOf(uploadCenterCopy).grantChanged)
    return value
  }

  async #checkGrant(generation: number) {
    if (!this.#remote) return
    const status = await this.#remote.check(generation).catch(() => 'offline')
    if (status === 'offline') throw new NetworkError(this.#offlineText())
    if (status !== 'current') throw new RequestNotExecuted(copyOf(uploadCenterCopy).grantChanged)
  }

  #start() {
    if (this.#started) return
    this.#started = true
    void this.#listenDesktop()
    window.addEventListener('online', () => this.#wakeRetries())
    window.addEventListener('beforeunload', (event) => {
      if (!this.hasLocalWork()) return
      event.preventDefault()
      event.returnValue = copyOf(uploadCenterCopy).leaveWhileUploading
    })
    window.addEventListener('focus', () => {
      if (this.#loaded || this.#wantsSocket()) void this.refresh()
    })
  }

  watch() {
    this.#watchers += 1
    void this.refresh()
    this.#syncSocket()
    return () => {
      this.#watchers -= 1
      if (!this.#watchers) this.#cancelWarning = null
      this.#syncSocket()
    }
  }

  #wantsSocket() {
    if (this.#watchers > 0 || this.#entries.size || this.#desktopItems.length || this.#held.size) return true
    for (const batch of this.#batches.values()) if (batch.state !== 'done' && !this.#restored.has(batch)) return true
    return false
  }

  #syncSocket() {
    if (!this.#started) return
    const want = this.#wantsSocket()
    if (!this.#events) {
      if (want && !this.#poll) {
        this.#poll = setInterval(() => {
          if (this.#held.size && !this.#batches.size && !this.#entries.size) return
          void this.refresh()
        }, POLL_MS)
      } else if (!want && this.#poll) {
        clearInterval(this.#poll)
        this.#poll = null
      }
      return
    }
    if (want && !this.#socket) {
      this.#socket = openEventSocket<UploadEvent | { type: 'storage'; moving: boolean }>({
        path: () => this.#url('api/events'),
        healthPath: this.#url(ASSET_API.health),
        onMessage: (event) => this.#onEvent(event),
        onDrop: () => {
          this.#disconnected = true
          this.#emit()
        },
        onOpen: (reconnected) => {
          const interrupted = this.#disconnected
          this.#disconnected = false
          if (reconnected) void this.refresh()
          else if (interrupted) this.#emit()
        },
      })
    } else if (!want && this.#socket) {
      this.#socket.close()
      this.#socket = null
    }
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  snapshot = () => this.#snapshot

  onDone(listener: (item: UploadSession) => void) {
    this.#doneListeners.add(listener)
    return () => {
      this.#doneListeners.delete(listener)
    }
  }

  hasLocalWork() {
    for (const entry of this.#entries.values()) if (entry.local.phase !== 'failed') return true
    return [...this.#held.values()].some((held) => held.phase !== 'failed')
  }

  heldIds() {
    return [...this.#entries.keys()]
  }

  #handingOff(batch: UploadBatchSummary) {
    if (batch.backend !== 'desktop' || batch.deviceId !== this.#device) return false
    if (this.#desktopChecks.has(batch.id)) return true
    for (const add of this.#desktopAdds) {
      if (add.batchId) {
        if (add.batchId === batch.id) return true
        continue
      }
      if (add.known.has(batch.id) || add.sizes.get(batch.counts.total) !== batch.bytes.total) continue
      if (JSON.stringify(batchTarget(batch)) === add.target) return true
    }
    return false
  }

  #measure(batch: UploadBatchSummary, locals: LocalItem[] | undefined, now: number): UploadBatchView {
    const { id, bytes, counts } = batch
    if (batch.state !== 'active' || !counts.queued) {
      this.#samples.delete(id)
      return batch.speed ? { ...batch, speed: 0 } : batch
    }
    const items = this.#items[id]
    const closing = this.#closing.get(id)
    const phase = (local: LocalItem) => {
      if (closing?.done.has(local.id)) return 'done'
      if (closing?.finishing.has(local.id)) return 'finishing'
      const item = items?.find((item) => item.id === local.id)
      if (!item && items?.length === counts.total) return 'pending'
      return uploadPhase(batch, item, local)
    }
    const sending = locals?.filter((local) => local.phase === 'sending' && phase(local) === 'sending')
    const verifying = sending?.length
      ? undefined
      : (items?.find((item) => item.state === 'finishing')?.name ??
        closing?.finishing.values().next().value ??
        locals?.find((local) => local.phase === 'sending' && phase(local) === 'finishing')?.name)
    const failedHere = locals?.filter((local) => local.phase === 'failed' && this.#entries.has(local.id))
    const localFailures = failedHere?.length
      ? Math.min(
          counts.queued,
          items
            ? items.filter(
                (item) =>
                  (item.state === 'queued' || item.state === 'uploading') &&
                  this.#entries.get(item.id)?.local.phase === 'failed',
              ).length
            : failedHere.length,
        )
      : 0
    const view = {
      ...batch,
      counts: localFailures
        ? { ...counts, failed: counts.failed + localFailures, queued: counts.queued - localFailures }
        : counts,
      sendingId: sending?.[0]?.id,
      verifying,
      awaitingSummary: awaitingSummary(batch, items, closing),
      handingOff: !locals && this.#handingOff(batch),
    }
    const transferring = sending ? sending.length > 0 : batch.leased && !view.awaitingSummary && !verifying
    const speed = Math.max(batch.speed, sending?.reduce((sum, item) => sum + (item.speed ?? 0), 0) ?? 0)
    if (
      speed <= 0 ||
      bytes.received >= bytes.total ||
      !transferring ||
      this.#moving ||
      this.#disconnected ||
      this.#error
    ) {
      this.#samples.delete(id)
      return { ...view, speed: 0 }
    }
    const sent = sending?.reduce((sum, item) => sum + item.sent, 0) ?? 0
    const received = bytes.received
    const last = this.#samples.get(id)
    const stale = last && now - last.last > UPLOAD_SPEED_WINDOW_MS
    if (last && sent === last.sent && received === last.received) {
      if (stale) return { ...view, speed: 0 }
      return { ...view, speed, sampleMs: last.last - last.first }
    }
    const reset = !last || stale || sent < last.sent || received < last.received
    const first = reset ? now : last.first
    this.#samples.set(id, { first, last: now, received, sent })
    return { ...view, speed, sampleMs: now - first }
  }

  #build(): UploadSnapshot {
    const local: Record<string, LocalItem> = {}
    const byBatch = new Map<string, LocalItem[]>()
    const addLocal = (item: LocalItem) => {
      local[item.id] = item
      const entries = byBatch.get(item.batchId)
      if (entries) entries.push(item)
      else byBatch.set(item.batchId, [item])
    }
    for (const entry of this.#entries.values()) addLocal({ ...entry.local, pageOnly: this.#desktop !== null })
    for (const held of this.#held.values()) {
      const { target, phase, error } = held
      for (const [id, { picked, index }] of held.files) {
        addLocal({
          id,
          ...(target.kind === 'thread' && target.selectionIds && { selectionId: target.selectionIds[index] }),
          batchId: held.id,
          name: picked.file.name,
          size: picked.file.size,
          sent: 0,
          speed: null,
          phase,
          error,
          fixes: [],
          pageOnly: true,
        })
      }
    }
    for (const item of this.#desktopItems) {
      if (local[item.id] || this.#moved.get(item.batchId)?.has(item.id)) continue
      const { offset: _, problem, ...rest } = item
      addLocal({ ...rest, error: problemText(problem) ?? item.error, pageOnly: false })
    }
    for (const id of this.#samples.keys()) if (!this.#batches.has(id)) this.#samples.delete(id)
    for (const [id, closing] of this.#closing) {
      const batch = this.#batches.get(id)
      if (this.#items[id] || batch?.state !== 'active' || batch.counts.total !== closing.total) this.#closing.delete(id)
    }
    const now = performance.now()
    const batches = [...this.#batches.values()].map((batch) => this.#measure(batch, byBatch.get(batch.id), now))
    return {
      held: [...this.#held.values()].map((held) => ({ id: held.id, target: held.target })),
      loaded: this.#loaded,
      device: this.#device,
      batches: batches.sort((a, b) => a.createdAt - b.createdAt),
      items: { ...this.#items },
      local,
      localByBatch: byBatch,
      moving: this.#moving,
      error: this.#error,
      cancelWarning: this.#cancelWarning,
      resumable: [...this.#resumable],
      unmatched: this.#unmatchedNow(),
      sender: this.#device ? `${this.#device}#${this.#sender}` : null,
    }
  }

  #unmatchedNow() {
    const out: Record<string, UploadSession[]> = {}
    for (const [batchId, ids] of this.#unmatched) {
      const left = (this.#items[batchId] ?? []).filter(
        (item) => ids.has(item.id) && isWaiting(item) && !this.#entries.has(item.id),
      )
      if (left.length) out[batchId] = left
      else if (this.#items[batchId]) this.#unmatched.delete(batchId)
    }
    return out
  }

  #emit() {
    this.#syncSocket()
    this.#snapshot = this.#build()
    for (const listener of this.#listeners) listener()
  }

  async #json<T>(path: string, init?: RequestInit, source?: number | Entry, current?: () => boolean): Promise<T> {
    const generation = typeof source === 'object' ? source.generation : source
    if (generation !== undefined) await this.#checkGrant(generation)
    if (current && !current()) throw new DOMException('', 'AbortError')
    if (typeof source === 'object' && this.#active !== source) throw new DOMException('', 'AbortError')
    let res: Response
    try {
      res = await fetch(this.#url(path, generation), {
        cache: 'no-store',
        signal: this.#desktop && !init?.method ? AbortSignal.timeout(DESKTOP_READ_MS) : undefined,
        credentials: 'same-origin',
        ...init,
        headers: {
          ...(init?.body ? { 'content-type': 'application/json' } : {}),
          ...(generation === undefined ? {} : { [UPLOAD_GRANT_HEADER]: String(generation) }),
        },
      })
    } catch (error) {
      this.#onNetworkError()
      throw new NetworkError((error as Error).message)
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: unknown } | null
      if (res.status === STALE_PAGE_STATUS && isStalePageBody(body) && typeof body.error === 'string')
        throw new RequestNotExecuted(body.error)
      if (res.status >= 400 && res.status < 500 && typeof body?.error === 'string')
        throw new Refused(body.error, res.status)
      if (res.status >= 500) this.#onNetworkError()
      throw new NetworkError(copyOf(uploadCenterCopy).serverStatus(res.status))
    }
    const body = (await res.json()) as T
    this.#relayed(body)
    return body
  }

  #relayed(body: unknown) {
    const answer = body as RelayAnswer | null
    if (answer?.unreachable === true) {
      this.#onNetworkError()
      throw new NetworkError(typeof answer.error === 'string' ? answer.error : this.#offlineText())
    }
    if (answer?.refused === true) throw new Refused(typeof answer.error === 'string' ? answer.error : '', answer.code)
  }

  #loadHandles() {
    const handles = this.#handles
    if (!handles || this.#handlesLoaded) return this.#handlesLoaded
    this.#handlesLoaded = handles
      .batches()
      .then((ids) => {
        for (const id of ids) this.#resumable.add(id)
      })
      .catch(() => {})
    return this.#handlesLoaded
  }

  #forgetHandles(batchId: string) {
    if (!this.#resumable.delete(batchId)) return
    void this.#handles?.remove(batchId).catch(() => {})
  }

  #pruneHandles() {
    for (const id of [...this.#resumable]) {
      const batch = this.#batches.get(id)
      if (!batch || unfinishedOf(batch) === 0) this.#forgetHandles(id)
    }
  }

  async restoreSelections(
    generation: number,
    threads: readonly string[],
    selections: readonly string[],
    current: () => boolean,
  ) {
    const remote = this.#remote
    if (!remote || !selections.length || !Number.isSafeInteger(generation) || generation < 1 || !current()) return
    const project = parseRemoteRef(remote.projectId)?.id
    await this.#loadHandles()
    if (!current()) return
    const { device, batches } = await this.#json<UploadBatchesResponse>(
      ASSET_API.uploadBatches,
      undefined,
      generation,
      current,
    )
    if (!current()) return
    if (!device?.trim() || !project || (this.#device && this.#device !== device))
      throw new Refused(copyOf(uploadCenterCopy).grantChanged)
    const wanted = new Set(selections)
    const found = new Map<UploadBatchSummary, { before?: UploadSession[]; retained: UploadSession[] }>()
    for (const batch of batches) {
      const target = batchTarget(batch)
      if (
        batch.deviceId !== device ||
        target?.kind !== 'thread' ||
        target.grantGeneration !== generation ||
        (target.projectId !== project && target.projectId !== remote.projectId) ||
        !threads.includes(target.threadKey) ||
        !target.selectionIds?.some((id) => wanted.has(id))
      )
        continue
      if (!current()) return
      const before = this.#items[batch.id]
      const items = await this.#batchItems(batch.id, generation, current)
      if (!current() || (this.#device && this.#device !== device)) return
      const ids = target.selectionIds
      const retained = items.filter(
        (item) => item.batchId === batch.id && item.projectId === project && wanted.has(ids[item.ordinal]),
      )
      if (retained.length) found.set(batch, { before, retained })
    }
    for (const [batch, { before, retained }] of found) {
      if (before !== this.#items[batch.id]) continue
      const known = this.#batches.get(batch.id)
      if (
        known &&
        (known.deviceId !== device || JSON.stringify(batchTarget(known)) !== JSON.stringify(batchTarget(batch)))
      )
        continue
      this.#device = device
      if (!this.#batches.has(batch.id)) {
        this.#batches.set(batch.id, batch)
        this.#restored.add(batch)
      }
      this.#items[batch.id] = [
        ...(before ?? []).filter((item) => !retained.some((entry) => entry.id === item.id)),
        ...retained,
      ]
    }
    this.#emit()
  }

  async refresh() {
    if (this.#remote || this.#desktop) this.#listRevision++
    const revision = this.#listRevision
    void this.#listenDesktop()
    await this.#loadHandles()
    try {
      const body = await this.#json<UploadBatchesResponse>(ASSET_API.uploadBatches)
      if (revision !== this.#listRevision) return
      if (this.#remote && (typeof body.device !== 'string' || !body.device.trim())) {
        this.#device = null
        throw new Refused(copyOf(uploadCenterCopy).grantChanged)
      }
      this.#device = body.device
      this.#batches = new Map(body.batches.map((batch) => [batch.id, batch]))
      for (const id of this.#moved.keys()) if (!this.#batches.has(id)) this.#moved.delete(id)
      this.#pruneHandles()
      for (const id of new Set([...Object.keys(this.#items), ...this.#pendingDetails.keys()])) {
        this.#pendingDetails.delete(id)
        if (this.#batches.has(id)) void this.loadItems(id)
        else delete this.#items[id]
      }
      this.#loaded = true
      this.#error = null
      if (!Object.keys(this.#items).length && !this.#pendingDetails.size) this.#reloads = 0
    } catch (error) {
      if (revision !== this.#listRevision) return
      this.#error = (error as Error).message
      this.#reloadLater()
    }
    this.#emit()
  }

  #reloadLater() {
    if (this.#reload || (!this.#pendingDetails.size && !this.#wantsSocket())) return
    this.#reloads += 1
    this.#reload = setTimeout(() => {
      this.#reload = null
      void this.refresh()
    }, backoffMs(this.#reloads))
  }

  loadItems(batchId: string): Promise<void> {
    if (!this.#desktop) return this.#readItems(batchId)
    const pending = this.#pendingDetails.get(batchId)
    if (pending) return pending
    const read = this.#readItems(batchId, (): boolean => this.#pendingDetails.get(batchId) === read)
    this.#pendingDetails.set(batchId, read)
    return read
  }

  async #readItems(batchId: string, current?: () => boolean) {
    const previous = this.#items[batchId]
    let all: UploadSession[]
    try {
      all = await this.#batchItems(batchId)
    } catch {
      if (current && !current()) return
      if (this.#desktop) this.#pendingDetails.set(batchId, null)
      this.#reloadLater()
      return
    }
    if (current && !current()) return
    this.#pendingDetails.delete(batchId)
    if ((this.#desktop || this.#remote) && !this.#batches.has(batchId)) return
    if (previous !== this.#items[batchId]) {
      if (this.#desktop && this.#missingDetails(batchId)) {
        this.#pendingDetails.set(batchId, null)
        this.#reloadLater()
      }
      return
    }
    this.#reloads = 0
    this.#items[batchId] = all
    this.#emit()
  }

  #missingDetails(batchId: string) {
    const batch = this.#batches.get(batchId)
    const items = this.#items[batchId]
    return (
      !items ||
      items.length !== batch?.counts.total ||
      (batch.state === 'done' && items.some((item) => isWaiting(item) || item.state === 'finishing'))
    )
  }

  #isThreadSelection(batchId: string) {
    const batch = this.#batches.get(batchId)
    const target = batch && batch.deviceId === this.#device ? batchTarget(batch) : null
    return target?.kind === 'thread' && !!target.selectionIds
  }

  forgetItems(batchId: string) {
    if (this.#isThreadSelection(batchId)) return
    for (const item of this.#items[batchId] ?? []) this.#setClosing(batchId, item.id, item)
    this.#pendingDetails.delete(batchId)
    delete this.#items[batchId]
    this.#emit()
  }

  #onEvent(event: UploadEvent | { type: 'storage'; moving: boolean }) {
    if (event.type === 'storage') {
      this.#moving = event.moving
      if (event.moving) this.#holdAll()
      else this.#wakeRetries()
      this.#emit()
      return
    }
    if (event.type === 'uploads-changed') {
      if (event.batch) {
        this.#batches.set(event.batchId, event.batch)
        if (
          this.#desktop &&
          event.batch.state === 'done' &&
          this.#isThreadSelection(event.batchId) &&
          this.#missingDetails(event.batchId)
        ) {
          this.#pendingDetails.delete(event.batchId)
          void this.loadItems(event.batchId)
        }
      } else {
        this.#batches.delete(event.batchId)
        this.#pendingDetails.delete(event.batchId)
        this.#moved.delete(event.batchId)
        delete this.#items[event.batchId]
        for (const entry of this.#entries.values()) if (entry.local.batchId === event.batchId) this.#drop(entry)
      }
      this.#pruneHandles()
      this.#emit()
      return
    }
    if (event.type === 'upload-item') this.#applyItem(event.item)
  }

  #wasMoved(item: UploadSession | null) {
    return !!item?.batchId && this.#moved.get(item.batchId)?.has(item.id) === true
  }

  #removeItem(batchId: string, id: string) {
    const list = this.#items[batchId]
    if (list) this.#items[batchId] = list.filter((item) => item.id !== id)
    else this.#setClosing(batchId, id, null)
  }

  #setClosing(batchId: string, id: string, item: UploadSession | null) {
    let closing = this.#closing.get(batchId)
    if (!closing) {
      const batch = this.#batches.get(batchId)
      if (batch?.state !== 'active' || (item?.state !== 'finishing' && item?.state !== 'done')) return
      closing = { total: batch.counts.total, done: new Set(), finishing: new Map() }
      this.#closing.set(batchId, closing)
    }
    if (item?.state === 'done') closing.done.add(id)
    else closing.done.delete(id)
    if (item?.state === 'finishing') closing.finishing.set(id, item.name)
    else closing.finishing.delete(id)
    const size = closing.done.size + closing.finishing.size
    if (!size || size > closing.total) this.#closing.delete(batchId)
  }

  #applyItem(item: UploadSession) {
    if (this.#wasMoved(item)) return
    if (item.batchId) {
      const list = this.#items[item.batchId]
      if (!list && item.state === 'done' && this.#isThreadSelection(item.batchId)) {
        this.#items[item.batchId] = [item]
        void this.loadItems(item.batchId)
      } else if (list) {
        const index = list.findIndex((entry) => entry.id === item.id)
        if (list[index]?.state === 'done' && item.state !== 'done' && this.#isThreadSelection(item.batchId)) return
        const next = [...list]
        if (index >= 0) next[index] = item
        else next.push(item)
        this.#items[item.batchId] = next
      } else this.#setClosing(item.batchId, item.id, item)
    }
    const entry = this.#entries.get(item.id)
    if (entry && entry.local.batchId === item.batchId) {
      entry.state = item.state
      if (item.state === 'done') this.#drop(entry)
      else if (item.state === 'paused' || item.state === 'failed') this.#stop(entry, 'pending')
      else if (item.state === 'queued' || item.state === 'uploading') {
        if (entry.local.phase === 'failed') entry.local.phase = 'pending'
        this.#pump()
      }
    }
    if (item.state === 'done') for (const listener of this.#doneListeners) listener(item)
    this.#emit()
  }

  async submit(
    files: readonly PickedFile[],
    target: UploadTarget,
    roots: readonly FileSystemHandle[] = rootsOf(files),
  ): Promise<SubmitResult> {
    target = { ...target }
    if (target.kind === 'thread') {
      const parsed = parseUploadBatchTarget(uploadBatchTarget(target), files.length)
      if (parsed === 'old-page' || !parsed) throw new UploadBatchNotCreated(selectionProblem())
      if (parsed.kind === 'thread-selection') target.selectionIds = parsed.selectionIds
    }
    if (this.#desktop) return this.#submitDesktop(this.#desktop, files, target)
    if (!this.#holdOffline) return this.#create(files, target, roots)
    try {
      return await this.#create(files, target, roots)
    } catch (error) {
      if (!(error instanceof NetworkError)) throw error
      return this.#holdBatch(files, target, roots)
    }
  }

  #holdBatch(files: readonly PickedFile[], target: UploadTarget, roots: readonly FileSystemHandle[]) {
    const id = `held-${++heldCount}`
    const held: Held = {
      id,
      target,
      roots,
      files: new Map(files.map((picked, index) => [`${id}-${index}`, { picked, index }])),
      count: files.length,
      phase: 'retrying',
      error: this.#offlineText(),
      attempts: 1,
      timer: null,
    }
    this.#held.set(id, held)
    this.#retryHeldLater(held)
    this.#emit()
    return { batchId: id, itemIds: [...held.files.keys()] }
  }

  onHeldResult(heldId: string, listener: (result: SubmitResult) => void) {
    const held = this.#held.get(heldId)
    if (held) held.onResult = listener
  }

  #settleHeld(held: Held, result: SubmitResult) {
    const listener = held.onResult
    held.onResult = undefined
    listener?.(result)
  }

  #retryHeldLater(held: Held) {
    if (held.timer) clearTimeout(held.timer)
    held.timer = setTimeout(() => void this.#flushHeld(held), backoffMs(held.attempts))
  }

  async #flushHeld(held: Held) {
    if (held.timer) clearTimeout(held.timer)
    held.timer = null
    if (!this.#held.has(held.id) || held.phase !== 'retrying') return
    const kept = [...held.files]
    held.phase = 'reading'
    held.error = null
    this.#emit()
    let result: SubmitResult
    try {
      const target = held.target
      const selectionIds = target.kind === 'thread' ? target.selectionIds : undefined
      result = await this.#create(
        kept.map(([, entry]) => entry.picked),
        target.kind === 'thread' && selectionIds
          ? { ...target, selectionIds: kept.map(([, { index }]) => selectionIds[index]) }
          : target,
        held.roots,
        (index) => !held.files.has(kept[index][0]),
      )
    } catch (error) {
      if (!this.#held.has(held.id)) {
        this.#settleHeld(held, { batchId: held.id, itemIds: [] })
        return
      }
      held.attempts += 1
      const retry = !(error instanceof Refused)
      held.phase = retry ? 'retrying' : 'failed'
      held.error = error instanceof NetworkError ? this.#offlineText() : (error as Error).message
      if (retry) this.#retryHeldLater(held)
      else this.#settleHeld(held, { batchId: held.id, itemIds: [] })
      this.#emit()
      return
    }
    const itemIds = new Array<string | null>(held.count).fill(null)
    kept.forEach(([, entry], index) => {
      itemIds[entry.index] = result.itemIds[index]
    })
    this.#held.delete(held.id)
    this.#settleHeld(held, { batchId: result.batchId, itemIds })
    this.#emit()
  }

  #ownershipChanged(id: string) {
    for (const changed of this.#registrations) changed.add(id)
  }

  #markMoved(batchId: string, id: string) {
    const moved = this.#moved.get(batchId) ?? new Set<string>()
    moved.add(id)
    this.#moved.set(batchId, moved)
    this.#setClosing(batchId, id, null)
  }

  #transfer(batchId: string, owned: Map<string, UploadSession>, priority: number) {
    for (const [previous, items] of Object.entries(this.#items)) {
      if (previous === batchId) continue
      const kept = items.filter((item) => {
        if (!owned.has(item.id)) return true
        this.#markMoved(previous, item.id)
        return false
      })
      if (kept.length !== items.length) this.#items[previous] = kept
    }
    for (const item of owned.values()) {
      const entry = this.#entries.get(item.id)
      if (!entry || entry.local.batchId === batchId) continue
      this.#markMoved(entry.local.batchId, item.id)
      if (item.state === 'done' || item.state === 'failed') {
        this.#drop(entry)
        continue
      }
      entry.local.batchId = batchId
      entry.local.sent = Math.max(entry.local.sent, item.offset)
      entry.offset = Math.max(entry.offset, item.offset)
      entry.priority = priority
      entry.state = item.state
    }
  }

  async #create(
    files: readonly PickedFile[],
    target: UploadTarget,
    roots: readonly FileSystemHandle[],
    cancelled?: (index: number) => boolean,
  ): Promise<SubmitResult> {
    const changed = new Set<string>()
    this.#registrations.add(changed)
    try {
      const result = await this.#register(files, target, roots, changed, cancelled)
      this.#emit()
      this.#pump()
      return result
    } finally {
      this.#registrations.delete(changed)
    }
  }

  async #register(
    files: readonly PickedFile[],
    target: UploadTarget,
    roots: readonly FileSystemHandle[],
    changed: Set<string>,
    cancelled?: (index: number) => boolean,
  ): Promise<SubmitResult> {
    let generation: number | undefined
    let inputs: UploadItemInput[]
    try {
      generation = this.#generation(target)
      inputs = await mapLimit(files, SAMPLE_CONCURRENCY, itemInputOf)
      await this.#ensure()
    } catch (error) {
      if (this.#holdOffline && !(error instanceof Refused)) throw new NetworkError((error as Error).message)
      if (target.kind === 'thread' && target.selectionIds) throw new UploadBatchNotCreated((error as Error).message)
      throw error
    }
    const projectId = target.projectId
    const first = inputs.slice(0, UPLOAD_BATCH_LIMIT)
    const pending = new Set(this.#cancelling)
    const destination = uploadBatchTarget(target)
    const created = await this.#json<CreateUploadBatchResponse>(
      ASSET_API.uploadBatches,
      {
        method: 'POST',
        body: JSON.stringify({
          target: destination,
          projectId,
          folder: uploadFolder(files),
          backend: 'browser',
          items: first,
        }),
      },
      generation,
    ).catch((error: unknown) => {
      if (destination.kind === 'thread-selection' && error instanceof Refused) {
        if (error instanceof RequestNotExecuted || error.code === 'plugin-not-running' || error.code === 'version')
          throw new UploadBatchNotCreated(error.message)
        if (error.code === 'bad-args') throw new UploadBatchNotCreated(selectionProblem(error.message))
        if (error.code === 400) throw new Refused(selectionProblem(error.message))
      }
      throw error
    })
    if (destination.kind === 'thread-selection') {
      if (created?.ok === false && !('batch' in created) && !('items' in created))
        throw new UploadBatchNotCreated(selectionProblem(created.error))
      if (created?.ok !== true || !matchesUploadSelection(destination, created)) throw new Refused(selectionProblem())
    }
    if (!created.ok) throw new Error(created.error)
    let batch = created.batch
    const batchId = batch.id
    const sessions = [...created.items]
    for (let start = UPLOAD_BATCH_LIMIT; start < inputs.length; start += UPLOAD_BATCH_LIMIT) {
      const more = await this.#json<CreateUploadBatchResponse>(
        ASSET_API.uploadBatch(batchId, 'items'),
        {
          method: 'POST',
          body: JSON.stringify({ items: inputs.slice(start, start + UPLOAD_BATCH_LIMIT) }),
        },
        generation,
      )
      if (!more.ok) throw new Error(more.error)
      batch = more.batch
      sessions.push(...more.items)
    }
    let assigned: (UploadSession | null)[] = sessions
    const previous = this.#device
    const device = batch.deviceId
    if (this.#remote) {
      const saved = batchTarget(batch)
      if (
        typeof device !== 'string' ||
        !device.trim() ||
        !batchId ||
        batch.id !== batchId ||
        created.batch.deviceId !== device ||
        target.kind !== 'thread' ||
        saved?.kind !== 'thread' ||
        !saved.projectId ||
        saved.threadKey !== target.threadKey ||
        this.#generation(saved, true) !== generation ||
        sessions.length !== files.length ||
        sessions.some((item) => !item.id || item.batchId !== batchId)
      )
        throw new Refused(copyOf(uploadCenterCopy).grantChanged)
      if (previous && previous !== device) {
        const current = await this.#json<UploadBatchesResponse>(ASSET_API.uploadBatches, undefined, generation).catch(
          () => null,
        )
        if (
          current?.device !== device ||
          !current.batches.some((entry) => entry.id === batchId && entry.deviceId === device) ||
          (this.#device !== previous && this.#device !== device)
        )
          throw new Refused(copyOf(uploadCenterCopy).grantChanged)
        if (this.#device !== device) {
          this.#batches = new Map(current.batches.map((entry) => [entry.id, entry]))
          this.#items = {}
        }
      }
    }
    const priority = uploadPriority(target)
    const ids = new Set(sessions.map((item) => item.id))
    for (const ref of this.#cancelling) pending.add(ref)
    const previousCancels = [...pending].filter((ref) => ref.batchId !== batchId && ids.has(ref.itemId))
    const repeated =
      previousCancels.length > 0 ||
      sessions.some((item) => this.#entries.has(item.id) || item.batchId !== batchId) ||
      Object.values(this.#items).some((list) => list.some((item) => item.batchId !== batchId && ids.has(item.id)))
    const changedDuringRequest = () => sessions.some((item) => changed.has(item.id))
    if (repeated || changedDuringRequest()) {
      let current: UploadSession[]
      do {
        changed.clear()
        current = await this.#batchItems(batchId, generation)
      } while (changedDuringRequest())
      if (this.#remote && this.#device !== previous && this.#device !== device)
        throw new Refused(copyOf(uploadCenterCopy).grantChanged)
      const owned = new Map(
        current.filter((item) => item.batchId === batchId && ids.has(item.id)).map((item) => [item.id, item]),
      )
      for (const id of owned.keys()) {
        const entry = this.#entries.get(id)
        if (!entry) continue
        const source = this.#batches.get(entry.local.batchId)
        if (
          entry.generation !== generation ||
          (!this.#remote && (!source || batchTarget(source)?.projectId !== projectId))
        )
          throw new Refused(copyOf(uploadCenterCopy).grantChanged)
      }
      for (const id of ids) if (!owned.has(id)) this.#markMoved(batchId, id)
      for (const ref of previousCancels) if (owned.has(ref.itemId)) this.#markMoved(ref.batchId, ref.itemId)
      this.#transfer(batchId, owned, priority)
      assigned = sessions.map((item) => owned.get(item.id) ?? null)
      this.#items[batchId] = [...owned.values()]
    } else if (this.#remote) this.#items[batchId] = sessions
    if (this.#remote) this.#device = device
    else this.#device ??= device
    for (const item of assigned) if (item) this.#ownershipChanged(item.id)
    this.#listRevision++
    this.#batches.set(batchId, batch)
    if (!this.#items[batchId] && this.#isThreadSelection(batchId)) {
      this.#items[batchId] = sessions
      void this.loadItems(batchId)
    }
    if (roots.length && this.#handles) {
      this.#resumable.add(batchId)
      void this.#handles.put(batchId, roots).catch(() => this.#resumable.delete(batchId))
    }
    const itemIds = assigned.map((session, index) => (session && !cancelled?.(index) ? session.id : null))
    const dropped = new Set<string>()
    assigned.forEach((session, index) => {
      if (!session) return
      const picked = files[index]
      if (!itemIds[index]) dropped.add(session.id)
      else if (picked) this.#hold(session, picked.file, priority, generation)
    })
    for (const id of dropped) if (!itemIds.includes(id)) void this.cancel({ batchId, itemId: id })
    if (repeated && !this.#remote) void this.refresh()
    return { batchId, itemIds }
  }

  async #submitDesktop(desktop: DfsUploadsApi, files: readonly PickedFile[], target: UploadTarget) {
    const destination = uploadBatchTarget(target)
    try {
      await desktopPreparation(this.#ensure(), DESKTOP_START_MS)
      if (destination.kind === 'thread-selection' && !this.#canUploadSelections) {
        const state = await desktopPreparation(desktop.state(), DESKTOP_READ_MS)
        if (!this.#canUploadSelections && state.canUploadSelections !== true)
          throw new Error(copyOf(uploadCenterCopy).desktopSelectionUnsupported)
      }
    } catch (error) {
      if (destination.kind === 'thread-selection') throw new UploadBatchNotCreated((error as Error).message)
      throw error
    }
    const add = desktopHandoff(files, target, this.#batches.keys())
    if (this.#loaded) this.#desktopAdds.add(add)
    let reply: DesktopUploadReply
    try {
      reply = await desktop.add(
        files.map((picked) => picked.file),
        files.map((picked) => picked.folderPath),
        destination,
      )
      if (!reply.ok && destination.kind === 'thread-selection') throw new Refused(selectionProblem(reply.error))
      if (!reply.ok) throw new Error(reply.error)
      add.batchId = reply.batchId
      for (const pending of this.#desktopAdds) pending.known.add(reply.batchId)
      const { batchId } = reply
      if (destination.kind === 'thread-selection' && !this.#pendingDetails.has(batchId))
        this.#pendingDetails.set(batchId, null)
      for (const id of reply.itemIds) {
        const previous = id && this.#entries.get(id)
        if (!previous || previous.local.batchId === batchId) continue
        this.#markMoved(previous.local.batchId, previous.local.id)
        this.#drop(previous)
      }
      for (const index of reply.pageIndexes) {
        const id = reply.itemIds[index]
        const file = files[index]?.file
        if (id && file)
          this.#hold(
            { id, batchId, name: file.name, size: file.size, state: 'queued', offset: 0 },
            file,
            uploadPriority(target),
          )
      }
      if (
        this.#desktopReady &&
        reply.pageIndexes.length < files.length &&
        !this.#desktopItems.some((item) => item.batchId === add.batchId)
      ) {
        this.#desktopChecks.add(reply.batchId)
        void this.#readDesktop(desktop)
      }
    } finally {
      this.#desktopAdds.delete(add)
      if (this.#snapshot.batches.some((batch) => batch.handingOff)) this.#emit()
    }
    this.#pump()
    if (destination.kind === 'thread-selection') void this.refresh()
    else await this.refresh()
    return { batchId: reply.batchId, itemIds: reply.itemIds }
  }

  async #batchItems(batchId: string, generation?: number, current?: () => boolean) {
    const all: UploadSession[] = []
    let cursor: number | null = 0
    while (cursor !== null) {
      if (current && !current()) return []
      const page: UploadBatchItemsResponse = await this.#json<UploadBatchItemsResponse>(
        `${ASSET_API.uploadBatch(batchId, 'items')}?cursor=${cursor}&limit=500`,
        undefined,
        generation,
        current,
      )
      all.push(...page.items)
      cursor = page.next
    }
    const moved = this.#moved.get(batchId)
    return moved ? all.filter((item) => !moved.has(item.id)) : all
  }

  async resumeWith(batchId: string, files: readonly PickedFile[]) {
    const batch = this.#batches.get(batchId)
    const target = batch ? batchTarget(batch) : null
    const generation = this.#generation(target, true)
    const inputs = await mapLimit(files, SAMPLE_CONCURRENCY, itemInputOf)
    const priority = uploadPriority(target)
    let matched = 0
    for (let start = 0; start < inputs.length; start += UPLOAD_BATCH_LIMIT) {
      const claimed = await this.#json<UploadClaimResponse>(
        ASSET_API.uploadBatch(batchId, 'claim'),
        {
          method: 'POST',
          body: JSON.stringify({ items: inputs.slice(start, start + UPLOAD_BATCH_LIMIT) }),
        },
        generation,
      )
      claimed.matches.forEach((session, index) => {
        const picked = files[start + index]
        if (!session || !picked || this.#entries.has(session.id) || this.#moved.get(batchId)?.has(session.id)) return
        matched += 1
        this.#hold(session, picked.file, priority, generation)
      })
    }
    const items = this.#items[batchId] ?? (await this.#batchItems(batchId).catch(() => []))
    this.#items[batchId] = items
    const missing = items.filter((item) => isWaiting(item) && !this.#entries.has(item.id)).map((item) => item.id)
    if (missing.length) this.#unmatched.set(batchId, new Set(missing))
    else this.#unmatched.delete(batchId)
    this.#emit()
    this.#pump()
    return matched
  }

  async resumeSaved(batchId: string): Promise<ResumeOutcome> {
    const roots = await this.#handles?.get(batchId).catch(() => null)
    if (!roots?.length) return { ok: false }
    try {
      for (const root of roots) if (!(await grantRead(root))) return { ok: false }
      const files = await pickedFromHandles(roots)
      return { ok: true, matched: await this.resumeWith(batchId, files) }
    } catch {
      return { ok: false }
    }
  }

  #hold(
    session: Pick<UploadSession, 'id' | 'batchId' | 'name' | 'size' | 'state' | 'offset'>,
    file: File,
    priority: number,
    generation?: number,
  ) {
    if (session.state === 'done' || session.state === 'failed' || this.#entries.has(session.id)) return
    this.#entries.set(session.id, {
      generation,
      local: {
        id: session.id,
        batchId: session.batchId ?? '',
        name: session.name,
        size: session.size,
        sent: session.offset,
        speed: null,
        phase: 'pending',
        error: null,
        fixes: [],
        pageOnly: false,
      },
      state: session.state,
      file,
      priority,
      offset: session.offset,
      chunk: UPLOAD_FIRST_CHUNK,
      attempts: 0,
      leasedUntil: 0,
      xhr: null,
      timer: null,
      hashed: !this.#hashFirst || session.offset > 0,
    })
  }

  #originalGrant(ref: BatchRef) {
    if (!this.#remote) return
    const entry = 'item' in ref ? this.#entries.get(ref.item) : null
    if (entry?.generation !== undefined) return entry.generation
    const batchId =
      'batch' in ref
        ? ref.batch
        : Object.keys(this.#items).find((id) => this.#items[id]?.some((item) => item.id === ref.item))
    const batch = batchId ? this.#batches.get(batchId) : null
    return this.#generation(batch ? batchTarget(batch) : null, true)
  }

  async #send(action: 'pause' | 'resume' | 'retry', ref: BatchRef) {
    if (this.#desktop) return this.#desktop.act(action, ref).catch(() => {})
    try {
      const grant = this.#originalGrant(ref)
      if ('batch' in ref) await this.#json(ASSET_API.uploadBatch(ref.batch, action), { method: 'POST' }, grant)
      else await this.#json(ASSET_API.uploadAction(ref.item, action), { method: 'POST' }, grant)
    } catch {}
  }

  async restart(itemId: string) {
    await this.#desktop?.act('restart', { item: itemId }).catch(() => {})
  }

  async reselect(itemId: string) {
    return (await this.#desktop?.reselect(itemId).catch(() => null)) ?? null
  }

  async pause(ref: BatchRef) {
    await this.#send('pause', ref)
  }

  async resume(ref: BatchRef) {
    await this.#send('resume', ref)
  }

  async retry(ref: BatchRef) {
    const held =
      'batch' in ref ? this.#held.get(ref.batch) : [...this.#held.values()].find((each) => each.files.has(ref.item))
    if (held) return this.#flushHeld(held)
    for (const entry of this.#entries.values()) {
      if ('batch' in ref ? entry.local.batchId !== ref.batch : entry.local.id !== ref.item) continue
      if (entry.local.phase !== 'failed') continue
      entry.local.phase = 'pending'
      entry.local.error = null
      entry.attempts = 0
    }
    await this.#send('retry', ref)
    this.#emit()
    this.#pump()
  }

  #warnCancel(message: string) {
    this.#cancelWarning = message
    this.#emit()
    this.#onCancelWarning?.(message)
    return false
  }

  async #cancelDesktopItem(desktop: DfsUploadsApi, ref: Extract<UploadCancelRef, { itemId: string }>) {
    if (this.#canCancelBatchItem === null) {
      if (this.#desktopReady) await this.#readDesktop(desktop)
      else await this.#listenDesktop()
    }
    const copy = copyOf(uploadCenterCopy)
    if (this.#canCancelBatchItem === null) return this.#warnCancel(copy.cancelUnconfirmed)
    if (!this.#canCancelBatchItem) return this.#warnCancel(copy.cancelUnsupported)
    const { batchId, itemId } = ref
    const entry = this.#entries.get(itemId)
    const sending = entry?.local.batchId === batchId && entry.local.phase !== 'failed'
    if (sending) {
      this.#cancelling.add(ref)
      this.#stop(entry, 'waiting')
      this.#pump()
    }
    const result = await desktop.act('cancel', ref).catch(() => undefined)
    this.#cancelling.delete(ref)
    const absent = result === 'cancelled' || result === 'not-in-batch'
    if (entry && entry.local.batchId === batchId && this.#entries.get(itemId) === entry) {
      if (absent) this.#drop(entry)
      else if (sending) entry.local.phase = 'pending'
      this.#pump()
    }
    if (absent || result === 'local-only') {
      this.#desktopRevision++
      if (this.#desktopChecks.size) void this.#readDesktop(desktop)
      this.#desktopItems = this.#desktopItems.filter((item) => item.batchId !== batchId || item.id !== itemId)
      if (absent) {
        this.#markMoved(batchId, itemId)
        this.#removeItem(batchId, itemId)
      }
      this.#listRevision++
      this.#emit()
      void this.refresh()
    }
    if (result === 'cancelled') return true
    if (result === 'not-in-batch') return this.#warnCancel(copy.cancelNotInBatch)
    if (result === 'local-only') return this.#warnCancel(copy.cancelLocalOnly)
    return this.#warnCancel(result === 'unsupported' ? copy.cancelUnsupported : copy.cancelUnconfirmed)
  }

  async #sendCancel(ref: UploadCancelRef) {
    if (this.#desktop && 'batch' in ref) return this.#desktop.act('cancel', ref).catch(() => {})
    try {
      if ('batch' in ref) {
        await this.#json(ASSET_API.uploadBatch(ref.batch, 'cancel'), { method: 'POST' }, this.#originalGrant(ref))
        return
      }
      const { batchId, itemId } = ref
      const entry = this.#entries.get(itemId)
      const grant = entry?.local.batchId === batchId ? entry.generation : this.#originalGrant({ batch: batchId })
      await this.#json(ASSET_API.uploadBatchItem(batchId, itemId), { method: 'DELETE' }, grant)
    } catch {}
  }

  async cancel(ref: UploadCancelRef) {
    const batchId = 'batch' in ref ? ref.batch : ref.batchId
    if (!batchId) return this.#desktop ? this.#warnCancel(copyOf(uploadCenterCopy).cancelUnsupported) : undefined
    this.#cancelWarning = null
    if (this.#desktop && 'itemId' in ref) return this.#cancelDesktopItem(this.#desktop, ref)
    const held = this.#held.get(batchId)
    if (held) {
      if ('batch' in ref) held.files.clear()
      else held.files.delete(ref.itemId)
      if (!held.files.size) {
        if (held.timer) clearTimeout(held.timer)
        this.#held.delete(held.id)
        if (held.phase !== 'reading') this.#settleHeld(held, { batchId: held.id, itemIds: [] })
      }
      this.#emit()
      return
    }
    if ('itemId' in ref) this.#cancelling.add(ref)
    const cancelled = this.#sendCancel(ref)
    for (const entry of this.#entries.values()) {
      if (entry.local.batchId === batchId && ('batch' in ref || entry.local.id === ref.itemId)) this.#drop(entry)
    }
    if ('itemId' in ref) this.#removeItem(batchId, ref.itemId)
    this.#emit()
    this.#pump()
    await cancelled
    if ('itemId' in ref) this.#cancelling.delete(ref)
  }

  async pauseAll() {
    for (const batch of this.#batches.values()) {
      if (batch.counts.queued > 0) await this.pause({ batch: batch.id })
    }
  }

  async clearFinished() {
    await this.#desktop?.clearFinished().catch(() => {})
    await this.#json(ASSET_API.uploadBatchesClear, { method: 'POST' }).catch(() => {})
    await this.refresh()
  }

  #drop(entry: Entry) {
    this.#stop(entry, 'pending')
    this.#entries.delete(entry.local.id)
    this.#ownershipChanged(entry.local.id)
  }

  #stop(entry: Entry, phase: LocalPhase) {
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = null
    const xhr = entry.xhr
    entry.xhr = null
    xhr?.abort()
    entry.local.phase = phase
    entry.local.speed = null
    if (this.#active === entry) this.#active = null
  }

  #holdAll() {
    for (const entry of this.#entries.values()) {
      if (entry.local.phase === 'failed') continue
      this.#stop(entry, 'waiting')
      entry.local.error = copyOf(uploadCenterCopy).storageMoving
    }
  }

  #wakeRetries() {
    for (const held of this.#held.values()) void this.#flushHeld(held)
    for (const entry of this.#entries.values()) {
      if (entry.local.phase !== 'retrying' && entry.local.phase !== 'waiting') continue
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = null
      entry.local.phase = 'pending'
      entry.local.error = null
    }
    this.#emit()
    this.#pump()
  }

  #nextEntry(before = Infinity) {
    const now = Date.now()
    let next: Entry | undefined
    for (const entry of this.#entries.values()) {
      if (entry.priority >= before || entry.local.phase !== 'pending' || entry.leasedUntil > now) continue
      if (entry.state === 'paused' || entry.state === 'done' || entry.state === 'failed') continue
      if (
        this.#desktop &&
        this.#cancelling.size &&
        [...this.#cancelling].some(
          ({ itemId, batchId }) => itemId === entry.local.id && batchId === entry.local.batchId,
        )
      )
        continue
      next = entry
      before = entry.priority
    }
    return next
  }

  #pump() {
    if (this.#active || this.#moving) return
    const next = this.#nextEntry()
    if (!next) return
    this.#active = next
    const runId = ++this.#runId
    void this.#run(next, runId).finally(() => {
      if (this.#runId !== runId) return
      if (this.#active === next) this.#active = null
      this.#emit()
      this.#pump()
    })
  }

  #later(entry: Entry, phase: 'retrying' | 'waiting', ms: number, error: string | null) {
    entry.local.sent = entry.offset
    entry.local.phase = phase
    entry.local.error = error
    entry.local.speed = null
    entry.timer = setTimeout(() => {
      entry.timer = null
      if (entry.local.phase !== phase) return
      entry.local.phase = 'pending'
      this.#emit()
      this.#pump()
    }, ms)
  }

  #patch(entry: Entry, offset: number, blob: Blob): Promise<PatchOutcome> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      entry.xhr = xhr
      xhr.open('PATCH', this.#url(ASSET_API.upload(entry.local.id), entry.generation))
      if (entry.generation !== undefined) xhr.setRequestHeader(UPLOAD_GRANT_HEADER, String(entry.generation))
      xhr.setRequestHeader(UPLOAD_OFFSET_HEADER, String(offset))
      xhr.setRequestHeader(UPLOAD_SENDER_HEADER, this.#sender)
      xhr.responseType = 'json'
      const started = performance.now()
      let idle: ReturnType<typeof setTimeout> | undefined
      const watch = () => {
        if (!this.#desktop) return
        clearTimeout(idle)
        idle = setTimeout(() => {
          if (entry.xhr !== xhr) return
          reject(new NetworkError(this.#offlineText()))
          entry.xhr = null
          xhr.abort()
        }, UPLOAD_LEASE_MS)
      }
      xhr.upload.onprogress = (event) => {
        if (entry.xhr !== xhr) return
        if (offset + event.loaded > entry.local.sent) watch()
        entry.local.sent = offset + event.loaded
        const seconds = (performance.now() - started) / 1000
        if (seconds > 0.5) entry.local.speed = event.loaded / seconds
        this.#emit()
      }
      xhr.onload = () => {
        clearTimeout(idle)
        if (entry.xhr !== xhr) return
        entry.xhr = null
        try {
          if (xhr.status === 200) this.#relayed(xhr.response)
        } catch (error) {
          reject(error)
          return
        }
        if (xhr.status !== 200 || !xhr.response) {
          const error = (xhr.response as { error?: unknown } | null)?.error
          if (xhr.status >= 400 && xhr.status < 500 && typeof error === 'string') {
            reject(new Refused(error))
            return
          }
          this.#onNetworkError()
          reject(new NetworkError(copyOf(uploadCenterCopy).serverStatus(xhr.status)))
          return
        }
        entry.chunk = nextChunkSize(blob.size, performance.now() - started)
        resolve({ kind: 'response', body: xhr.response as UploadPatchResponse })
      }
      xhr.onerror = () => {
        clearTimeout(idle)
        if (entry.xhr !== xhr) return
        entry.xhr = null
        this.#onNetworkError()
        reject(new NetworkError(copyOf(uploadCenterCopy).offline))
      }
      xhr.onabort = () => {
        clearTimeout(idle)
        resolve({ kind: 'aborted' })
      }
      xhr.send(blob)
      watch()
    })
  }

  async #current(entry: Entry) {
    for (;;) {
      const batchId = entry.local.batchId
      const body = await this.#json<{ session: UploadSession | null }>(
        ASSET_API.upload(entry.local.id),
        undefined,
        entry,
      )
      if (entry.local.batchId === batchId || !this.#wasMoved(body.session)) return body.session
    }
  }

  #settled(entry: Entry, session: UploadSession | null) {
    if (this.#active !== entry) return true
    if (session && session.state !== 'done' && session.state !== 'failed') {
      entry.offset = session.offset
      return false
    }
    this.#drop(entry)
    if (session) this.#applyItem(session)
    return true
  }

  async #hashAndAsk(entry: Entry) {
    const { local } = entry
    local.phase = 'reading'
    local.sent = 0
    this.#emit()
    let sha256: string | null
    try {
      sha256 = await sha256OfBlob(
        entry.file,
        (bytes) => {
          local.sent = bytes
          this.#emit()
        },
        () => this.#active !== entry,
      )
    } catch {
      throw new Error(copyOf(uploadCenterCopy).readFailed)
    }
    if (sha256 === null || this.#active !== entry) return true
    const body = await this.#json<{ session: UploadSession | null }>(
      ASSET_API.uploadAction(local.id, 'precheck'),
      {
        method: 'POST',
        body: JSON.stringify({ sha256 }),
      },
      entry,
    )
    if (this.#active !== entry) return true
    const session = this.#wasMoved(body.session) ? await this.#current(entry) : body.session
    if (this.#settled(entry, session)) return true
    entry.hashed = true
    local.sent = entry.offset
    local.phase = 'sending'
    return false
  }

  async #run(entry: Entry, runId: number) {
    const { local } = entry
    local.phase = 'sending'
    local.error = null
    this.#emit()
    try {
      if (this.#desktop || entry.attempts > 0) {
        const session = await this.#current(entry)
        if (this.#active !== entry || runId !== this.#runId) return
        if (!session) return this.#drop(entry)
        if (this.#desktop) {
          if (session.id !== local.id || session.batchId !== local.batchId) return this.#drop(entry)
          if (this.#settled(entry, session)) return
          if (session.state === 'paused') return this.#applyItem(session)
          if (session.state === 'finishing') return this.#later(entry, 'waiting', POLL_MS, null)
        } else entry.offset = session.offset
      }
      if (!entry.hashed) {
        const done = await this.#hashAndAsk(entry)
        if (done) return
      }
      for (;;) {
        if (this.#active !== entry || local.phase !== 'sending') return
        local.sent = entry.offset
        this.#emit()
        if (entry.generation !== undefined) {
          await this.#checkGrant(entry.generation)
          if (this.#active !== entry || local.phase !== 'sending') return
        }
        const blob = entry.file.slice(entry.offset, Math.min(local.size, entry.offset + entry.chunk))
        let outcome: PatchOutcome
        try {
          outcome = await this.#patch(entry, entry.offset, blob)
        } catch (error) {
          if (error instanceof NetworkError || error instanceof Refused) throw error
          throw new Error(copyOf(uploadCenterCopy).readFailed)
        }
        if (outcome.kind === 'aborted' || this.#active !== entry) return
        const body = outcome.body
        entry.attempts = 0
        if (this.#wasMoved(body.session)) {
          if (this.#settled(entry, await this.#current(entry))) return
          continue
        }
        if (body.ok) {
          entry.offset = body.session.offset
          if (body.session.state === 'done') {
            this.#drop(entry)
            this.#applyItem(body.session)
            return
          }
          if (this.#nextEntry(entry.priority)) {
            local.phase = 'pending'
            return
          }
          continue
        }
        if (body.reason === 'offset' && body.session) {
          entry.offset = body.session.offset
          continue
        }
        if (body.reason === 'paused') {
          local.phase = 'pending'
          if (body.session) this.#applyItem(body.session)
          return
        }
        if (body.reason === 'leased') {
          entry.leasedUntil = Date.now() + UPLOAD_LEASE_MS
          local.phase = 'pending'
          entry.timer = setTimeout(() => {
            entry.timer = null
            this.#pump()
          }, UPLOAD_LEASE_MS + 1000)
          return
        }
        if (body.reason === 'gone') return this.#drop(entry)
        if (body.reason === 'moving') {
          return this.#later(entry, 'waiting', UPLOAD_MOVING_RETRY_MS, copyOf(uploadCenterCopy).storageMoving)
        }
        if (body.session?.state === 'failed') {
          this.#drop(entry)
          this.#applyItem(body.session)
          return
        }
        throw new Error(body.error)
      }
    } catch (error) {
      if (this.#active !== entry || runId !== this.#runId) return
      if (
        error instanceof NetworkError ||
        error instanceof TypeError ||
        (this.#desktop && error instanceof DOMException && error.name === 'TimeoutError')
      ) {
        entry.attempts += 1
        return this.#later(entry, 'retrying', backoffMs(entry.attempts), this.#offlineText())
      }
      local.phase = 'failed'
      local.error = (error as Error).message || copyOf(uploadCenterCopy).serverSaveFailed
      local.speed = null
    }
  }
}
