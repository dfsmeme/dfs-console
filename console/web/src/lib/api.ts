import { copyOf, withDetail } from '@dfs/contracts'
import { fetchThroughEvents } from '@dfs/ui/lib/event-requests'
import { apiCopy } from '../copy/lib/api'

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const UNREACHABLE = (): string => copyOf(apiCopy).unreachable
export const BAD_RESPONSE = (): string => copyOf(apiCopy).badResponse

export async function api<T>(
  path: string,
  init: { method?: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  let res: Response
  try {
    res = await fetchThroughEvents(path, {
      signal: init.signal,
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      headers: init.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
  } catch (error) {
    throw new ApiError(0, withDetail(UNREACHABLE(), (error as Error).message))
  }
  if (res.status === 401) {
    location.reload()
    throw new ApiError(401, copyOf(apiCopy).pairingRequired)
  }
  const body = (await res.json().catch(() => null)) as { error?: string } | null
  init.signal?.throwIfAborted()
  if (!res.ok)
    throw new ApiError(res.status, body?.error ?? withDetail(BAD_RESPONSE(), `HTTP ${res.status} ${res.statusText}`))
  return body as T
}
