import { AsyncLocalStorage } from 'node:async_hooks'
import {
  AddProjectAssetResponse,
  copyOf,
  EDITOR_PLUGIN_ID,
  hostPluginPath,
  isRemoteThread,
  PLUGIN_TOKEN_HEADER,
  PROJECT_ASSETS_API,
  REMOTE_ADOPTION_HEADER,
  REMOTE_MACHINE_HEADER,
  TURN_THREAD_HEADER,
} from '@dfs/contracts'
import { adoptCopy } from './copy/adopt.ts'

export const ADOPT_TIMEOUT_MS = 11 * 60_000

export interface AdoptOptions {
  hostUrl: string | null
  token: string | null
  projectId: string | null
  fetch?: typeof fetch
  timeoutMs?: number
}

export type AdoptResult = { ok: true } | { ok: false; error: string }

export type AdoptAssets = (ids: readonly string[], threadId?: string | null) => Promise<AdoptResult>

const remoteAdoption = new AsyncLocalStorage<string>()

export function withRemoteAdoption<T>(headers: Headers, run: () => T) {
  const key = headers.get(REMOTE_ADOPTION_HEADER)
  if (key !== null || headers.has(REMOTE_MACHINE_HEADER) || isRemoteThread(headers.get(TURN_THREAD_HEADER)))
    return remoteAdoption.run(key ?? '', run)
  return run()
}

export function newAssetIds(before: Iterable<string>, after: Iterable<string>) {
  const had = new Set(before)
  return [...new Set(after)].filter((id) => !had.has(id))
}

export function assetAdopter({
  hostUrl,
  token,
  projectId,
  fetch: call = fetch,
  timeoutMs = ADOPT_TIMEOUT_MS,
}: AdoptOptions): AdoptAssets {
  const post = (path: string, body: unknown, signal: AbortSignal, threadId: string | null = null) => {
    const key = remoteAdoption.getStore()
    return call(`${hostUrl}${hostPluginPath(projectId, EDITOR_PLUGIN_ID, path)}`, {
      method: 'POST',
      headers: {
        [PLUGIN_TOKEN_HEADER]: token ?? '',
        'content-type': 'application/json',
        ...(threadId ? { [TURN_THREAD_HEADER]: threadId } : {}),
        ...(key ? { [REMOTE_ADOPTION_HEADER]: key } : {}),
      },
      body: JSON.stringify(body),
      signal,
    })
  }
  const adoptOne = async (
    assetId: string,
    threadId: string | null,
    remaining: readonly string[],
  ): Promise<AdoptResult & { path?: string; added?: boolean }> => {
    const copy = copyOf(adoptCopy)
    let answer: unknown
    try {
      const res = await post(
        `${PROJECT_ASSETS_API.add}?wait=1`,
        { assetId, adopt: 'reference', ...(remaining.length ? { remaining } : {}) },
        AbortSignal.timeout(timeoutMs),
        threadId,
      )
      if (res.status === 403 && remoteAdoption.getStore()) return { ok: false, error: copy.notShared }
      if (!res.ok) return { ok: false, error: copy.failed(assetId, copy.unreachable(`HTTP ${res.status}`)) }
      answer = await res.json()
    } catch (error) {
      const reason =
        (error as Error).name === 'TimeoutError' ? copy.stillPulling : copy.unreachable((error as Error).message)
      return { ok: false, error: copy.failed(assetId, reason) }
    }
    const parsed = AddProjectAssetResponse.safeParse(answer)
    if (!parsed.success) return { ok: false, error: copy.failed(assetId, copy.badAnswer) }
    if (!parsed.data.ok) return { ok: false, error: copy.failed(assetId, parsed.data.error) }
    return { ok: true, path: parsed.data.path, added: parsed.data.added }
  }
  const undo = async (added: readonly { assetId: string; path: string }[]) => {
    for (const entry of added)
      await post(PROJECT_ASSETS_API.remove, entry, AbortSignal.timeout(30_000))
        .then((res) => res.body?.cancel())
        .catch(() => {})
  }
  return async (ids, threadId = null) => {
    const key = remoteAdoption.getStore()
    if ((key !== undefined || isRemoteThread(threadId)) && (!key || !hostUrl || !token || !projectId))
      return { ok: false, error: copyOf(adoptCopy).notShared }
    if (!hostUrl || !token || !projectId) return { ok: true }
    const added: { assetId: string; path: string }[] = []
    const unique = [...new Set(ids)]
    for (const [index, id] of unique.entries()) {
      const result = await adoptOne(id, threadId, key && index === 0 ? unique.slice(1) : [])
      if (!result.ok) {
        await undo(added)
        return result
      }
      if (result.added && result.path) added.push({ assetId: id, path: result.path })
    }
    return { ok: true }
  }
}
