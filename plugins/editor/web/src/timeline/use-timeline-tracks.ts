import { useCallback, useMemo, useState } from 'react'
import { readStored, storageKeys, writeStored } from '@/lib/storage'
import type { ObservedElement, Span } from './observed'
import { buildTracks, type MediaLength } from './tracks'

export function useShowAll() {
  const [showAll, setShowAllState] = useState(() => readStored(storageKeys.allTracks) === '1')
  const setShowAll = useCallback((next: boolean) => {
    writeStored(storageKeys.allTracks, next ? '1' : '0')
    setShowAllState(next)
  }, [])
  const expand = useCallback(() => {
    if (showAll) return false
    setShowAll(true)
    return true
  }, [showAll, setShowAll])
  return { showAll, setShowAll, expand }
}

export function useTimelineTracks(
  elements: readonly ObservedElement[],
  panels: readonly Span[],
  showAll: boolean,
  mediaLength: MediaLength,
) {
  return useMemo(() => buildTracks(elements, panels, showAll, mediaLength), [elements, panels, showAll, mediaLength])
}
