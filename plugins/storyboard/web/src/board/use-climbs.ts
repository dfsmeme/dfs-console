import { embedded, onHostShown } from '@dfs/ui/lib/host'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchClimbs } from '@/lib/api'
import { subscribeEvents } from '@/lib/events'
import type { ClimbBrief } from '../../../shared/climb'

export const CLIMB_POLL_MS = 10_000

export function useClimbs() {
  const [climbs, setClimbs] = useState<readonly ClimbBrief[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const loading = useRef(false)

  const reload = useCallback(async () => {
    if (!embedded || loading.current) return
    loading.current = true
    try {
      const response = await fetchClimbs()
      setClimbs(response.climbs)
      setProblem(response.problem)
    } catch (error) {
      setProblem((error as Error).message)
    } finally {
      loading.current = false
    }
  }, [])

  useEffect(() => {
    void reload()
    const back = () => {
      if (document.visibilityState === 'visible') void reload()
    }
    document.addEventListener('visibilitychange', back)
    const stopShown = onHostShown(back)
    const stopEvents = subscribeEvents(() => void reload())
    return () => {
      document.removeEventListener('visibilitychange', back)
      stopShown()
      stopEvents()
    }
  }, [reload])

  const running = climbs.some((climb) => climb.status === 'running')
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void reload()
    }, CLIMB_POLL_MS)
    return () => clearInterval(timer)
  }, [running, reload])

  const pending = climbs.reduce((sum, climb) => sum + climb.pending, 0)
  return { climbs, problem, pending, reload }
}
