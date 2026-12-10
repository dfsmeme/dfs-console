import { useEffect, useState } from 'react'
import { fetchStages } from '@/lib/api'
import type { StagesResponse } from '../../../shared/api'

export function useStages() {
  const [stages, setStages] = useState<StagesResponse | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    fetchStages(controller.signal)
      .then(setStages)
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') setStages({ stages: [], error: caught.message })
      })
    return () => controller.abort()
  }, [])
  return stages
}
