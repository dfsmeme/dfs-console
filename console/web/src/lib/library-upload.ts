import {
  ASSET_API,
  ASSETS_PLUGIN_ID,
  AssetCardResponse,
  type CreateUploadBody,
  type CreateUploadResponse,
  copyOf,
  pluginBase,
  refHandoffId,
  textLanguage,
  UPLOAD_OFFSET_HEADER,
  UPLOAD_SAMPLE_BYTES,
  type UploadPatchResponse,
  type UploadSession,
} from '@dfs/contracts'
import type { PluginStatus } from '../../../shared/api'
import { libraryUploadAgentText } from '../agent-text/lib/library-upload'
import { libraryUploadCopy } from '../copy/lib/library-upload'
import { openGlobalPlugin } from './global-plugins'

export const CHUNK_BYTES = 8 * 1024 * 1024
const MAX_RETRIES = 5
const MOVING_RETRY_MS = 3000
const START_TIMEOUT_MS = 30_000
const START_POLL_MS = 500

export class UploadCancelled extends Error {}

export function libraryUrl(path: string) {
  return `${pluginBase(null, ASSETS_PLUGIN_ID)}${path}`
}

export function libraryStatus(plugins: readonly PluginStatus[] | null) {
  return plugins?.find((plugin) => plugin.pluginId === ASSETS_PLUGIN_ID) ?? null
}

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(new UploadCancelled())
      },
      { once: true },
    )
  })
}

async function healthy() {
  try {
    const res = await fetch(libraryUrl(ASSET_API.health), { cache: 'no-store', credentials: 'same-origin' })
    return res.ok
  } catch {
    return false
  }
}

async function currentStatus() {
  try {
    const res = await fetch('/api/plugins', { cache: 'no-store', credentials: 'same-origin' })
    if (!res.ok) return null
    return libraryStatus((await res.json()) as PluginStatus[])
  } catch {
    return null
  }
}

export async function ensureLibrary(status: PluginStatus | null) {
  if (!status) throw new Error(copyOf(libraryUploadCopy).notInstalled)
  if (status.state === 'running' && (await healthy())) return
  if (status.state !== 'running' && status.state !== 'starting') {
    await openGlobalPlugin(ASSETS_PLUGIN_ID).catch((error: Error) => {
      throw new Error(copyOf(libraryUploadCopy).notStarted(error.message))
    })
  }
  const deadline = Date.now() + START_TIMEOUT_MS
  while (Date.now() < deadline) {
    const now = await currentStatus()
    if (now?.state === 'failed' || now?.state === 'stopped')
      throw new Error(copyOf(libraryUploadCopy).notStarted(now.reason ?? ''))
    if (now?.state === 'running' && (await healthy())) return
    await wait(START_POLL_MS)
  }
  throw new Error(copyOf(libraryUploadCopy).startTimeout)
}

async function base64Of(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(text)
}

async function sample(file: File) {
  const length = Math.min(file.size, UPLOAD_SAMPLE_BYTES)
  try {
    const [head, tail] = await Promise.all([
      base64Of(file.slice(0, length)),
      base64Of(file.slice(file.size - length, file.size)),
    ])
    return { head, tail }
  } catch {
    throw new Error(copyOf(libraryUploadCopy).readFailed)
  }
}

class NetworkError extends Error {}

async function postJson<T>(path: string, body: unknown, signal: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(libraryUrl(path), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    })
  } catch (error) {
    if (signal.aborted) throw new UploadCancelled()
    throw new NetworkError((error as Error).message)
  }
  if (!res.ok) throw new NetworkError(copyOf(libraryUploadCopy).serverStatus(res.status))
  return (await res.json()) as T
}

async function createSession(file: File, projectId: string | null, signal: AbortSignal) {
  const body: CreateUploadBody = {
    name: file.name,
    size: file.size,
    type: file.type,
    lastModified: file.lastModified,
    projectId,
    ...(await sample(file)),
  }
  const created = await postJson<CreateUploadResponse>(ASSET_API.uploads, body, signal)
  if (!created.ok) throw new Error(created.error)
  return created.session
}

function patchChunk(
  sessionId: string,
  offset: number,
  blob: Blob,
  signal: AbortSignal,
  onSent: (sent: number) => void,
): Promise<UploadPatchResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const abort = () => xhr.abort()
    signal.addEventListener('abort', abort, { once: true })
    xhr.open('PATCH', libraryUrl(ASSET_API.upload(sessionId)))
    xhr.setRequestHeader(UPLOAD_OFFSET_HEADER, String(offset))
    xhr.responseType = 'json'
    xhr.upload.onprogress = (event) => onSent(offset + event.loaded)
    xhr.onload = () => {
      signal.removeEventListener('abort', abort)
      if (xhr.status !== 200 || !xhr.response)
        reject(new NetworkError(copyOf(libraryUploadCopy).serverStatus(xhr.status)))
      else resolve(xhr.response as UploadPatchResponse)
    }
    xhr.onerror = () => {
      signal.removeEventListener('abort', abort)
      reject(new NetworkError(copyOf(libraryUploadCopy).offline))
    }
    xhr.onabort = () => reject(new UploadCancelled())
    xhr.send(blob)
  })
}

export interface UploadOptions {
  projectId: string | null
  signal: AbortSignal
  onProgress: (sent: number) => void
}

async function cancelSession(sessionId: string | null) {
  if (!sessionId) return
  await fetch(libraryUrl(ASSET_API.upload(sessionId)), { method: 'DELETE', credentials: 'same-origin' }).catch(() => {})
}

async function currentSession(session: UploadSession): Promise<UploadSession | null> {
  try {
    const res = await fetch(libraryUrl(ASSET_API.upload(session.id)), { cache: 'no-store', credentials: 'same-origin' })
    if (!res.ok) return session
    return ((await res.json()) as { session: UploadSession | null }).session
  } catch {
    return session
  }
}

export async function uploadToLibrary(file: File, { projectId, signal, onProgress }: UploadOptions): Promise<string> {
  const current: { session: UploadSession | null } = { session: null }
  let failures = 0
  try {
    for (;;) {
      if (signal.aborted) throw new UploadCancelled()
      try {
        const session = current.session ?? (await createSession(file, projectId, signal))
        current.session = session
        onProgress(session.offset)
        if (session.state === 'done' && session.assetId) return session.assetId
        if (session.state === 'failed') throw new Error(session.error ?? copyOf(libraryUploadCopy).offline)
        const chunk = file.slice(session.offset, Math.min(file.size, session.offset + CHUNK_BYTES))
        const reply = await patchChunk(session.id, session.offset, chunk, signal, onProgress)
        failures = 0
        if (reply.ok || (reply.reason === 'offset' && reply.session)) {
          current.session = reply.session
          continue
        }
        if (reply.reason === 'gone') {
          current.session = null
          continue
        }
        if (reply.reason === 'moving') {
          await wait(MOVING_RETRY_MS, signal)
          continue
        }
        throw new Error(reply.error)
      } catch (error) {
        if (!(error instanceof NetworkError) || failures >= MAX_RETRIES) throw error
        failures += 1
        await wait(1000 * 2 ** (failures - 1), signal)
        if (current.session) current.session = await currentSession(current.session)
      }
    }
  } catch (error) {
    if (error instanceof UploadCancelled) await cancelSession(current.session?.id ?? null)
    throw error
  }
}

export interface UploadedCard {
  title: string
  text: string
  handoff: string
}

export function hasCardFor(cards: readonly { handoff: string | null }[], handoff: string) {
  return cards.some((card) => card.handoff === handoff)
}

export async function libraryCard(assetId: string, projectId: string | null): Promise<UploadedCard | null> {
  const res = await fetch(libraryUrl(ASSET_API.card(assetId, projectId, textLanguage())), {
    cache: 'no-store',
    credentials: 'same-origin',
  })
  if (!res.ok) return null
  const parsed = AssetCardResponse.safeParse(await res.json())
  return parsed.success ? parsed.data.card : null
}

export function fallbackCard(assetId: string, name: string): UploadedCard {
  const agent = copyOf(libraryUploadAgentText)
  return {
    title: copyOf(libraryUploadCopy).cardTitle(name),
    text: [agent.intro(name), agent.idLine(assetId), agent.toolNote].join('\n'),
    handoff: refHandoffId('asset', assetId),
  }
}
