import { copyOf } from '@dfs/contracts'
import {
  DESKTOP_BRIDGE,
  type UpdateConfirmReason,
  type UpdateFailure,
  type UpdateMode,
  type UpdateOutcome,
} from '@dfs/contracts/desktop'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SessionInfo, UpdateState, UpdatesResponse } from '../../../shared/api'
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
  if (state.failedBefore && (state.status === 'ready' || state.status === 'available'))
    return copyOf(updatesCopy).failedBefore(version)
  if (state.status === 'ready' && state.confirm) return copyOf(updatesCopy).readyConfirm(version)
  if (state.status === 'ready' && state.onQuit) return copyOf(updatesCopy).readyOnQuit(version)
  if (state.status === 'ready' && state.channel) return copyOf(updatesCopy).readyChannel(version)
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
  if (failure.kind === 'bad-signature') return copy.badSignature
  if (failure.kind === 'expired') return copy.expired
  if (failure.kind === 'rollback') return copy.rollback
  return copy.badContent(failure.reason)
}

export function confirmReasonLabel(reason: UpdateConfirmReason) {
  const copy = copyOf(updatesCopy)
  if (reason === 'irreversible') return copy.whyIrreversible
  if (reason === 'manual') return copy.whyManual
  if (reason === 'permission') return copy.whyPermission
  return copy.whyFolder
}

export function outcomeLabel(outcome: UpdateOutcome) {
  const copy = copyOf(updatesCopy)
  if (outcome.kind === 'installed') return copy.installed(outcome.from, outcome.to)
  if (outcome.kind === 'rolled-back') return copy.rolledBack(outcome.to, outcome.from, outcome.reason ?? '')
  if (outcome.kind === 'not-installed') return copy.notInstalled(outcome.to, outcome.reason ?? '')
  return copy.keptNew(outcome.to)
}

export function onHostWindow() {
  return Boolean((globalThis as Record<string, unknown>)[DESKTOP_BRIDGE])
}

export function useHostName() {
  const [name, setName] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    api<SessionInfo>('/api/session')
      .then((info) => {
        if (live) setName(info.host.name)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  return name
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
  problem: string | null
  onHost: boolean
  setMode: (mode: UpdateMode) => void
  setMaintenance: (patch: { enabled?: boolean; startHour?: number }) => void
}

export function useUpdates(): UpdatesView {
  const [state, setState] = useState<UpdateState | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [onHost, setOnHost] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [acting, setActing] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const load = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    api<UpdatesResponse>('/api/updates')
      .then((next) => {
        setState(next.state)
        setProblem(next.problem ?? null)
        setOnHost(next.onHost === true)
        setError(null)
        if (next.state) timer.current = setTimeout(load, updateBusy(next.state) ? BUSY_POLL_MS : IDLE_POLL_MS)
      })
      .catch((e: Error) => {
        setError(e.message)
        timer.current = setTimeout(load, BUSY_POLL_MS)
      })
      .finally(() => setLoaded(true))
  }, [])
  useEffect(() => {
    load()
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [load])
  const act = useCallback(
    (path: string, body?: unknown) => {
      setActing(true)
      api(path, { method: 'POST', ...(body === undefined ? {} : { body }) })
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
    problem,
    onHost,
    loaded,
    error,
    acting,
    check: useCallback(() => act('/api/updates/check'), [act]),
    install: useCallback(() => act('/api/updates/install'), [act]),
    setMode: useCallback((mode: UpdateMode) => act('/api/updates/mode', { mode }), [act]),
    setMaintenance: useCallback(
      (patch: { enabled?: boolean; startHour?: number }) => act('/api/updates/maintenance', patch),
      [act],
    ),
  }
}
