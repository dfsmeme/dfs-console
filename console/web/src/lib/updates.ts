import { copyOf } from '@dfs/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { UpdateState, UpdatesResponse } from '../../../shared/api'
import { updatesCopy } from '../copy/lib/updates'
import { api } from './api'

export const BUSY_POLL_MS = 1500
export const IDLE_POLL_MS = 30_000

export function updateBusy(state: UpdateState | null) {
  return state?.status === 'checking' || state?.status === 'downloading'
}

export function updatePercent(state: UpdateState) {
  const progress = state.progress
  if (!progress?.total) return 0
  return Math.min(100, Math.floor((progress.received / progress.total) * 100))
}

export function updateHeadline(state: UpdateState) {
  const version = state.release ? `v${state.release.version}` : ''
  if (state.status === 'checking') return copyOf(updatesCopy).checking
  if (state.status === 'downloading') return copyOf(updatesCopy).downloading(version, updatePercent(state))
  if (state.status === 'ready') return copyOf(updatesCopy).ready(version)
  if (state.status === 'available') return copyOf(updatesCopy).available(version)
  if (state.status === 'none') return copyOf(updatesCopy).upToDate
  if (state.status === 'error')
    return state.release ? copyOf(updatesCopy).downloadFailed(version) : copyOf(updatesCopy).checkFailed
  return copyOf(updatesCopy).notChecked
}

export interface UpdatesView {
  state: UpdateState | null
  loaded: boolean
  error: string | null
  acting: boolean
  check: () => void
  install: () => void
}

export function useUpdates(): UpdatesView {
  const [state, setState] = useState<UpdateState | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [acting, setActing] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const load = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    api<UpdatesResponse>('/api/updates')
      .then((next) => {
        setState(next.state)
        setError(null)
        if (next.state) timer.current = setTimeout(load, updateBusy(next.state) ? BUSY_POLL_MS : IDLE_POLL_MS)
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoaded(true))
  }, [])
  useEffect(() => {
    load()
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [load])
  const act = useCallback(
    (path: string) => {
      setActing(true)
      api(path, { method: 'POST' })
        .then(() => setError(null))
        .catch((e: Error) => setError(e.message))
        .finally(() => {
          setActing(false)
          setTimeout(load, 300)
        })
    },
    [load],
  )
  return {
    state,
    loaded,
    error,
    acting,
    check: useCallback(() => act('/api/updates/check'), [act]),
    install: useCallback(() => act('/api/updates/install'), [act]),
  }
}
