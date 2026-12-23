import { useCallback, useEffect, useState } from 'react'
import { subscribeServerEvents } from '@/lib/api'
import { appUrl } from '@/lib/app-url'
import type { CoverRatio, PublishingChange, PublishingResponse, PublishingView } from '../../../shared/publishing'

const base = (renderId: string) => `api/renders/${encodeURIComponent(renderId)}`

export function coverUrl(renderId: string, coverId: string) {
  return appUrl(`${base(renderId)}/covers/${encodeURIComponent(coverId)}`)
}

async function ask(path: string, init?: RequestInit): Promise<PublishingResponse> {
  try {
    const res = await fetch(appUrl(path), { cache: 'no-store', ...init })
    if (!res.ok) return { ok: false, error: `${res.status} ${res.statusText}` }
    return (await res.json()) as PublishingResponse
  } catch (error) {
    return { ok: false, error: (error as Error).message }
  }
}

export function usePublishing(renderId: string) {
  const [view, setView] = useState<PublishingView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const take = useCallback((answer: PublishingResponse) => {
    if (answer.ok) setView(answer.publishing)
    setError(answer.ok ? null : answer.error)
    return answer.ok
  }, [])
  const load = useCallback(() => ask(`${base(renderId)}/publishing`).then(take), [renderId, take])
  useEffect(() => {
    void load()
    return subscribeServerEvents((event) => {
      if (event.type === 'publishing' && event.renderId === renderId) void load()
    })
  }, [load, renderId])
  const change = useCallback(
    (body: PublishingChange) =>
      ask(`${base(renderId)}/publishing`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }).then(take),
    [renderId, take],
  )
  const upload = useCallback(
    (ratio: CoverRatio, file: File) =>
      ask(`${base(renderId)}/covers?ratio=${encodeURIComponent(ratio)}`, { method: 'POST', body: file }).then(take),
    [renderId, take],
  )
  return { view, error, load, change, upload }
}

export type PublishingApi = ReturnType<typeof usePublishing>
