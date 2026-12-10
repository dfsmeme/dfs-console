import { copyOf } from '@dfs/contracts'
import { useSyncExternalStore } from 'react'
import type { AssetItem, UploadPatchResponse, UploadSession } from '../../../shared/api'
import { UPLOAD_OFFSET_HEADER, UPLOAD_SAMPLE_BYTES } from '../../../shared/api'
import { uploadsCopy } from '../copy/lib/uploads'
import { appUrl } from './app-url'

export const STORAGE_MOVING = (): string => copyOf(uploadsCopy).storageMoving
export const MIN_CHUNK = 1024 * 1024
export const MAX_CHUNK = 32 * 1024 * 1024
export const FIRST_CHUNK = 4 * 1024 * 1024
const TARGET_SECONDS = 8
const CHUNK_STEP = 256 * 1024
const MAX_BACKOFF_MS = 30_000
const MOVING_RETRY_MS = 3000

export type UploadItemState =
  | 'queued'
  | 'uploading'
  | 'paused'
  | 'retrying'
  | 'waiting'
  | 'finishing'
  | 'done'
  | 'failed'

export interface PickedFile {
  file: File
  folderPath: string | null
}

export interface UploadItem {
  key: string
  name: string
  folderPath: string | null
  size: number
  projectId: string | null
  sessionId: string | null
  offset: number
  sent: number
  state: UploadItemState
  error: string | null
  speed: number | null
  asset: AssetItem | null
  assetId: string | null
  duplicate: boolean
  attempts: number
}

export function nextChunkSize(bytes: number, ms: number) {
  if (ms <= 0 || bytes <= 0) return FIRST_CHUNK
  const ideal = (bytes / ms) * 1000 * TARGET_SECONDS
  const rounded = Math.round(ideal / CHUNK_STEP) * CHUNK_STEP
  return Math.max(MIN_CHUNK, Math.min(MAX_CHUNK, rounded))
}

export function backoffMs(attempt: number) {
  return Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.max(0, attempt - 1))
}

async function base64Of(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(text)
}

export async function fileSample(file: Blob) {
  const length = Math.min(file.size, UPLOAD_SAMPLE_BYTES)
  try {
    const [head, tail] = await Promise.all([
      base64Of(file.slice(0, length)),
      base64Of(file.slice(file.size - length, file.size)),
    ])
    return { head, tail }
  } catch {
    throw new Error(copyOf(uploadsCopy).readFailed)
  }
}

export function uploadFraction(item: Pick<UploadItem, 'sent' | 'size' | 'state'>) {
  if (item.state === 'done') return 1
  return item.size ? Math.min(1, item.sent / item.size) : 0
}

interface Entry {
  item: UploadItem
  file: File | null
  xhr: XMLHttpRequest | null
  chunk: number
  timer: ReturnType<typeof setTimeout> | null
}

class NetworkError extends Error {}

type PatchOutcome = { kind: 'response'; body: UploadPatchResponse } | { kind: 'aborted' }

export class UploadQueue {
  readonly #entries: Entry[] = []
  readonly #listeners = new Set<() => void>()
  #snapshot: UploadItem[] = []
  #active: Entry | null = null
  #counter = 0
  #held = false
  onDone: (item: UploadItem) => void = () => {}

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  items = () => this.#snapshot

  #emit() {
    this.#snapshot = this.#entries.map((entry) => ({ ...entry.item }))
    for (const listener of this.#listeners) listener()
  }

  #find(key: string) {
    return this.#entries.find((entry) => entry.item.key === key)
  }

  add(files: readonly PickedFile[], projectId: string | null) {
    for (const { file, folderPath } of files) {
      this.#entries.push({
        item: {
          key: `u${++this.#counter}`,
          name: file.name,
          folderPath,
          size: file.size,
          projectId,
          sessionId: null,
          offset: 0,
          sent: 0,
          state: 'queued',
          error: null,
          speed: null,
          asset: null,
          assetId: null,
          duplicate: false,
          attempts: 0,
        },
        file,
        xhr: null,
        chunk: FIRST_CHUNK,
        timer: null,
      })
    }
    this.#emit()
    this.#pump()
  }

  pause(key: string) {
    const entry = this.#find(key)
    if (!entry || ['done', 'failed', 'paused'].includes(entry.item.state)) return
    entry.item.state = 'paused'
    this.#stop(entry)
    this.#emit()
    this.#pump()
  }

  resume(key: string) {
    const entry = this.#find(key)
    if (!entry || (entry.item.state !== 'paused' && entry.item.state !== 'failed')) return
    entry.item.state = 'queued'
    entry.item.error = null
    entry.item.attempts = 0
    this.#emit()
    this.#pump()
  }

  async cancel(key: string) {
    const entry = this.#find(key)
    if (!entry) return
    this.#stop(entry)
    this.#entries.splice(this.#entries.indexOf(entry), 1)
    this.#emit()
    this.#pump()
    if (entry.item.sessionId && entry.item.state !== 'done') {
      await fetch(appUrl(`api/uploads/${entry.item.sessionId}`), { method: 'DELETE' }).catch(() => {})
    }
  }

  dismissFinished() {
    for (let index = this.#entries.length - 1; index >= 0; index--) {
      if (this.#entries[index]?.item.state === 'done') this.#entries.splice(index, 1)
    }
    this.#emit()
  }

  hold() {
    this.#held = true
    for (const entry of this.#entries) {
      if (!['queued', 'uploading', 'finishing', 'retrying', 'waiting'].includes(entry.item.state)) continue
      this.#stop(entry)
      entry.item.state = 'waiting'
      entry.item.error = STORAGE_MOVING()
      entry.item.speed = null
    }
    this.#emit()
  }

  wake() {
    this.#held = false
    for (const entry of this.#entries) {
      if (entry.item.state !== 'retrying' && entry.item.state !== 'waiting') continue
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = null
      entry.item.state = 'queued'
    }
    this.#emit()
    this.#pump()
  }

  #stop(entry: Entry) {
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = null
    const xhr = entry.xhr
    entry.xhr = null
    xhr?.abort()
    if (this.#active === entry) this.#active = null
  }

  #pump() {
    if (this.#active || this.#held) return
    const next = this.#entries.find((entry) => entry.item.state === 'queued')
    if (!next) return
    this.#active = next
    void this.#run(next).finally(() => {
      if (this.#active === next) this.#active = null
      this.#pump()
    })
  }

  #later(entry: Entry, state: 'retrying' | 'waiting', ms: number, error: string | null) {
    entry.item.state = state
    entry.item.error = error
    entry.item.speed = null
    entry.timer = setTimeout(() => {
      entry.timer = null
      if (entry.item.state !== state) return
      entry.item.state = 'queued'
      this.#emit()
      this.#pump()
    }, ms)
    this.#emit()
  }

  async #session(entry: Entry): Promise<UploadSession> {
    if (entry.item.sessionId) {
      const res = await fetch(appUrl(`api/uploads/${entry.item.sessionId}`), { cache: 'no-store' })
      if (!res.ok) throw new NetworkError(`${res.status}`)
      const { session } = (await res.json()) as { session: UploadSession | null }
      if (session) return session
      entry.item.sessionId = null
    }
    const file = entry.file as File
    const sample = await fileSample(file)
    const res = await fetch(appUrl('api/uploads'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: file.name,
        size: file.size,
        type: file.type,
        lastModified: file.lastModified,
        projectId: entry.item.projectId,
        folderPath: entry.item.folderPath,
        ...sample,
      }),
    })
    if (!res.ok) throw new NetworkError(`${res.status}`)
    const body = (await res.json()) as { ok: true; session: UploadSession } | { ok: false; error: string }
    if (!body.ok) throw new Error(body.error)
    entry.item.sessionId = body.session.id
    return body.session
  }

  #patch(entry: Entry, offset: number, blob: Blob): Promise<PatchOutcome> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      entry.xhr = xhr
      xhr.open('PATCH', appUrl(`api/uploads/${entry.item.sessionId}`))
      xhr.setRequestHeader(UPLOAD_OFFSET_HEADER, String(offset))
      xhr.responseType = 'json'
      const started = performance.now()
      xhr.upload.onprogress = (event) => {
        if (entry.xhr !== xhr || this.#held) return
        entry.item.sent = offset + event.loaded
        if (entry.item.sent >= entry.item.size) entry.item.state = 'finishing'
        const seconds = (performance.now() - started) / 1000
        if (seconds > 0.5) entry.item.speed = event.loaded / seconds
        this.#emit()
      }
      xhr.onload = () => {
        entry.xhr = null
        if (xhr.status !== 200 || !xhr.response) {
          reject(new NetworkError(copyOf(uploadsCopy).serverStatus(xhr.status)))
          return
        }
        entry.chunk = nextChunkSize(blob.size, performance.now() - started)
        resolve({ kind: 'response', body: xhr.response as UploadPatchResponse })
      }
      xhr.onerror = () => {
        entry.xhr = null
        reject(new NetworkError(copyOf(uploadsCopy).offline))
      }
      xhr.onabort = () => resolve({ kind: 'aborted' })
      xhr.send(blob)
    })
  }

  async #run(entry: Entry) {
    const { item } = entry
    if (!entry.file) {
      item.state = 'failed'
      item.error = copyOf(uploadsCopy).pickAgain
      this.#emit()
      return
    }
    item.state = 'uploading'
    item.error = null
    this.#emit()
    try {
      let session = await this.#session(entry)
      for (;;) {
        if (this.#active !== entry || item.state !== 'uploading') return
        item.offset = session.offset
        item.sent = session.offset
        if (session.state === 'done') return this.#finished(entry, null, session)
        if (session.state === 'failed') throw new Error(session.error ?? copyOf(uploadsCopy).serverSaveFailed)
        if (session.offset >= item.size) item.state = 'finishing'
        this.#emit()
        const blob = entry.file.slice(session.offset, Math.min(item.size, session.offset + entry.chunk))
        const outcome = await this.#patch(entry, session.offset, blob)
        if (outcome.kind === 'aborted') return
        const body = outcome.body
        item.attempts = 0
        if (body.ok) {
          session = body.session
          if (session.state === 'done') return this.#finished(entry, body.asset, session)
          item.state = 'uploading'
          continue
        }
        if (body.reason === 'offset' && body.session) {
          session = body.session
          continue
        }
        if (body.reason === 'moving') {
          if (this.#held) return
          return this.#later(entry, 'waiting', MOVING_RETRY_MS, STORAGE_MOVING())
        }
        if (body.reason === 'gone') {
          item.sessionId = null
          session = await this.#session(entry)
          continue
        }
        throw new Error(body.error)
      }
    } catch (error) {
      if (this.#active !== entry) return
      if (error instanceof NetworkError || error instanceof TypeError) {
        item.attempts += 1
        return this.#later(entry, 'retrying', backoffMs(item.attempts), copyOf(uploadsCopy).offlineRetry)
      }
      item.state = 'failed'
      item.error = (error as Error).message
      item.speed = null
      this.#emit()
    }
  }

  #finished(entry: Entry, asset: AssetItem | null, session: Pick<UploadSession, 'assetId' | 'duplicate'>) {
    entry.item.state = 'done'
    entry.item.duplicate = session.duplicate
    entry.item.assetId = asset?.id ?? session.assetId
    entry.item.sent = entry.item.size
    entry.item.offset = entry.item.size
    entry.item.speed = null
    entry.item.asset = asset
    entry.file = null
    this.#emit()
    this.onDone({ ...entry.item })
  }
}

export const uploadQueue = new UploadQueue()

export function useUploads() {
  return useSyncExternalStore(uploadQueue.subscribe, uploadQueue.items)
}

if (typeof window !== 'undefined') window.addEventListener('online', () => uploadQueue.wake())
