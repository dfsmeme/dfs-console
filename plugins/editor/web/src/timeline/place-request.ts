import { copyOf } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useSyncExternalStore } from 'react'
import { observeViewParams } from '@/lib/host'
import { createValueStore } from '@/lib/value-store'
import { focusCopy } from '../copy/timeline/focus'
import { COMPOSITION_PARAM, PLACE_PARAMS, type Place, readPlace } from './place'
import { shotMissText } from './shot-jump'

export interface PlaceRequest {
  place: Place
  composition: string | null
}

const FILE_VIEW = 'file'

export function requestOf(params: Readonly<Record<string, string>>): PlaceRequest | null {
  if (params[FILE_VIEW]) return null
  const place = readPlace(params)
  return place ? { place, composition: params[COMPOSITION_PARAM] || null } : null
}

const requests = createValueStore<PlaceRequest | null>(
  requestOf(Object.fromEntries(new URLSearchParams(window.location.search))),
)

observeViewParams((params) => {
  const request = requestOf(params)
  if (request) requests.set(request)
})

export function usePlaceRequest() {
  return useSyncExternalStore(requests.subscribe, requests.get)
}

export function settlePlaceRequest() {
  requests.set(null)
  const url = new URL(window.location.href)
  if (!PLACE_PARAMS.some((key) => url.searchParams.has(key))) return
  for (const key of PLACE_PARAMS) url.searchParams.delete(key)
  history.replaceState(history.state, '', url)
}

export function missPlace(place?: Place) {
  settlePlaceRequest()
  const copy = copyOf(focusCopy)
  toastManager.add({
    type: 'warning',
    ...(place?.kind === 'shot' ? shotMissText(place.id) : { title: copy.notFound, description: copy.changed }),
  })
}
