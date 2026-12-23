import {
  EDIT_CROP_MIN,
  EDIT_SPEED_MAX,
  EDIT_SPEED_MIN,
  type EditCrop,
  type EditDoc,
  type EditLayer,
  type EditLayerInput,
  EditLayer as EditLayerSchema,
  freeLayerId,
  layerEnd,
} from '@dfs/contracts'

export type LaneKind = 'picture' | 'text' | 'motion' | 'audio'

export interface Lane {
  key: string
  kind: LaneKind
  layers: EditLayer[]
}

const SHORTEST = 0.1
const EDGE = 1e-3

const thousandth = (value: number) => Math.round(value * 1000) / 1000

export type Cut = 'left' | 'top' | 'right' | 'bottom'
export type Cuts = Record<Cut, number>

const share = (value: number) => Math.round(value * 1e5) / 1e5

export function cutsOf(crop: EditCrop | null): Cuts {
  const { x, y, width, height } = crop ?? { x: 0, y: 0, width: 1, height: 1 }
  const percent = (value: number) => Math.max(0, Math.round(value * 1e5) / 1e3)
  return { left: percent(x), top: percent(y), right: percent(1 - x - width), bottom: percent(1 - y - height) }
}

export function cropOf({ left, top, right, bottom }: Cuts): EditCrop | null {
  if (!(left || top || right || bottom)) return null
  const side = (start: number, end: number) => {
    const at = share(Math.min(Math.max(start, 0) / 100, 1 - EDIT_CROP_MIN))
    return { at, size: share(Math.max(EDIT_CROP_MIN, 1 - at - Math.max(end, 0) / 100)) }
  }
  const across = side(left, right)
  const down = side(top, bottom)
  return { x: across.at, y: down.at, width: across.size, height: down.size }
}

export function laneKind(layer: EditLayer): LaneKind {
  return layer.kind === 'video' || layer.kind === 'image' ? 'picture' : layer.kind
}

export function overlaps(a: EditLayer, b: EditLayer) {
  return a.start < layerEnd(b) - EDGE && b.start < layerEnd(a) - EDGE
}

function pack(lanes: Lane[], layer: EditLayer, blocked: boolean) {
  const kind = laneKind(layer)
  let found: Lane | null = null
  for (const lane of [...lanes].reverse()) {
    if (lane.layers.some((other) => overlaps(other, layer))) {
      if (blocked) break
      continue
    }
    if (lane.kind === kind) {
      found = lane
      break
    }
  }
  if (found) found.layers.push(layer)
  else lanes.push({ key: `${kind}-${layer.id}`, kind, layers: [layer] })
}

export function laneRows({ layers }: Pick<EditDoc, 'layers'>): Lane[] {
  const seen: Lane[] = []
  const heard: Lane[] = []
  for (const layer of layers) {
    if (layer.kind === 'audio') pack(heard, layer, false)
    else pack(seen, layer, true)
  }
  return [...seen.reverse(), ...heard]
}

export function replaced(doc: EditDoc, layer: EditLayer): EditDoc {
  return { ...doc, layers: doc.layers.map((old) => (old.id === layer.id ? layer : old)) }
}

export function movedTo(layer: EditLayer, start: number): EditLayer {
  return { ...layer, start: thousandth(Math.max(0, start)) }
}

export function trimStart(layer: EditLayer, to: number): EditLayer {
  const end = layerEnd(layer)
  const played = 'from' in layer ? layer : null
  const earliest = played ? Math.max(0, layer.start - played.from / played.speed) : 0
  const start = thousandth(Math.min(Math.max(to, earliest), end - SHORTEST))
  return {
    ...layer,
    start,
    duration: thousandth(end - start),
    ...(played ? { from: thousandth(Math.max(0, played.from + (start - layer.start) * played.speed)) } : {}),
  } as EditLayer
}

export function longestOf(layer: EditLayer, length: number | null) {
  if (length === null || !('from' in layer)) return Number.POSITIVE_INFINITY
  return Math.max(SHORTEST, (length - layer.from) / layer.speed)
}

export function trimEnd(layer: EditLayer, to: number, length: number | null): EditLayer {
  const duration = Math.min(Math.max(to - layer.start, SHORTEST), longestOf(layer, length))
  return { ...layer, duration: thousandth(duration) }
}

export function withSpeed(layer: EditLayer, speed: number): EditLayer {
  if (!('speed' in layer)) return layer
  const next = Math.min(EDIT_SPEED_MAX, Math.max(EDIT_SPEED_MIN, speed))
  return { ...layer, speed: next, duration: Math.max(SHORTEST, thousandth((layer.duration * layer.speed) / next)) }
}

export function snapPoints(doc: EditDoc, moving: string, extra: readonly number[]) {
  const points = new Set([0, ...extra])
  for (const layer of doc.layers) {
    if (layer.id === moving) continue
    points.add(layer.start)
    points.add(layerEnd(layer))
  }
  return [...points]
}

export function snapped(values: readonly number[], points: readonly number[], within: number) {
  let best: { by: number; at: number } | null = null
  for (const value of values)
    for (const point of points) {
      const by = point - value
      if (Math.abs(by) <= within && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, at: point }
    }
  return best
}

export function restacked(doc: EditDoc, id: string, direction: 1 | -1): EditDoc | null {
  const at = doc.layers.findIndex((layer) => layer.id === id)
  const layer = doc.layers[at]
  if (!layer || layer.kind === 'audio') return null
  for (let next = at + direction; next >= 0 && next < doc.layers.length; next += direction) {
    const other = doc.layers[next] as EditLayer
    if (other.kind === 'audio' || !overlaps(other, layer)) continue
    const rest = doc.layers.filter((entry) => entry !== layer)
    const place = rest.indexOf(other) + (direction === 1 ? 1 : 0)
    return { ...doc, layers: [...rest.slice(0, place), layer, ...rest.slice(place)] }
  }
  return null
}

export function added(doc: EditDoc, input: Omit<EditLayerInput, 'id'>, above: string | null = null) {
  const id = freeLayerId(doc.layers.map((layer) => layer.id))
  const layer = EditLayerSchema.parse({ ...input, id })
  const at = above === null ? -1 : doc.layers.findIndex((other) => other.id === above)
  const place = at < 0 ? doc.layers.length : at + 1
  return { id, doc: { ...doc, layers: [...doc.layers.slice(0, place), layer, ...doc.layers.slice(place)] } as EditDoc }
}

export function duplicated(doc: EditDoc, layer: EditLayer) {
  const { id: _, ...rest } = layer
  return added(doc, { ...rest, start: layerEnd(layer) } as Omit<EditLayerInput, 'id'>, layer.id)
}

export function without(doc: EditDoc, id: string): EditDoc {
  return { ...doc, layers: doc.layers.filter((layer) => layer.id !== id) }
}
