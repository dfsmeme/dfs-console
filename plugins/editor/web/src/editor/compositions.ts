import { useCallback, useEffect, useRef, useState } from 'react'
import { readStored, storageKeys, writeStored } from '@/lib/storage'
import type { AnyComposition } from '@/remotion/internals'
import { clockSeconds } from './timecode'

export const DEFAULT_COMPOSITION = 'Main'

export type SelectionNotice = { kind: 'missing' | 'removed'; id: string; fallback: string }

export function pickComposition(
  list: AnyComposition[],
  preferred: { requested: string | null; remembered: string | null },
): AnyComposition | null {
  const byId = (id: string | null) => (id ? list.find((composition) => composition.id === id) : undefined)
  return byId(preferred.requested) ?? byId(preferred.remembered) ?? byId(DEFAULT_COMPOSITION) ?? list[0] ?? null
}

export function compositionMeta(composition: Pick<AnyComposition, 'width' | 'height' | 'fps' | 'durationInFrames'>): {
  size: string | null
  duration: string | null
} {
  const { width, height, fps, durationInFrames } = composition
  return {
    size: width && height ? `${width}×${height}` : null,
    duration: fps && durationInFrames ? clockSeconds(durationInFrames / fps) : null,
  }
}

export function selectionNotice(
  list: Pick<AnyComposition, 'id'>[],
  change: { previous: string | null; selected: string; requested: string | null },
): SelectionNotice | null {
  const { previous, selected, requested } = change
  if (previous === selected) return null
  if (previous === null) {
    return requested && requested !== selected ? { kind: 'missing', id: requested, fallback: selected } : null
  }
  return list.some((composition) => composition.id === previous)
    ? null
    : { kind: 'removed', id: previous, fallback: selected }
}

export const COMPOSITION_PARAM = 'c'

function requestedFromUrl() {
  return new URLSearchParams(window.location.search).get(COMPOSITION_PARAM)
}

function writeUrl(id: string) {
  const url = new URL(window.location.href)
  if (url.searchParams.get(COMPOSITION_PARAM) === id) return
  url.searchParams.set(COMPOSITION_PARAM, id)
  window.history.replaceState(window.history.state, '', url)
}

export function useCompositionSelection(projectId: string, list: AnyComposition[]) {
  const [requested, setRequested] = useState(requestedFromUrl)
  const [notice, setNotice] = useState<SelectionNotice | null>(null)
  const current = useRef<string | null>(null)
  const remembered = readStored(storageKeys.composition(projectId))
  const selected = pickComposition(list, { requested, remembered })

  useEffect(() => {
    if (!selected) return
    const next = selectionNotice(list, { previous: current.current, selected: selected.id, requested })
    current.current = selected.id
    writeStored(storageKeys.composition(projectId), selected.id)
    writeUrl(selected.id)
    if (!next) return
    setNotice(next)
    if (next.kind === 'removed') setRequested(selected.id)
  }, [selected, requested, projectId, list])

  const select = useCallback((id: string) => {
    setNotice(null)
    setRequested(id)
  }, [])

  return { selected, select, notice }
}
