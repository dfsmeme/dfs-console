import {
  ASSET_API,
  type CreateUploadBatchResponse,
  copyOf,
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
} from '@dfs/contracts'
import {
  backoffMs,
  type DesktopUploadAction,
  type DesktopUploadFix,
  type DesktopUploadItem,
  type DesktopUploadProblem,
  type DfsUploadsApi,
  desktopUploads,
  nextChunkSize,
  UPLOAD_BATCH_LIMIT,
  UPLOAD_FIRST_CHUNK,
  UPLOAD_LEASE_MS,
  UPLOAD_MOVING_RETRY_MS,
  type UploadTarget,
  uploadPriority,
  uploadSample,
} from '@dfs/contracts/uploads'
import { uploadCenterCopy } from '../copy/lib/upload-center'
import { type Closable, openEventSocket } from './event-socket'
import type { PickedFile } from './pick-files'
import { grantRead, type HandleStore, indexedDbHandles, pickedFromHandles, rootsOf } from './upload-handles'

export type BatchRef = { batch: string } | { item: string }

export type LocalPhase = 'pending' | 'reading' | 'sending' | 'retrying' | 'waiting' | 'failed'

export interface LocalItem {
  id: string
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

export interface UploadSnapshot {
  loaded: boolean
  device: string | null
  batches: UploadBatchSummary[]
  items: Readonly<Record<string, UploadSession[]>>
  local: Readonly<Record<string, LocalItem>>
  moving: boolean
  error: string | null
  resumable: readonly string[]
  unmatched: Readonly<Record<string, readonly string[]>>
  sender: string | null
}

export type ResumeOutcome = { ok: true; matched: number } | { ok: false }

export interface SubmitResult {
  batchId: string
  itemIds: (string | null)[]
}

interface Entry {
  local: LocalItem
  state: UploadSession['state']
  file: File
  priority: number
  order: number
  ordinal: number
  offset: number
  chunk: number
  attempts: number
  leasedUntil: number
  xhr: XMLHttpRequest | null
  timer: ReturnType<typeof setTimeout> | null
}

export interface UploadCenterOptions {
  base: string
  ensure?: () => Promise<void>
  live?: boolean
  desktop?: DfsUploadsApi | null
  handles?: HandleStore | null
  sender?: string
}

class NetworkError extends Error {}

const SENDER_KEY = 'dfs-upload-sender'

function pageSender() {
  try {
    const saved = sessionStorage.getItem(SENDER_KEY)
    if (saved) return saved
    const fresh = crypto.randomUUID()
    sessionStorage.setItem(SENDER_KEY, fresh)
    return fresh
  } catch {
    return crypto.randomUUID()
  }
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
  const target = batch.target as UploadTarget | null
  return target && typeof target === 'object' && 'kind' in target ? target : null
}

function isWaiting(item: UploadSession) {
  return item.state === 'queued' || item.state === 'uploading' || item.state === 'paused'
}

export function unfinishedOf(batch: UploadBatchSummary) {
  return batch.counts.queued + batch.counts.paused
}

export class UploadCenter {
  readonly #base: string
  readonly #ensure: () => Promise<void>
  readonly #entries = new Map<string, Entry>()
  readonly #listeners = new Set<() => void>()
  readonly #doneListeners = new Set<(item: UploadSession) => void>()
  #batches = new Map<string, UploadBatchSummary>()
  #items: Record<string, UploadSession[]> = {}
  #device: string | null = null
  #loaded = false
  #moving = false
  #error: string | null = null
  #active: Entry | null = null
  #order = 0
  #snapshot: UploadSnapshot
  #started = false
  #socket: Closable | null = null
  #watchers = 0
  readonly #desktop: DfsUploadsApi | null
  #desktopItems: DesktopUploadItem[] = []
  #desktopReady: Promise<void> | null = null
  readonly #handles: HandleStore | null
  #resumable = new Set<string>()
  #unmatched = new Map<string, Set<string>>()
  #handlesLoaded: Promise<void> | null = null
  readonly #sender: string

  constructor(options: UploadCenterOptions) {
    this.#base = options.base
    this.#ensure = options.ensure ?? (async () => {})
    const live = options.live !== false && typeof window !== 'undefined'
    this.#sender = options.sender ?? (live ? pageSender() : crypto.randomUUID())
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
    desktop.onState((state) => this.#setDesktop(state.items))
    this.#desktopReady = desktop
      .state()
      .then((state) => this.#setDesktop(state.items))
      .catch(() => {})
    return this.#desktopReady
  }

  #setDesktop(items: DesktopUploadItem[]) {
    const before = new Set(this.#desktopItems.map((item) => item.id))
    this.#desktopItems = items
    const now = new Set(items.map((item) => item.id))
    const left = [...before].some((id) => !now.has(id))
    this.#emit()
    if (left) void this.refresh()
  }

  #url(path: string) {
    return `${this.#base}${path}`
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
      this.#syncSocket()
    }
  }

  #wantsSocket() {
    if (this.#watchers > 0 || this.#entries.size || this.#desktopItems.length) return true
    for (const batch of this.#batches.values()) if (batch.state !== 'done') return true
    return false
  }

  #syncSocket() {
    if (!this.#started) return
    const want = this.#wantsSocket()
    if (want && !this.#socket) {
      this.#socket = openEventSocket<UploadEvent | { type: 'storage'; moving: boolean }>({
        path: () => this.#url('api/events'),
        healthPath: this.#url(ASSET_API.health),
        onMessage: (event) => this.#onEvent(event),
        onOpen: (reconnected) => {
          if (reconnected) void this.refresh()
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
    return false
  }

  heldIds() {
    return [...this.#entries.keys()]
  }

  #build(): UploadSnapshot {
    const local: Record<string, LocalItem> = {}
    const extra = new Map<string, { bytes: number; speed: number }>()
    for (const [id, entry] of this.#entries) {
      local[id] = { ...entry.local, pageOnly: this.#desktop !== null }
      const ahead = Math.max(0, entry.local.sent - entry.offset)
      const add = extra.get(entry.local.batchId) ?? { bytes: 0, speed: 0 }
      extra.set(entry.local.batchId, { bytes: add.bytes + ahead, speed: add.speed + (entry.local.speed ?? 0) })
    }
    for (const item of this.#desktopItems) {
      if (local[item.id]) continue
      const { offset, problem, ...rest } = item
      local[item.id] = { ...rest, error: problemText(problem) ?? item.error, pageOnly: false }
      const add = extra.get(item.batchId) ?? { bytes: 0, speed: 0 }
      extra.set(item.batchId, {
        bytes: add.bytes + Math.max(0, item.sent - offset),
        speed: add.speed + (item.speed ?? 0),
      })
    }
    const batches = [...this.#batches.values()].map((batch) => {
      const add = extra.get(batch.id)
      if (!add) return batch
      const received = Math.min(batch.bytes.total, batch.bytes.received + add.bytes)
      return { ...batch, bytes: { ...batch.bytes, received }, speed: Math.max(batch.speed, add.speed) }
    })
    return {
      loaded: this.#loaded,
      device: this.#device,
      batches: batches.sort((a, b) => a.createdAt - b.createdAt),
      items: { ...this.#items },
      local,
      moving: this.#moving,
      error: this.#error,
      resumable: [...this.#resumable],
      unmatched: this.#unmatchedNow(),
      sender: this.#device ? `${this.#device}#${this.#sender}` : null,
    }
  }

  #unmatchedNow() {
    const out: Record<string, string[]> = {}
    for (const [batchId, ids] of this.#unmatched) {
      const left = (this.#items[batchId] ?? [])
        .filter((item) => ids.has(item.id) && isWaiting(item) && !this.#entries.has(item.id))
        .map((item) => item.id)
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

  async #json<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response
    try {
      res = await fetch(this.#url(path), {
        cache: 'no-store',
        credentials: 'same-origin',
        ...init,
        headers: init?.body ? { 'content-type': 'application/json' } : undefined,
      })
    } catch (error) {
      throw new NetworkError((error as Error).message)
    }
    if (!res.ok) throw new NetworkError(copyOf(uploadCenterCopy).serverStatus(res.status))
    return (await res.json()) as T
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

  async refresh() {
    await Promise.all([this.#listenDesktop(), this.#loadHandles()])
    try {
      const body = await this.#json<UploadBatchesResponse>(ASSET_API.uploadBatches)
      this.#device = body.device
      this.#batches = new Map(body.batches.map((batch) => [batch.id, batch]))
      this.#pruneHandles()
      for (const id of Object.keys(this.#items)) {
        if (this.#batches.has(id)) void this.loadItems(id)
        else delete this.#items[id]
      }
      this.#loaded = true
      this.#error = null
    } catch (error) {
      this.#error = (error as Error).message
    }
    this.#emit()
  }

  async loadItems(batchId: string) {
    let all: UploadSession[]
    try {
      all = await this.#batchItems(batchId)
    } catch {
      return
    }
    this.#items[batchId] = all
    this.#emit()
  }

  forgetItems(batchId: string) {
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
      if (event.batch) this.#batches.set(event.batchId, event.batch)
      else {
        this.#batches.delete(event.batchId)
        delete this.#items[event.batchId]
        for (const entry of [...this.#entries.values()]) if (entry.local.batchId === event.batchId) this.#drop(entry)
      }
      this.#pruneHandles()
      this.#emit()
      return
    }
    if (event.type === 'upload-item') this.#applyItem(event.item)
  }

  #applyItem(item: UploadSession) {
    if (item.batchId) {
      const list = this.#items[item.batchId]
      if (list) {
        const index = list.findIndex((entry) => entry.id === item.id)
        const next = [...list]
        if (index >= 0) next[index] = item
        else next.push(item)
        this.#items[item.batchId] = next
      }
    }
    const entry = this.#entries.get(item.id)
    if (entry) {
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
    if (this.#desktop) return this.#submitDesktop(this.#desktop, files, target)
    const inputs = await mapLimit(files, SAMPLE_CONCURRENCY, itemInputOf)
    await this.#ensure()
    const projectId = target.projectId
    const first = inputs.slice(0, UPLOAD_BATCH_LIMIT)
    const created = await this.#json<CreateUploadBatchResponse>(ASSET_API.uploadBatches, {
      method: 'POST',
      body: JSON.stringify({
        target,
        projectId,
        folder: uploadFolder(files),
        backend: 'browser',
        items: first,
      }),
    })
    if (!created.ok) throw new Error(created.error)
    const batchId = created.batch.id
    this.#batches.set(batchId, created.batch)
    if (roots.length && this.#handles) {
      this.#resumable.add(batchId)
      void this.#handles.put(batchId, roots).catch(() => this.#resumable.delete(batchId))
    }
    const sessions = [...created.items]
    for (let start = UPLOAD_BATCH_LIMIT; start < inputs.length; start += UPLOAD_BATCH_LIMIT) {
      const more = await this.#json<CreateUploadBatchResponse>(ASSET_API.uploadBatch(batchId, 'items'), {
        method: 'POST',
        body: JSON.stringify({ items: inputs.slice(start, start + UPLOAD_BATCH_LIMIT) }),
      })
      if (!more.ok) throw new Error(more.error)
      this.#batches.set(batchId, more.batch)
      sessions.push(...more.items)
    }
    const priority = uploadPriority(target)
    sessions.forEach((session, index) => {
      const picked = files[index]
      if (picked) this.#hold(session, picked.file, priority)
    })
    this.#emit()
    this.#pump()
    return { batchId, itemIds: sessions.map((session) => session.id) }
  }

  async #submitDesktop(desktop: DfsUploadsApi, files: readonly PickedFile[], target: UploadTarget) {
    await this.#ensure()
    const reply = await desktop.add(
      files.map((picked) => picked.file),
      files.map((picked) => picked.folderPath),
      target,
    )
    if (!reply.ok) throw new Error(reply.error)
    if (reply.pageIndexes.length) {
      const sessions = await this.#batchItems(reply.batchId)
      const byId = new Map(sessions.map((session) => [session.id, session]))
      const priority = uploadPriority(target)
      for (const index of reply.pageIndexes) {
        const id = reply.itemIds[index]
        const session = id ? byId.get(id) : undefined
        const picked = files[index]
        if (session && picked) this.#hold(session, picked.file, priority)
      }
    }
    await this.refresh()
    this.#pump()
    return { batchId: reply.batchId, itemIds: reply.itemIds }
  }

  async #batchItems(batchId: string) {
    const all: UploadSession[] = []
    let cursor: number | null = 0
    while (cursor !== null) {
      const page: UploadBatchItemsResponse = await this.#json<UploadBatchItemsResponse>(
        `${ASSET_API.uploadBatch(batchId, 'items')}?cursor=${cursor}&limit=500`,
      )
      all.push(...page.items)
      cursor = page.next
    }
    return all
  }

  async resumeWith(batchId: string, files: readonly PickedFile[]) {
    const inputs = await mapLimit(files, SAMPLE_CONCURRENCY, itemInputOf)
    const batch = this.#batches.get(batchId)
    const priority = uploadPriority(batch ? batchTarget(batch) : null)
    let matched = 0
    for (let start = 0; start < inputs.length; start += UPLOAD_BATCH_LIMIT) {
      const claimed = await this.#json<UploadClaimResponse>(ASSET_API.uploadBatch(batchId, 'claim'), {
        method: 'POST',
        body: JSON.stringify({ items: inputs.slice(start, start + UPLOAD_BATCH_LIMIT) }),
      })
      claimed.matches.forEach((session, index) => {
        const picked = files[start + index]
        if (!session || !picked || this.#entries.has(session.id)) return
        matched += 1
        this.#hold(session, picked.file, priority)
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

  #credit(batchId: string, bytes: number) {
    const batch = this.#batches.get(batchId)
    if (!batch || bytes <= 0) return
    const received = Math.min(batch.bytes.total, batch.bytes.received + bytes)
    this.#batches.set(batchId, { ...batch, bytes: { ...batch.bytes, received } })
  }

  #hold(session: UploadSession, file: File, priority: number) {
    if (session.state === 'done' || session.state === 'failed' || this.#entries.has(session.id)) return
    this.#entries.set(session.id, {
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
      order: ++this.#order,
      ordinal: session.ordinal,
      offset: session.offset,
      chunk: UPLOAD_FIRST_CHUNK,
      attempts: 0,
      leasedUntil: 0,
      xhr: null,
      timer: null,
    })
  }

  async #post(path: string) {
    await this.#json<unknown>(path, { method: 'POST' }).catch(() => {})
  }

  async #send(action: Exclude<DesktopUploadAction, 'restart'>, ref: BatchRef) {
    if (this.#desktop) await this.#desktop.act(action, ref).catch(() => {})
    else if ('batch' in ref) await this.#post(ASSET_API.uploadBatch(ref.batch, action))
    else if (action !== 'cancel') await this.#post(ASSET_API.uploadAction(ref.item, action))
    else
      await fetch(this.#url(ASSET_API.upload(ref.item)), { method: 'DELETE', credentials: 'same-origin' }).catch(
        () => {},
      )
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
    const local = [...this.#entries.values()].filter((entry) =>
      'batch' in ref ? entry.local.batchId === ref.batch : entry.local.id === ref.item,
    )
    for (const entry of local) {
      if (entry.local.phase !== 'failed') continue
      entry.local.phase = 'pending'
      entry.local.error = null
      entry.attempts = 0
    }
    await this.#send('retry', ref)
    this.#emit()
    this.#pump()
  }

  async cancel(ref: BatchRef) {
    for (const entry of [...this.#entries.values()]) {
      if ('batch' in ref ? entry.local.batchId === ref.batch : entry.local.id === ref.item) this.#drop(entry)
    }
    if ('item' in ref) {
      for (const [batchId, list] of Object.entries(this.#items))
        if (list.some((item) => item.id === ref.item))
          this.#items[batchId] = list.filter((item) => item.id !== ref.item)
    }
    this.#emit()
    await this.#send('cancel', ref)
    this.#pump()
  }

  async pauseAll() {
    for (const batch of this.#batches.values()) {
      if (batch.counts.queued > 0) await this.pause({ batch: batch.id })
    }
  }

  async clearFinished() {
    await this.#desktop?.clearFinished().catch(() => {})
    await this.#post(ASSET_API.uploadBatchesClear)
    await this.refresh()
  }

  #drop(entry: Entry) {
    this.#stop(entry, 'pending')
    this.#entries.delete(entry.local.id)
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

  #candidates() {
    const now = Date.now()
    return [...this.#entries.values()]
      .filter((entry) => {
        if (entry.local.phase !== 'pending' || entry.leasedUntil > now) return false
        return entry.state !== 'paused' && entry.state !== 'done' && entry.state !== 'failed'
      })
      .sort((a, b) => a.priority - b.priority || a.order - b.order || a.ordinal - b.ordinal)
  }

  #pump() {
    if (this.#active || this.#moving) return
    const [next] = this.#candidates()
    if (!next) return
    this.#active = next
    void this.#run(next).finally(() => {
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
      xhr.open('PATCH', this.#url(ASSET_API.upload(entry.local.id)))
      xhr.setRequestHeader(UPLOAD_OFFSET_HEADER, String(offset))
      xhr.setRequestHeader(UPLOAD_SENDER_HEADER, this.#sender)
      xhr.responseType = 'json'
      const started = performance.now()
      xhr.upload.onprogress = (event) => {
        if (entry.xhr !== xhr) return
        entry.local.sent = offset + event.loaded
        const seconds = (performance.now() - started) / 1000
        if (seconds > 0.5) entry.local.speed = event.loaded / seconds
        this.#emit()
      }
      xhr.onload = () => {
        entry.xhr = null
        if (xhr.status !== 200 || !xhr.response) {
          reject(new NetworkError(copyOf(uploadCenterCopy).serverStatus(xhr.status)))
          return
        }
        entry.chunk = nextChunkSize(blob.size, performance.now() - started)
        resolve({ kind: 'response', body: xhr.response as UploadPatchResponse })
      }
      xhr.onerror = () => {
        entry.xhr = null
        reject(new NetworkError(copyOf(uploadCenterCopy).offline))
      }
      xhr.onabort = () => resolve({ kind: 'aborted' })
      xhr.send(blob)
    })
  }

  async #current(entry: Entry) {
    const body = await this.#json<{ session: UploadSession | null }>(ASSET_API.upload(entry.local.id))
    return body.session
  }

  #yieldTo(entry: Entry) {
    const [best] = this.#candidates()
    return best !== undefined && best !== entry && best.priority < entry.priority
  }

  async #run(entry: Entry) {
    const { local } = entry
    local.phase = 'sending'
    local.error = null
    this.#emit()
    try {
      if (entry.attempts > 0) {
        const session = await this.#current(entry)
        if (!session) return this.#drop(entry)
        entry.offset = session.offset
      }
      for (;;) {
        if (this.#active !== entry || local.phase !== 'sending') return
        local.sent = entry.offset
        this.#emit()
        const blob = entry.file.slice(entry.offset, Math.min(local.size, entry.offset + entry.chunk))
        let outcome: PatchOutcome
        try {
          outcome = await this.#patch(entry, entry.offset, blob)
        } catch (error) {
          if (error instanceof NetworkError) throw error
          throw new Error(copyOf(uploadCenterCopy).readFailed)
        }
        if (outcome.kind === 'aborted') return
        const body = outcome.body
        entry.attempts = 0
        if (body.ok) {
          this.#credit(entry.local.batchId, body.session.offset - entry.offset)
          entry.offset = body.session.offset
          if (body.session.state === 'done') {
            this.#drop(entry)
            this.#applyItem(body.session)
            return
          }
          if (this.#yieldTo(entry)) {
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
      if (this.#active !== entry) return
      if (error instanceof NetworkError || error instanceof TypeError) {
        entry.attempts += 1
        return this.#later(entry, 'retrying', backoffMs(entry.attempts), copyOf(uploadCenterCopy).offline)
      }
      local.phase = 'failed'
      local.error = (error as Error).message || copyOf(uploadCenterCopy).serverSaveFailed
      local.speed = null
    }
  }
}
