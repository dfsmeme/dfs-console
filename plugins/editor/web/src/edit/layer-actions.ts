import { copyOf, type EditLayer, type EditLayerInput, freeLayerId, splitLayer } from '@dfs/contracts'
import { mediaKindOfPath } from '../../../shared/media-files'
import { layersCopy } from '../copy/edit/layers'
import { fetchMediaInfo } from '../lib/api'
import { added, duplicated, restacked, without } from './layers'
import type { Edit } from './use-edit'

const STILL_SECONDS = 3

export function removeLayer({ store, select }: Edit, layer: EditLayer) {
  if (store.change(without(store.get().doc, layer.id))) select(null)
}

export function duplicateLayer({ store, select }: Edit, layer: EditLayer) {
  const { id, doc } = duplicated(store.get().doc, layer)
  if (store.change(doc)) select(id)
}

export function restackLayer({ store }: Edit, layer: EditLayer, direction: 1 | -1) {
  const doc = restacked(store.get().doc, layer.id, direction)
  if (doc) store.change(doc)
}

export function splitSelected({ store, select, selected }: Edit, seconds: number) {
  const { doc } = store.get()
  const targets = selected
    ? [selected]
    : doc.layers.filter(({ start, duration }) => seconds > start && seconds < start + duration)
  let layers = doc.layers
  let last: string | null = null
  for (const layer of targets) {
    const id = freeLayerId(layers.map((other) => other.id))
    const parts = splitLayer(layer, seconds, id)
    if (!parts) continue
    layers = layers.flatMap((other) => (other.id === layer.id ? parts : [other]))
    last = id
  }
  if (last && store.change({ ...doc, layers })) select(targets.length === 1 ? last : null)
}

function addLayer({ store, select }: Edit, input: Omit<EditLayerInput, 'id'>) {
  const { id, doc } = added(store.get().doc, input)
  if (store.change(doc)) select(id)
}

export function addText(edit: Edit, seconds: number) {
  addLayer(edit, {
    kind: 'text',
    start: seconds,
    duration: STILL_SECONDS,
    text: copyOf(layersCopy).newText,
    outline: '#000000',
  } as Omit<EditLayerInput, 'id'>)
}

export async function addMedia(edit: Edit, src: string, seconds: number) {
  const kind = mediaKindOfPath(src)
  if (!kind) return
  const name = src.split('/').at(-1) ?? src
  const info = kind === 'image' ? null : await fetchMediaInfo(src)
  addLayer(edit, {
    kind,
    name,
    src,
    start: seconds,
    duration: info?.duration ?? STILL_SECONDS,
  } as Omit<EditLayerInput, 'id'>)
}
