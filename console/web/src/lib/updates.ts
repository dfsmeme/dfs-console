import { copyOf } from '@dfs/contracts'
import type { UpdateFailure } from '@dfs/contracts/desktop'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { UpdateState, UpdatesResponse } from '../../../shared/api'
import { updatesCopy } from '../copy/lib/updates'
import { api } from './api'
import { formatUpcoming } from './format'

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
  if (state.status === 'error' && state.release) return copyOf(updatesCopy).downloadFailed(version)
  if (state.check.failure || state.status === 'error') return copyOf(updatesCopy).checkFailed
  if (state.status === 'none') return copyOf(updatesCopy).upToDate
  return copyOf(updatesCopy).notChecked
}

export function failureLabel(failure: UpdateFailure) {
  const copy = copyOf(updatesCopy)
  if (failure.kind === 'denied') return copy.denied(failure.status)
  if (failure.kind === 'rate-limited') return copy.rateLimited(failure.status)
  if (failure.kind === 'not-found') return copy.notFound
  if (failure.kind === 'unreachable') return copy.unreachable(failure.host, failure.reason)
  if (failure.kind === 'bad-status') return copy.badStatus(failure.host, failure.status)
  return copy.badContent(failure.reason)
}

export function nextCheckOf(state: UpdateState, now = Date.now()) {
  const { blockedUntil, nextCheckAt } = state.check
  if (blockedUntil && blockedUntil > now) return { blocked: true, at: blockedUntil }
  if (nextCheckAt && state.status !== 'ready') return { blocked: false, at: nextCheckAt }
  return null
}

export function nextCheckText(next: { blocked: boolean; at: number }, now = Date.now()) {
  const when = formatUpcoming(next.at, now)
  return next.blocked ? copyOf(updatesCopy).blockedUntil(when) : when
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
