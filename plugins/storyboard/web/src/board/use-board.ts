import { listSeparator } from '@dfs/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchState, postOps, postRefresh } from '@/lib/api'
import { subscribeEvents } from '@/lib/events'
import { errorFailure, UNREACHABLE } from '@/lib/failure'
import { onHostShown } from '@/lib/host'
import type { StoryboardState, WriteResponse } from '../../../shared/api'
import { useBoardCopy } from '../copy/board/use-board'
import { useCopy } from '../lib/language'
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
}

export type BoardWrite = (
  ops: readonly BoardOp[],
  label: string,
  options?: WriteOptions,
) => Promise<WriteResponse | null>

function versionOf(state: StoryboardState, op: BoardOp) {
  if (op.op === 'update_board') return state.version
  const id = String(op.id ?? '')
  for (const panel of state.panels) {
    if (panel.id === id) return panel.version
    const shot = panel.shots.find((candidate) => candidate.id === id)
    if (shot) return shot.version
  }
  return null
}

function targetOf(op: BoardOp) {
  return op.op === 'update_board' ? 'board' : String(op.id ?? '')
}

export function useBoard() {
  const copy = useCopy(useBoardCopy)

  const [state, setState] = useState<StoryboardState | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [notice, setNotice] = useState<WriteNotice | null>(null)
  const loading = useRef<Promise<void> | null>(null)
  const again = useRef(false)
  const chain = useRef(new VersionChain())
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const refresh = useCallback(() => {
    if (loading.current) {
      again.current = true
      return loading.current
    }
    const run = fetchState()
      .then((next) => {
        setState((current) => (current && current.revision > next.revision ? current : next))
        setLoadError(null)
      })
      .catch((error: Error) => setLoadError(error.message))
      .finally(() => {
        loading.current = null
        if (again.current) {
          again.current = false
          void refresh()
        }
      })
    loading.current = run
    return run
  }, [])

  useEffect(() => {
    void refresh()
    return subscribeEvents(() => void refresh())
  }, [refresh])

  useEffect(() => {
    const ask = () => {
      if (document.visibilityState === 'visible') void postRefresh().catch(() => {})
    }
    const timer = setInterval(ask, REFRESH_MS)
    const back = () => {
      ask()
      void refresh()
    }
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    const stop = onHostShown(back)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', back)
      document.removeEventListener('visibilitychange', back)
      stop()
    }
  }, [refresh])

  useEffect(() => {
    if (!notice || notice.sticky) return
    const timer = setTimeout(() => setNotice(null), ERROR_NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])

  const run = useCallback(
    async (action: () => Promise<WriteResponse>, options: WriteOptions = {}) => {
      const turn = queue.current.then(action)
      queue.current = turn.catch(() => {})
      try {
        const response = await turn
        setState(response.state)
        if (!response.ok && !(response.conflict && options.quietConflict))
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

  const write = useCallback<BoardWrite>(
    (ops, label, options) =>
      run(async () => {
        const sent = ops.map((op) =>
          op.version === undefined ? op : { ...op, version: chain.current.latest(targetOf(op), op.version) },
        )
        const response = await postOps(sent, label)
        if (response.ok)
          for (const op of sent) {
            const now = op.version === undefined ? null : versionOf(response.state, op)
            if (op.version !== undefined && now !== null) chain.current.advance(targetOf(op), op.version, now)
          }
        return response
      }, options),
    [run],
  )

  return { state, loadError, notice, setNotice, run, write, refresh }
}
