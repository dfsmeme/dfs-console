import type { IdleReason } from '@dfs/contracts/desktop'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  LOCAL_SERVICE_PATH,
  type LocalServiceStopMode,
  type LocalServiceStopResponse,
  type LocalServiceView,
} from '../../../shared/api'
import { ApiError, api } from './api'

export const WAITING_POLL_MS = 2000
const VISIBLE_POLL_MS = 10_000

export interface LocalServiceStopped {
  interrupted: IdleReason[]
}

export interface LocalServiceState {
  view: LocalServiceView | null
  error: string | null
  acting: boolean
  stopped: LocalServiceStopped | null
  refresh: () => Promise<LocalServiceView | null>
  stop: (mode: LocalServiceStopMode) => Promise<LocalServiceStopResponse | null>
  cancel: () => void
  setAutostart: (enabled: boolean) => void
}

export function watchLocalService(refresh: () => Promise<unknown>, waiting: boolean) {
  return scheduleRefresh(refresh, waiting, waiting ? WAITING_POLL_MS : 0)
}

function scheduleRefresh(refresh: () => Promise<unknown>, waiting: boolean, firstDelay: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let current = 0
  const interval = waiting ? WAITING_POLL_MS : VISIBLE_POLL_MS
  const schedule = (delay: number) => {
    clearTimeout(timer)
    const request = ++current
    if (!waiting && document.visibilityState !== 'visible') return
    timer = setTimeout(async () => {
      await refresh()
      if (request === current) schedule(interval)
    }, delay)
  }
  const onVisible = () => schedule(0)
  schedule(firstDelay)
  if (!waiting) {
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
  }
  return () => {
    current++
    clearTimeout(timer)
    window.removeEventListener('focus', onVisible)
    document.removeEventListener('visibilitychange', onVisible)
  }
}

export function useLocalService(enabled: boolean, active: boolean): LocalServiceState {
  const [view, setView] = useState<LocalServiceView | null>(null)
  const [failure, setFailure] = useState<{ error: Error; action: boolean } | null>(null)
  const [acting, setActing] = useState(false)
  const [stopped, setStopped] = useState<LocalServiceStopped | null>(null)
  const live = useRef(false)
  const writing = useRef(false)
  const latest = useRef(0)
  const stopWaitingPoll = useRef<(() => void) | null>(null)
  const error = failure?.error
  const denied = error instanceof ApiError && (error.status === 403 || error.status === 404)
  const available = enabled && !stopped && !denied

  useLayoutEffect(() => {
    if (!enabled) {
      setView(null)
      setFailure(null)
      setActing(false)
    }
    live.current = available
    return () => {
      live.current = false
      writing.current = false
      latest.current++
    }
  }, [enabled, available])

  const read = useCallback(async (request: number) => {
    try {
      const next = await api<LocalServiceView>(LOCAL_SERVICE_PATH)
      if (request !== latest.current) return null
      setView(next)
      setFailure((previous) => (previous?.action ? previous : null))
      return next
    } catch (e) {
      if (request !== latest.current) return null
      setFailure({ error: e as Error, action: false })
      throw e
    }
  }, [])

  const refresh = useCallback(async () => {
    if (!live.current || writing.current) return null
    return read(++latest.current)
  }, [read])

  const waiting = Boolean(view?.waiting)
  const watching = available && (active || waiting)
  useEffect(() => {
    const endedWithStatus = stopWaitingPoll.current !== null && !waiting
    stopWaitingPoll.current = null
    if (!watching) return
    const poll = () =>
      refresh().catch((e) => {
        if (waiting && e instanceof ApiError && e.status === 0 && live.current) setStopped({ interrupted: [] })
      })
    const close = endedWithStatus ? scheduleRefresh(poll, false, VISIBLE_POLL_MS) : watchLocalService(poll, waiting)
    if (waiting) stopWaitingPoll.current = close
    return close
  }, [watching, waiting, refresh])

  const act = useCallback(async <T>(action: string, body: unknown, accept: (result: T, request: number) => unknown) => {
    if (!live.current || writing.current) return null
    const request = ++latest.current
    writing.current = true
    setActing(true)
    setFailure(null)
    try {
      const result = await api<T>(`${LOCAL_SERVICE_PATH}/${action}`, { method: 'POST', body })
      if (request === latest.current) await accept(result, request)
      return result
    } catch (e) {
      if (request === latest.current) setFailure({ error: e as Error, action: true })
      return null
    } finally {
      if (request === latest.current) {
        writing.current = false
        setActing(false)
      }
    }
  }, [])

  const stop = useCallback(
    (mode: LocalServiceStopMode) =>
      act<LocalServiceStopResponse>('stop', { mode }, (result, request) => {
        if (result.stopped) setStopped({ interrupted: mode === 'now' ? result.reasons : [] })
        else return read(request).catch(() => {})
      }),
    [act, read],
  )

  const cancel = useCallback(() => {
    void act<{ ok: boolean }>('cancel', {}, (result, request) => {
      if (result?.ok !== true) return read(request).catch(() => {})
      stopWaitingPoll.current?.()
      stopWaitingPoll.current = null
      setView((current) => current && { ...current, waiting: null })
    })
  }, [act, read])

  const setAutostart = useCallback(
    (enabled: boolean) => {
      void act<LocalServiceView>('autostart', { enabled }, (next) => setView(next))
    },
    [act],
  )

  return {
    view: denied ? null : view,
    error: error?.message ?? null,
    acting,
    stopped,
    refresh,
    stop,
    cancel,
    setAutostart,
  }
}
