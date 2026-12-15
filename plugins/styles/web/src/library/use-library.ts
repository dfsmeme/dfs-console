import { useCallback, useEffect, useState } from 'react'
import { fetchLibrary } from '@/lib/api'
import type { ItemMarks, LibraryResponse } from '../../../shared/api'
import type { ShelfItem } from './shelf'

export function useLibrary(revision: number) {
  const [library, setLibrary] = useState<LibraryResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    void revision
    void attempt
    const controller = new AbortController()
    fetchLibrary(controller.signal)
      .then((next) => {
        setLibrary(next)
        setError(null)
      })
      .catch((caught: Error) => {
        if (!controller.signal.aborted) setError(caught.message)
      })
    return () => controller.abort()
  }, [revision, attempt])
  const refresh = useCallback(() => setAttempt((count) => count + 1), [])
  const mark = useCallback((items: readonly ShelfItem[]) => {
    const marks = new Map(
      items.map(({ id, favorite, collections }): [string, ItemMarks] => [id, { favorite, collections }]),
    )
    setLibrary((current) =>
      current
        ? {
            ...current,
            styles: current.styles.map((style) => ({ ...style, ...marks.get(style.id) })),
            effects: current.effects.map((effect) => ({ ...effect, ...marks.get(effect.id) })),
          }
        : current,
    )
  }, [])
  return { library, error, refresh, mark }
}
