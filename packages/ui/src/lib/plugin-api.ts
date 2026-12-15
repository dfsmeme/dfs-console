import type { EffectBrief } from '@dfs/contracts'
import { appUrl, ownedUrl } from './app-url'
import { fetchThroughEvents } from './event-requests'
import { whenEventsBack } from './event-socket'
import { replyMessage } from './failure'

export interface LibraryReadyResponse {
  ok: boolean
  error: string | null
}

export interface FilesResponse {
  files: string[]
}

export interface EffectsResponse {
  ok: boolean
  error: string | null
  effects: EffectBrief[]
}

export async function readJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(replyMessage(res.status, text))
  }
  return (await res.json()) as T
}

export function postJson<T>(path: string, body: unknown = {}) {
  return fetchThroughEvents(ownedUrl(path), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }).then((res) => readJson<T>(res))
}

export function fetchOwned<T>(path: string) {
  return whenEventsBack()
    .then(() => fetchThroughEvents(ownedUrl(path), { cache: 'no-store' }))
    .then((res) => readJson<T>(res))
}

export function getJson<T>(path: string, signal?: AbortSignal) {
  return whenEventsBack()
    .then(() => {
      signal?.throwIfAborted()
      return fetchThroughEvents(appUrl(path), { cache: 'no-store', signal })
    })
    .then((res) => readJson<T>(res))
}

export const fetchLibraryReady = (signal?: AbortSignal) => getJson<LibraryReadyResponse>('api/library', signal)
export const fetchFiles = (query: string, signal?: AbortSignal) =>
  getJson<FilesResponse>(`api/files?q=${encodeURIComponent(query)}`, signal)
export const fetchEffects = () => getJson<EffectsResponse>('api/effects')
export const effectCoverUrl = (id: string) => appUrl(`api/effects/${encodeURIComponent(id)}/cover`)
export const fileThumbnailUrl = (path: string) => appUrl(`api/media/file?p=${encodeURIComponent(path)}`)
