import type { EditLayer } from '@dfs/contracts'
import type { BoardView } from '../../../shared/codex-panel'

export function changedPanels(
  before: BoardView | null,
  after: BoardView,
  known: ReadonlySet<string>,
): ReadonlySet<string> {
  if (!before) return known
  const versions = new Map(before.panels.map((panel) => [panel.id, panel.version]))
  return new Set(
    after.panels
      .filter((panel) => panel.by === 'agent' && (known.has(panel.id) || versions.get(panel.id) !== panel.version))
      .map(({ id }) => id),
  )
}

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
