import type { EditLayer } from '@dfs/contracts'

export function changedLayers(
  before: readonly EditLayer[] | null,
  after: readonly EditLayer[],
  own: ReadonlySet<string>,
  known: ReadonlySet<string>,
): ReadonlySet<string> {
  if (!before) return known
  const texts = new Map(before.map((layer) => [layer.id, JSON.stringify(layer)]))
  return new Set(
    after
      .filter(({ id }) => !own.has(id))
      .filter((layer) => known.has(layer.id) || texts.get(layer.id) !== JSON.stringify(layer))
      .map(({ id }) => id),
  )
}
