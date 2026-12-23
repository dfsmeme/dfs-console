import type { EditDoc, EditLayer } from '@dfs/contracts'
import { copyOf } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { fetchEdit, requestRoughCut, saveEdit } from '@/lib/api'
import { layersCopy } from '../copy/edit/layers'
import { EditStore } from './edit-store'
import { replaced } from './layers'

export function useEdit(slug: string, enabled: boolean, live: (doc: EditDoc) => void) {
  const liveRef = useRef(live)
  liveRef.current = live
  const store = useMemo(
    () =>
      new EditStore(
        {
          load: () => fetchEdit(slug),
          save: (request) => saveEdit(slug, request),
          rough: (captions) => requestRoughCut(slug, captions),
        },
        {
          live: (doc) => liveRef.current(doc),
          conflict: () => {
            const { conflict, conflictBody } = copyOf(layersCopy)
            toastManager.add({ title: conflict, description: conflictBody, type: 'warning' })
          },
        },
      ),
    [slug],
  )
  useEffect(() => {
    if (!enabled) return
    void store.refresh()
    const flush = () => void store.flush()
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [store, enabled])
  const state = useSyncExternalStore(store.subscribe, store.get)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = state.phase === 'ready' ? (state.doc.layers.find((layer) => layer.id === selectedId) ?? null) : null
  const update = useCallback(
    (layer: EditLayer, key: string | null = null) => store.change(replaced(store.get().doc, layer), key),
    [store],
  )
  return { enabled, store, state, selected, select: setSelectedId, update }
}

export type Edit = ReturnType<typeof useEdit>
