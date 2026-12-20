import { listSeparator } from '@dfs/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useBoardCopy } from '../copy/lib/use-board'
import { returnGate, stampGate } from './board-gates'
import { eventsLost } from './event-socket'
import { errorFailure, type Failure, UNREACHABLE } from './failure'
import { onHostHidden, onHostShown } from './host'
import { useCopy } from './language'
import { VersionChain } from './versions'

export const ERROR_NOTICE_MS = 6000
export const REFRESH_MS = 30_000

export interface WriteNotice {
  tone: 'error' | 'warning' | 'success'
  text: string
  detail: string | null
  sticky: boolean
}

export interface BoardOp {
  op: string
  id?: string
  version?: number
  [field: string]: unknown
}

export interface WriteOptions {
  quietConflict?: boolean
  onFailure?: (failure: Failure) => void
}

export type BoardResponse<S> =
  | { ok: true; state: S; removed: string[] }
  | { ok: false; conflict: boolean; error: string; target: string | null; state: S }

export type BoardWrite<S> = (
  ops: readonly BoardOp[],
  label: string,
  options?: WriteOptions,
) => Promise<BoardResponse<S> | null>

export interface BoardSource<S> {
  fetchState: () => Promise<S>
  postOps: (ops: unknown[], label: string) => Promise<BoardResponse<S>>
  postRefresh: () => Promise<unknown>
  subscribe: (listener: (stamp?: number) => void) => () => void
  stampOf?: (state: S) => number
  versionOf: (state: S, op: BoardOp) => number | null
  targetOf: (op: BoardOp) => string
}

export function useBoard<S extends { revision: number }>(source: BoardSource<S>) {
  const sourceRef = useRef(source)
  sourceRef.current = source
  const copy = useCopy(useBoardCopy)

  const [state, setState] = useState<S | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [notice, setNotice] = useState<WriteNotice | null>(null)
  const loading = useRef<Promise<void> | null>(null)
  const again = useRef<'any' | 'stamp' | null>(null)
  const stamps = useRef(stampGate())
  const chain = useRef(new VersionChain())
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const refresh = useCallback((reason?: unknown): Promise<void> => {
    const why = reason === 'stamp' ? 'stamp' : 'any'
    if (loading.current) {
      again.current = again.current === 'any' || why === 'any' ? 'any' : 'stamp'
      return loading.current
    }
    const run = sourceRef.current
      .fetchState()
      .then((next) => {
        const stamp = sourceRef.current.stampOf?.(next)
        if (stamp !== undefined) stamps.current.loaded(stamp)
        setState((current) => (current && current.revision > next.revision ? current : next))
        setLoadError(null)
      })
      .catch((error: Error) => setLoadError(error.message))
      .finally(() => {
        loading.current = null
        const was = again.current
        again.current = null
        if (was === 'any' || (was === 'stamp' && stamps.current.stillWanted())) void refresh(was)
      })
    loading.current = run
    return run
  }, [])

  useEffect(() => {
    void refresh()
    return sourceRef.current.subscribe((stamp) => {
      if (stamp === undefined) void refresh()
      else if (stamps.current.wants(stamp)) void refresh('stamp')
    })
  }, [refresh])

  useEffect(() => {
    const ask = () => {
      if (document.visibilityState === 'visible' && !eventsLost()) void sourceRef.current.postRefresh().catch(() => {})
    }
    const timer = setInterval(ask, REFRESH_MS)
    const back = () => {
      ask()
      void refresh()
    }
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    const gate = returnGate()
    const stopHidden = onHostHidden(gate.left)
    const stopShown = onHostShown(() => {
      if (gate.back()) back()
    })
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', back)
      document.removeEventListener('visibilitychange', back)
      stopHidden()
      stopShown()
    }
  }, [refresh])

  useEffect(() => {
    if (!notice || notice.sticky) return
    const timer = setTimeout(() => setNotice(null), ERROR_NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])

  const run = useCallback(
    async (action: () => Promise<BoardResponse<S>>, options: WriteOptions = {}) => {
      const turn = queue.current.then(action)
      queue.current = turn.catch(() => {})
      try {
        const response = await turn
        const stamp = sourceRef.current.stampOf?.(response.state)
        if (stamp !== undefined) stamps.current.loaded(stamp)
        setState((current) => (current && current.revision > response.state.revision ? current : response.state))
        if (!response.ok && options.onFailure) options.onFailure({ reason: response.error, detail: null })
        else if (!response.ok && !(response.conflict && options.quietConflict))
          setNotice({
            tone: response.conflict ? 'warning' : 'error',
            text: response.conflict ? copy.updated(response.error) : response.error,
            detail: null,
            sticky: response.conflict,
          })
        if (response.ok && response.removed.length)
          setNotice({
            tone: 'warning',
            text: copy.removedFromFrame(response.removed.join(listSeparator())),
            detail: null,
            sticky: false,
          })
        return response
      } catch (error) {
        const failure = errorFailure(error, UNREACHABLE())
        if (options.onFailure) options.onFailure({ ...failure, reason: copy.writeFailed(failure.reason) })
        else
          setNotice({
            tone: 'error',
            text: copy.writeFailed(failure.reason),
            detail: failure.detail,
            sticky: failure.detail !== null,
          })
        return null
      }
    },
    [copy.writeFailed, copy.updated, copy.removedFromFrame],
  )

  const write = useCallback<BoardWrite<S>>(
    (ops, label, options) =>
      run(async () => {
        const sent = ops.map((op) =>
          op.version === undefined
            ? op
            : { ...op, version: chain.current.latest(sourceRef.current.targetOf(op), op.version) },
        )
        const response = await sourceRef.current.postOps(sent, label)
        if (response.ok)
          for (const op of sent) {
            const now = op.version === undefined ? null : sourceRef.current.versionOf(response.state, op)
            if (op.version !== undefined && now !== null)
              chain.current.advance(sourceRef.current.targetOf(op), op.version, now)
          }
        return response
      }, options),
    [run],
  )

  return { state, loadError, notice, setNotice, run, write, refresh }
}
