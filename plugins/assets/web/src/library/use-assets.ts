import { eventsLost } from '@dfs/ui/lib/event-socket'
import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchAssetDetail, fetchAssets, fetchUnusedCount, libraryFeed, useServerEvent } from '@/lib/api'
import { useHostVisible } from '@/lib/host'
import { LibraryFollower, withDerived, withProbe } from '@/lib/library-feed'
import { listQuery, type ViewState } from '@/lib/view-state'
import type { AssetDetail, AssetItem, AssetList, AssetProbe, UnusedCount } from '../../../shared/api'
import type { AssetOrder } from '../../../shared/asset-sort'

const LIST_REFRESH_MS = 250
const UNUSED_REFRESH_MS = 1000
const RETRY_MS = [1000, 3000, 10_000, 30_000]

export function useLibraryFollower(
  delay: number,
  onProbe: (probe: AssetProbe) => boolean,
  retries: readonly number[] = RETRY_MS,
) {
  const [revision, setRevision] = useState(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const cancelReload = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
  }, [])
  const reload = useCallback(
    (failures = 0) => {
      cancelReload()
      const wait = failures ? retries[failures - 1] : delay
      if (wait === undefined) return
      timer.current = setTimeout(() => {
        if (!failures || !eventsLost()) setRevision((value) => value + 1)
      }, wait)
    },
    [cancelReload, delay, retries],
  )
  useEffect(() => cancelReload, [cancelReload])
  const [follower] = useState(() => new LibraryFollower(libraryFeed, reload, cancelReload))
  useServerEvent('library', (event) => {
    const probe = follower.receive(event)
    if (probe && !onProbe(probe)) reload()
  })
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  return { follower, revision, refresh, reload }
}

const NO_RETRIES: readonly number[] = []

export function useAssetList(state: ViewState, order: AssetOrder) {
  const query = listQuery(state, order)
  const [list, setList] = useState<AssetList | null>(null)
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const visible = useHostVisible()
  const shown = useRef(list)
  shown.current = list
  const { follower, revision, refresh } = useLibraryFollower(LIST_REFRESH_MS, (probe) => {
    if (!shown.current || !withProbe(shown.current, probe, state)) return false
    setList((current) => current && (withProbe(current, probe, state) ?? current))
    return true
  })
  useEffect(() => {
    void revision
    if (!visible) return
    const controller = new AbortController()
    const request = follower.begin()
    fetchAssets(query, controller.signal)
      .then((next) => {
        setList(withDerived(next, libraryFeed.derivedAfter(next.version)))
        setLoadedQuery(query)
        setError(null)
        request.loaded(next.unanswered.length ? undefined : next.version)
      })
      .catch((caught: Error) => {
        if (controller.signal.aborted) return
        setError(caught.message)
        request.failed()
      })
    return () => {
      controller.abort()
      request.cancel()
    }
  }, [follower, query, revision, visible])
  useServerEvent('derived', (event) => {
    setList((current) => current && withDerived(current, new Map([[event.id, event.derived]])))
  })
  const patch = useCallback((items: readonly AssetItem[]) => {
    const changed = new Map(items.map((item) => [item.id, item]))
    setList((current) =>
      current
        ? {
            ...current,
            assets: current.assets.map((item) => {
              const next = changed.get(item.id)
              return next ? { ...item, ...next } : item
            }),
          }
        : current,
    )
  }, [])
  return { list, fresh: loadedQuery === query, error, refresh, patch }
}

export function useUnusedCount(state: ViewState) {
  const query = listQuery({ ...state, show: null, collection: null })
  const [found, setFound] = useState<{ query: string; count: UnusedCount } | null>(null)
  const visible = useHostVisible()
  const { follower, revision, refresh } = useLibraryFollower(
    UNUSED_REFRESH_MS,
    ({ kind, previousKind }) => kind === previousKind,
  )
  useEffect(() => {
    void revision
    if (!visible) return
    const controller = new AbortController()
    const request = follower.begin()
    fetchUnusedCount(query, controller.signal)
      .then((count) => {
        setFound({ query, count })
        request.loaded(count.unanswered.length ? undefined : count.version)
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setFound(null)
        request.failed()
      })
    return () => {
      controller.abort()
      request.cancel()
    }
  }, [follower, query, revision, visible])
  return { unused: found?.query === query ? found.count : null, refreshUnused: refresh }
}

export function useAssetDetail(id: string | null) {
  const [detail, setDetail] = useState<AssetDetail | null>(null)
  const [missing, setMissing] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const visible = useHostVisible()
  const { follower, revision, refresh } = useLibraryFollower(0, (probe) => probe.id !== id, NO_RETRIES)
  useEffect(() => {
    void revision
    if (!id) {
      setDetail(null)
      return
    }
    if (!visible) return
    const controller = new AbortController()
    const request = follower.begin()
    setMissing(false)
    setFailure(null)
    fetchAssetDetail(id, controller.signal)
      .then(({ asset, version }) => {
        const derived = libraryFeed.derivedAfter(version).get(id)
        setDetail(asset && derived ? { ...asset, derived } : asset)
        setMissing(asset === null)
        request.loaded(version)
      })
      .catch((caught: Error) => {
        if (controller.signal.aborted) return
        setDetail(null)
        setFailure(caught.message)
        request.failed()
      })
    return () => {
      controller.abort()
      request.cancel()
    }
  }, [follower, id, revision, visible])
  useServerEvent('derived', (event) => {
    if (event.id === id) setDetail((current) => (current ? { ...current, derived: event.derived } : current))
  })
  return {
    detail: detail?.id === id ? detail : null,
    missing,
    failure,
    retry: refresh,
    setDetail,
  }
}
