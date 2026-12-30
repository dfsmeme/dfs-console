import { withDetail } from '@dfs/contracts'
import { appUrl } from './app-url'
import { fetchThroughEvents } from './event-requests'

export function pluginRequests(unreachable: () => string, badResponse: () => string) {
  async function reach<T>(path: string, init: RequestInit): Promise<T> {
    let res: Response
    try {
      res = await fetchThroughEvents(appUrl(path), init)
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw error
      throw new Error(withDetail(unreachable(), (error as Error).message))
    }
    if (res.ok) return res.json() as Promise<T>
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? withDetail(badResponse(), `HTTP ${res.status} ${res.statusText}`))
  }

  return {
    getJson: <T>(path: string, signal?: AbortSignal) => reach<T>(path, { signal, cache: 'no-store' }),
    sendJson: <T>(method: string, path: string, body?: unknown) =>
      reach<T>(path, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    sendFile: <T>(method: string, path: string, file: Blob) =>
      reach<T>(path, {
        method,
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      }),
  }
}
