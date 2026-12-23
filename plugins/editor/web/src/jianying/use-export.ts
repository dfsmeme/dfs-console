import { useCallback, useEffect, useRef, useState } from 'react'
import { cancelJianying, fetchJianying, startJianying } from '@/lib/api'
import type { JianyingRequest, JianyingResult, JianyingState } from '../../../shared/jianying'

const POLL_MS = 1000

export function useJianying(enabled: boolean, onFinish: (result: JianyingResult) => void) {
  const [state, setState] = useState<JianyingState | null>(null)
  const watching = useRef<string | null>(null)
  const finish = useRef(onFinish)
  finish.current = onFinish
  const take = useCallback((next: JianyingState) => {
    if (next.active) watching.current = next.active.id
    else if (next.last && next.last.id === watching.current) {
      watching.current = null
      finish.current(next.last)
    }
    setState(next)
  }, [])
  const running = Boolean(state?.active)
  const refresh = useCallback(() => fetchJianying().then(take, () => {}), [take])
  useEffect(() => {
    if (!enabled) return
    void refresh()
    if (!running) return
    const timer = setInterval(() => void refresh(), POLL_MS)
    return () => clearInterval(timer)
  }, [enabled, running, refresh])
  const start = async (request: JianyingRequest) => {
    const reply = await startJianying(request)
    if (!reply.ok) throw new Error(reply.error)
    take(reply.state)
  }
  const cancel = async () => take(await cancelJianying())
  return { state, start, cancel, refresh }
}
