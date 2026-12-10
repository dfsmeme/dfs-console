import { bothOf } from '@dfs/contracts'
import { useEffect, useState } from 'react'
import type { ThreadExample } from '../../../shared/api'
import { threadExamplesCopy } from '../copy/lib/thread-examples'
import { api } from './api'

export const PROGRESS_EXAMPLE = {
  name: bothOf(threadExamplesCopy, 'progressName'),
  text: bothOf(threadExamplesCopy, 'progressText'),
}

const cache = new Map<string, ThreadExample[]>()

export function useThreadExamples(projectId: string) {
  const [examples, setExamples] = useState(() => cache.get(projectId) ?? null)
  useEffect(() => {
    const cached = cache.get(projectId)
    setExamples(cached ?? null)
    if (cached) return
    let current = true
    api<ThreadExample[]>(`/api/projects/${encodeURIComponent(projectId)}/examples`)
      .then((next) => {
        cache.set(projectId, next)
        if (current) setExamples(next)
      })
      .catch(() => {
        if (current) setExamples([])
      })
    return () => {
      current = false
    }
  }, [projectId])
  return examples
}
