import { useEffect, useState } from 'react'
import type { ThreadSummary } from '../../../shared/api'
import { nextGraceEnd } from '../../../shared/thread-attention'

const MINUTE = 60_000

export function useAttentionNow(threads: readonly ThreadSummary[] | null) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const current = Date.now()
    setNow(current)
    const graceEnd = threads ? nextGraceEnd(threads, current) : null
    const wait = graceEnd === null ? MINUTE : Math.min(MINUTE, graceEnd - current + 10)
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(wait, 10))
    return () => window.clearTimeout(timer)
  }, [threads])
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), MINUTE)
    return () => window.clearInterval(timer)
  }, [])
  return now
}
