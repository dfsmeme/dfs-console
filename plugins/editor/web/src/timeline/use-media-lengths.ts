import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchMediaInfo } from '@/lib/api'
import { createLimiter } from '@/lib/limit'
import { publicVersion, usePublicRevision } from '@/remotion/static-files'
import { decodePublicPath } from './media'
import { LENGTH_BATCH_MS, mediaPaths, mergeLengths } from './media-lengths'
import type { ObservedElement } from './observed'
import type { PathOf } from './references'
import type { MediaLength } from './tracks'

const lengthLimit = createLimiter(3)
const lengthCache = new Map<string, Promise<number | null>>()

function lengthOf(path: string, signal: AbortSignal) {
  const key = `${path}@${publicVersion(path) ?? ''}`
  const cached = lengthCache.get(key)
  if (cached) return cached
  const loading = lengthLimit(() => fetchMediaInfo(path), signal)
    .then((info) => {
      if (!info) lengthCache.delete(key)
      return info?.duration ?? null
    })
    .catch((error: Error) => {
      lengthCache.delete(key)
      if (error.name === 'AbortError') throw error
      return null
    })
  lengthCache.set(key, loading)
  return loading
}

export function lengthLookup(paths: readonly string[], lengths: ReadonlyMap<string, number | null>) {
  const known = new Set(paths)
  return (encoded: string): number | null | undefined => {
    const path = decodePublicPath(encoded)
    if (lengths.has(path)) return lengths.get(path) ?? null
    return known.has(path) ? undefined : null
  }
}

export function usePathLengthMap(paths: readonly string[]) {
  const joined = paths.join('\n')
  const revision = usePublicRevision()
  const request = useMemo(() => ({ paths: joined, revision }), [joined, revision])
  const [lengths, setLengths] = useState<ReadonlyMap<string, number | null>>(() => new Map())

  useEffect(() => {
    if (!request.paths) return
    const controller = new AbortController()
    const arrived = new Map<string, number | null>()
    let flush: ReturnType<typeof setTimeout> | undefined
    const commit = () => {
      flush = undefined
      const batch = new Map(arrived)
      arrived.clear()
      setLengths((current) => mergeLengths(current, batch))
    }
    for (const path of request.paths.split('\n')) {
      lengthOf(path, controller.signal)
        .then((seconds) => {
          if (controller.signal.aborted) return
          arrived.set(path, seconds)
          flush ??= setTimeout(commit, LENGTH_BATCH_MS)
        })
        .catch(() => {})
    }
    return () => {
      clearTimeout(flush)
      controller.abort()
    }
  }, [request])

  return lengths
}

export function usePathLengths(paths: readonly string[]) {
  const lengths = usePathLengthMap(paths)
  return useCallback((path: string | null) => (path ? (lengths.get(path) ?? null) : null), [lengths])
}

export function useMediaLengths(elements: readonly ObservedElement[], pathOf: PathOf) {
  const paths = useMemo(() => mediaPaths(elements, pathOf), [elements, pathOf])
  const lengths = usePathLengthMap(paths)
  const mediaLength = useCallback<MediaLength>(
    (src: string | null) => {
      const path = pathOf(src)
      return path ? (lengths.get(path) ?? null) : null
    },
    [lengths, pathOf],
  )
  const lookup = useMemo(() => lengthLookup(paths, lengths), [paths, lengths])
  return { mediaLength, lookup }
}
