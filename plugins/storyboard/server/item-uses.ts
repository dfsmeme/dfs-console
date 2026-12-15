import { copyOf, type ItemUse, Storyboard, type StoryboardPanel, styleIdsUsed } from '@dfs/contracts'
import { panelCode, voiceOf } from '../shared/panel-text.ts'
import { itemsCopy } from './copy/items.ts'
import type { Database } from './db.ts'
import { PANEL_ITEM, STYLE_ITEM } from './items.ts'

export const ITEM_USES_PATH = '/item-uses'

type Use = Omit<ItemUse, 'projectId'>

function assetsIn(panel: StoryboardPanel) {
  return new Set([
    ...panel.materials.flatMap((material) => (material.ref?.kind === 'asset' ? [material.ref.assetId] : [])),
    ...panel.lines.flatMap((line) => (line.take ? [line.take.assetId] : [])),
  ])
}

function assetsUsed(board: Storyboard, ids: ReadonlySet<string>): Use[] {
  return board.panels.flatMap((panel, at) =>
    [...assetsIn(panel)]
      .filter((id) => ids.has(id))
      .map((id) => ({
        id,
        item: {
          kind: PANEL_ITEM,
          id: panel.id,
          code: panelCode(at),
          name: panel.name || voiceOf(panel).replace(/\s+/g, ' ').trim(),
        },
      })),
  )
}

function stylesUsed(board: Storyboard, ids: ReadonlySet<string>): Use[] {
  const copy = copyOf(itemsCopy)
  return styleIdsUsed(board)
    .filter((id) => ids.has(id))
    .map((id) => ({
      id,
      item: { kind: STYLE_ITEM, id, name: id === board.style.main ? copy.mainStyle : copy.brandStyle },
    }))
}

export function itemUses(db: Database) {
  return (kind: string, ids: ReadonlySet<string>): ItemUse[] => {
    const rows = db.prepare('SELECT project_id, doc FROM panel_boards').all() as { project_id: string; doc: string }[]
    const usedIn = kind === STYLE_ITEM ? stylesUsed : assetsUsed
    return rows.flatMap((row) =>
      usedIn(Storyboard.parse(JSON.parse(row.doc)), ids).map((use) => ({ ...use, projectId: row.project_id })),
    )
  }
}
