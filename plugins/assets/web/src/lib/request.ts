import { copyOf, withDetail } from '@dfs/contracts'
import { appUrl } from '@dfs/ui/lib/app-url'
import { fetchThroughEvents } from '@dfs/ui/lib/event-requests'
import { requestCopy } from '../copy/lib/request'

export const UNREACHABLE = (): string => copyOf(requestCopy).unreachable
export const BAD_RESPONSE = (): string => copyOf(requestCopy).badResponse

async function errorOf(res: Response) {
  const body = (await res.json().catch(() => null)) as { error?: string } | null
  return new Error(body?.error ?? withDetail(BAD_RESPONSE(), `HTTP ${res.status} ${res.statusText}`))
}

async function reach(path: string, init: RequestInit) {
  try {
    return await fetchThroughEvents(appUrl(path), init)
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error
    throw new Error(withDetail(UNREACHABLE(), (error as Error).message))
  }
}

export async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await reach(path, { signal, cache: 'no-store' })
  if (!res.ok) throw await errorOf(res)
  return res.json() as Promise<T>
}

export async function sendJson<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await reach(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw await errorOf(res)
  return res.json() as Promise<T>
}
