import { useCallback, useEffect, useState } from 'react'
import type { Reachability } from '../../../shared/api'
import { api } from './api'
import { useConsoleEvents } from './events'

export function useReachability() {
  const [found, setFound] = useState<Reachability | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(() => {
    api<Reachability>('/api/reachability')
      .then((next) => {
        setFound(next)
        setError(null)
      })
      .catch((e: Error) => setError(e.message))
  }, [])
  useEffect(reload, [reload])
  useConsoleEvents((event) => {
    if (event.type === 'reachability') {
      setFound(event.reachability)
      setError(null)
    }
  }, reload)
  return { found, error }
}
