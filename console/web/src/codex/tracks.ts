import type { EditLayer } from '@dfs/contracts'

export const thousandth = (value: number) => Math.round(value * 1000) / 1000
export const endOf = (layer: Pick<EditLayer, 'start' | 'duration'>) => thousandth(layer.start + layer.duration)

export const lengthOf = (layers: readonly EditLayer[], video: { duration: number } | null | undefined) =>
  Math.max(video?.duration ?? 0, ...layers.map(endOf), 0.1)

export function lanesOf(layers: readonly EditLayer[]): EditLayer[][] {
  const lanes: { kind: string; layers: EditLayer[] }[] = []
  for (const layer of layers) {
    const free = lanes.find(
      (lane) =>
        lane.kind === layer.kind &&
        lane.layers.every((other) => endOf(other) <= layer.start || endOf(layer) <= other.start),
    )
    if (free) free.layers.push(layer)
    else lanes.push({ kind: layer.kind, layers: [layer] })
  }
  return lanes.map((lane) => lane.layers.sort((a, b) => a.start - b.start)).reverse()
}

export function cutsOf(layers: readonly EditLayer[], length: number) {
  const cuts = new Set([0, length])
  for (const layer of layers) if (!layer.hidden) for (const at of [layer.start, endOf(layer)]) cuts.add(at)
  return [...cuts].filter((at) => at <= length).sort((a, b) => a - b)
}
