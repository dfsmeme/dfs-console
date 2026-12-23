import { open } from 'node:fs/promises'
import {
  ASSET_API,
  ASSET_ID_PATTERN,
  type CreateUploadBatchResponse,
  copyOf,
  REMOTE_REF_PREFIX,
  UPLOAD_SAMPLE_BYTES,
  type UploadSession,
} from '@dfs/contracts'
import { remoteBridgeText } from '../agent-text/remote/bridge.ts'
import { remoteCopy } from '../copy/remote.ts'
import type { Transfers } from '../transfers.ts'
import { RELAY_PIECE_BYTES, RELAY_PIECE_TIMEOUT_MS, type RelayReply } from './assets-relay.ts'
import type { RemoteProjectKey } from './bridge.ts'
import { RemoteError } from './files.ts'
import type { RemoteGrantee } from './grantee.ts'
import type { LocalAssetFile, LocalAssets } from './local-assets.ts'

export const SHIP_WAIT_MS = 20_000
const RECONNECT_WAIT_MS = 5 * 60_000
const TRANSFER_DEVICE = 'transfer'
const TRANSFER_SENDER = 'transfer'

type Grantee = Pick<RemoteGrantee, 'call' | 'online' | 'projects'>

const ASSET_REF = new RegExp(`(?:${REMOTE_REF_PREFIX}([A-Za-z0-9_-]{1,80})~)?(${ASSET_ID_PATTERN})`, 'g')

export interface FoundRefs {
  local: Set<string>
  here: Set<string>
  elsewhere: Set<string>
}

export function assetRefsIn(value: unknown, projectPeer: string, found: FoundRefs = emptyRefs()): FoundRefs {
  if (typeof value === 'string') {
    for (const match of value.matchAll(ASSET_REF)) {
      const machine = match[1]
      const id = match[2] as string
      if (!machine) found.local.add(id)
      else if (machine === projectPeer) found.here.add(id)
      else found.elsewhere.add(`${REMOTE_REF_PREFIX}${machine}~${id}`)
    }
  } else if (Array.isArray(value)) for (const item of value) assetRefsIn(item, projectPeer, found)
  else if (value && typeof value === 'object')
    for (const item of Object.values(value)) assetRefsIn(item, projectPeer, found)
  return found
}

function emptyRefs(): FoundRefs {
  return { local: new Set(), here: new Set(), elsewhere: new Set() }
}

export function rewriteAssetRefs<T>(value: T, projectPeer: string, shipped: ReadonlyMap<string, string>): T {
  if (typeof value === 'string')
    return value.replace(ASSET_REF, (whole, machine: string | undefined, id: string) => {
      if (machine === projectPeer) return id
      if (!machine) return shipped.get(id) ?? id
      return whole
    }) as T
  if (Array.isArray(value)) return value.map((item) => rewriteAssetRefs(item, projectPeer, shipped)) as T
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, rewriteAssetRefs(item, projectPeer, shipped)]),
    ) as T
  return value
}

export function qualifyAssetRefs<T>(value: T, projectPeer: string): T {
  if (typeof value === 'string')
    return value.replace(ASSET_REF, (whole, machine: string | undefined, id: string) =>
      machine ? whole : `${REMOTE_REF_PREFIX}${projectPeer}~${id}`,
    ) as T
  if (Array.isArray(value)) return value.map((item) => qualifyAssetRefs(item, projectPeer)) as T
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, qualifyAssetRefs(item, projectPeer)]),
    ) as T
  return value
}

export type ShipResult =
  | { ok: true; id: string }
  | { ok: false; kind: 'pending'; name: string; bytes: number; total: number }
  | { ok: false; kind: 'failed'; name: string; error: string }

interface TransferKey extends RemoteProjectKey {
  threadId: string
  generation: number
}

interface Job {
  name: string
  bytes: number
  total: number
  stop: AbortController
  promise: Promise<ShipResult>
  result: ShipResult | null
  doneAt: number
}

const RESULT_KEEP_MS = 10 * 60_000

export interface ShipperDeps {
  grantee: Grantee
  local: Pick<LocalAssets, 'file'>
  transfers: Pick<Transfers, 'start'> | null
  piece?: number
  reconnectWaitMs?: number
}

const say = (language: 'zh' | 'en') => remoteBridgeText[language]

export class AssetShipper {
  readonly #deps: ShipperDeps
  readonly #jobs = new Map<string, Job>()

  constructor(deps: ShipperDeps) {
    this.#deps = deps
  }

  isLocal(id: string) {
    return this.#deps.local.file(id).then((file) => file !== null)
  }

  #grant(key: RemoteProjectKey) {
    return this.#deps.grantee
      .projects()
      .find(
        (p) =>
          p.peerId === key.peerId &&
          p.projectId === key.projectId &&
          (p.status === 'online' || p.status === 'offline') &&
          p.scopes.includes('edit'),
      )
  }

  async ship(
    key: RemoteProjectKey,
    threadId: string,
    assetId: string,
    language: 'zh' | 'en',
    waitMs = SHIP_WAIT_MS,
  ): Promise<ShipResult> {
    const grant = this.#grant(key)
    if (!grant) return { ok: false, kind: 'failed', name: assetId, error: remoteCopy[language].projectNotGranted }
    const jobKey = JSON.stringify([key.peerId, key.projectId, grant.generation, threadId, assetId])
    for (const [other, stale] of this.#jobs)
      if (stale.result && Date.now() - stale.doneAt > RESULT_KEEP_MS) this.#jobs.delete(other)
    let job = this.#jobs.get(jobKey)
    if (job?.result) {
      this.#jobs.delete(jobKey)
      return job.result
    }
    if (!job) {
      const created: Job = {
        name: assetId,
        bytes: 0,
        total: 0,
        stop: new AbortController(),
        result: null,
        doneAt: 0,
        promise: Promise.resolve(null as unknown as ShipResult),
      }
      created.promise = this.#run(created, { ...key, threadId, generation: grant.generation }, assetId, language).then(
        (result) => {
          created.result = result
          created.doneAt = Date.now()
          return result
        },
      )
      this.#jobs.set(jobKey, created)
      job = created
    }
    const current = job
    const result = await Promise.race([
      current.promise,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), waitMs).unref?.()),
    ])
    if (!result) return { ok: false, kind: 'pending', name: current.name, bytes: current.bytes, total: current.total }
    this.#jobs.delete(jobKey)
    return result
  }

  async #relay(key: TransferKey, args: Record<string, unknown>, timeoutMs?: number) {
    if (this.#grant(key)?.generation !== key.generation)
      throw new RemoteError('stale-generation', copyOf(remoteCopy).staleGeneration)
    const reply = (await this.#deps.grantee.call(
      key.peerId,
      key.projectId,
      'assets.upload',
      { device: TRANSFER_DEVICE, ...args },
      key.threadId,
      timeoutMs,
    )) as RelayReply
    const body = reply.body as { error?: unknown } | null
    if (reply.status >= 400)
      throw new RemoteError('plugin-failed', typeof body?.error === 'string' ? body.error : String(reply.status))
    return reply.body
  }

  async #waitOnline(peerId: string, signal: AbortSignal) {
    const deadline = Date.now() + (this.#deps.reconnectWaitMs ?? RECONNECT_WAIT_MS)
    while (!this.#deps.grantee.online(peerId)) {
      if (signal.aborted || Date.now() >= deadline) return false
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
    return true
  }

  async #samples(file: LocalAssetFile) {
    const handle = await open(file.path, 'r')
    try {
      const length = Math.min(file.size, UPLOAD_SAMPLE_BYTES)
      const head = Buffer.alloc(length)
      const tail = Buffer.alloc(length)
      await handle.read(head, 0, length, 0)
      await handle.read(tail, 0, length, file.size - length)
      return { head: head.toString('base64'), tail: tail.toString('base64') }
    } finally {
      await handle.close()
    }
  }

  async #run(job: Job, key: TransferKey, assetId: string, language: 'zh' | 'en') {
    const { threadId } = key
    const t = say(language)
    const machine = this.#deps.grantee.projects().find((p) => p.peerId === key.peerId)?.peerName ?? key.peerId
    const file = await this.#deps.local.file(assetId)
    if (!file) return { ok: false as const, kind: 'failed' as const, name: assetId, error: t.noLocalAsset(assetId) }
    job.name = file.name
    job.total = file.size
    const signal = job.stop.signal
    const handle =
      this.#deps.transfers?.start({
        threadId,
        name: file.name,
        kind: 'machine',
        to: machine,
        total: file.size,
        stop: () => job.stop.abort(),
      }) ?? null
    let session: UploadSession | null = null
    let cleanupPath: string | null = null
    const fail = (error: string, reachable = true): ShipResult => {
      if (signal.aborted) handle?.stopped()
      else handle?.fail(error)
      const half = session
      if (reachable && cleanupPath && half && half.state !== 'done')
        void this.#relay(key, { method: 'DELETE', path: cleanupPath }).catch(() => {})
      return { ok: false, kind: 'failed', name: file.name, error: signal.aborted ? t.shipStopped(file.name) : error }
    }
    for (;;) {
      if (signal.aborted) return fail('')
      try {
        if (!session) {
          const created = (await this.#relay(key, {
            method: 'POST',
            path: 'api/upload-batches',
            json: {
              target: { kind: 'library', projectId: key.projectId },
              projectId: key.projectId,
              folder: null,
              backend: 'browser',
              items: [
                {
                  name: file.name,
                  size: file.size,
                  type: file.mimeType,
                  ...(await this.#samples(file)),
                  origin: { assetId },
                },
              ],
            },
          })) as CreateUploadBatchResponse
          if (!created.ok) return fail(created.error)
          const first = created.items[0] as UploadSession | undefined
          const batchId = created.batch.id
          if (!first || !batchId || first.batchId !== batchId || first.state === 'failed')
            return fail(first?.error ?? t.shipFailed(file.name, ''))
          cleanupPath = ASSET_API.uploadBatchItem(batchId, first.id)
          const checked = (await this.#relay(key, {
            method: 'POST',
            path: `api/uploads/${encodeURIComponent(first.id)}/precheck`,
            json: { sha256: file.hash },
          })) as { session: UploadSession | null }
          session = checked.session ?? first
        } else {
          const current = (await this.#relay(key, {
            method: 'GET',
            path: `api/uploads/${encodeURIComponent(session.id)}`,
          })) as { session: UploadSession | null }
          if (!current.session) {
            session = null
            continue
          }
          session = current.session
        }
        if (session.state === 'paused') {
          await this.#relay(key, { method: 'POST', path: `api/uploads/${encodeURIComponent(session.id)}/resume` })
          session = { ...session, state: 'uploading' }
        }
        job.bytes = session.offset
        handle?.progress(session.offset)
        while (session.state !== 'done') {
          if (session.state === 'failed') return fail(t.shipFailed(file.name, session.error ?? ''))
          if (signal.aborted) return fail('')
          const offset = session.offset
          const size = Math.min(this.#deps.piece ?? RELAY_PIECE_BYTES, file.size - offset)
          const piece = Buffer.alloc(size)
          const reader = await open(file.path, 'r')
          try {
            await reader.read(piece, 0, size, offset)
          } finally {
            await reader.close()
          }
          const answer = (await this.#relay(
            key,
            {
              method: 'PATCH',
              path: `api/uploads/${encodeURIComponent(session.id)}`,
              offset,
              sender: TRANSFER_SENDER,
              data: piece.toString('base64'),
            },
            RELAY_PIECE_TIMEOUT_MS,
          )) as { ok: boolean; reason?: string; error?: string; session: UploadSession | null }
          if (!answer.session) return fail(t.shipFailed(file.name, answer.error ?? ''))
          if (!answer.ok && answer.reason !== 'offset') {
            if (answer.reason === 'leased' || answer.reason === 'moving') {
              await new Promise((resolve) => setTimeout(resolve, 3000))
              continue
            }
            return fail(t.shipFailed(file.name, answer.error ?? ''))
          }
          session = answer.session
          job.bytes = session.offset
          handle?.progress(session.offset)
        }
        if (!session.assetId) return fail(t.shipFailed(file.name, ''))
        handle?.done()
        return { ok: true as const, id: session.assetId }
      } catch (error) {
        const code = (error as { code?: unknown }).code
        if (code === 'offline' || code === 'timeout') {
          if (await this.#waitOnline(key.peerId, signal)) continue
          return fail(t.shipOffline(file.name, machine), false)
        }
        return fail(t.shipFailed(file.name, (error as Error).message))
      }
    }
  }
}
