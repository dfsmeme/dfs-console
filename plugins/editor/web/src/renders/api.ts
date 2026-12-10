import { copyOf } from '@dfs/contracts'
import { useEffect, useState } from 'react'
import { useRendersEvent } from '@/lib/api'
import { appUrl } from '@/lib/app-url'
import { composeInHost } from '@/lib/host'
import type {
  RenderActionResponse,
  RenderCompositionsResponse,
  RenderRecord,
  RendersState,
  RenderTarget,
  StartRenderRequest,
  StartRenderResponse,
} from '../../../shared/renders'
import { rendersApiCopy } from '../copy/renders/api'
import { handoffOf } from './renders'

async function postJson<T>(path: string, body: unknown = {}): Promise<T> {
  const res = await fetch(appUrl(path), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return res.json() as Promise<T>
}

export async function fetchRenders(): Promise<RendersState> {
  const res = await fetch(appUrl('api/renders'), { cache: 'no-store' })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return res.json()
}

export function startRender(request: StartRenderRequest) {
  return postJson<StartRenderResponse>('api/renders', request)
}

export function cancelRender() {
  return postJson<RenderActionResponse>('api/renders/cancel')
}

export function storeRenderAgain(id: string) {
  return postJson<RenderActionResponse>(`api/renders/${encodeURIComponent(id)}/store`)
}

export function renderLogUrl(id: string) {
  return appUrl(`api/renders/${encodeURIComponent(id)}/log`)
}

export async function fetchRenderLog(id: string) {
  const res = await fetch(renderLogUrl(id), { cache: 'no-store' })
  if (res.status === 204 || !res.ok) return null
  return res.text()
}

export const HANDED_OFF = (): string => copyOf(rendersApiCopy).filled

export async function handOffFailure(record: RenderRecord) {
  const log = await fetchRenderLog(record.id).catch(() => null)
  const lines = log ? log.split(/\r\n|\r|\n/).filter((line) => line.trim()) : undefined
  await composeInHost(handoffOf(record, lines))
}

export async function fetchRenderCompositions(target: RenderTarget): Promise<RenderCompositionsResponse> {
  const query = new URLSearchParams({ engine: target.engine, dir: target.dir })
  const res = await fetch(appUrl(`api/renders/compositions?${query}`), { cache: 'no-store' })
  if (!res.ok) return { ok: false, error: `${res.status} ${res.statusText}`, compositions: [] }
  return res.json()
}

export function useRendersState() {
  const pushed = useRendersEvent()
  const [fetched, setFetched] = useState<RendersState | null>(null)
  useEffect(() => {
    let active = true
    fetchRenders()
      .then((state) => {
        if (active) setFetched(state)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])
  return pushed ?? fetched
}

export function useNow(active: boolean, ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(timer)
  }, [active, ms])
  return now
}
