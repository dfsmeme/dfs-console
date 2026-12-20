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

export async function sendFile<T>(method: string, path: string, file: Blob): Promise<T> {
  const res = await reach(path, {
    method,
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  })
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

export function uploadFile<T>(path: string, file: Blob, onProgress: (share: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', appUrl(path))
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream')
    xhr.responseType = 'json'
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total)
    }
    xhr.onload = () => {
      const body = xhr.response as (T & { error?: string }) | null
      if (xhr.status >= 200 && xhr.status < 300 && body) return resolve(body)
      reject(new Error(body?.error ?? withDetail(BAD_RESPONSE(), `HTTP ${xhr.status} ${xhr.statusText}`)))
    }
    xhr.onerror = () => reject(new Error(withDetail(UNREACHABLE(), copyOf(requestCopy).networkDown)))
    xhr.send(file)
  })
}
