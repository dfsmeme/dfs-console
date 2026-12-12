import { useEffect, useRef, useState } from 'react'
import type { ThreadSummary } from '../../../shared/api'

export const HOLD_ORDER_MS = 3000

function actedMap(threads: readonly ThreadSummary[] | null) {
  return new Map((threads ?? []).map((thread) => [thread.id, thread.actedAt] as const))
}

export function movedAhead(before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>) {
  for (const [id, at] of after) {
    const was = before.get(id)
    if (was !== undefined && was !== at) return true
  }
  return false
}

export function useHeldOrder(threads: readonly ThreadSummary[] | null, pointerInside: boolean) {
  const [held, setHeld] = useState<ReadonlyMap<string, number> | null>(null)
  const last = useRef(actedMap(threads))
  useEffect(() => {
    const next = actedMap(threads)
    if (pointerInside && held === null && movedAhead(last.current, next)) setHeld(last.current)
    last.current = next
  }, [threads, pointerInside, held])
  useEffect(() => {
    if (!held) return
    if (!pointerInside) {
      setHeld(null)
      return
    }
    const timer = window.setTimeout(() => setHeld(null), HOLD_ORDER_MS)
    return () => window.clearTimeout(timer)
  }, [held, pointerInside])
  return held
}
