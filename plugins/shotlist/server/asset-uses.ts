import { type ItemUse, type Shot, ShotList, StoryboardBrief } from '@dfs/contracts'
import type { Database } from './db.ts'
import { frameRefs } from './frame-html.ts'
import { SHOT_ITEM, shotCode } from './items.ts'
import { placement } from './placement.ts'

export const ASSET_USES_PATH = '/asset-uses'

interface Row {
  project_id: string
  doc: string
  brief: string | null
}

function assetsIn(shot: Shot) {
  return frameRefs(shot.html).flatMap((ref) => (ref.kind === 'asset' ? [ref.assetId] : []))
}

function shotNames(list: ShotList, brief: StoryboardBrief | null) {
  const { shots } = placement(list, brief, new Map())
  const panels = new Map<string, string>((brief?.panels ?? []).map((panel) => [panel.id, panel.name]))
  return (at: number) =>
    (shots[at]?.fragments ?? []).join('').replace(/\s+/g, ' ').trim() || (panels.get(shots[at]?.panels[0] ?? '') ?? '')
}

export function assetUses(db: Database) {
  return (_kind: string, ids: ReadonlySet<string>): ItemUse[] => {
    const rows = db
      .prepare(
        'SELECT l.project_id, l.doc, b.brief FROM shot_lists l LEFT JOIN storyboard_briefs b ON b.project_id = l.project_id',
      )
      .all() as unknown as Row[]
    return rows.flatMap((row) => {
      const list = ShotList.parse(JSON.parse(row.doc))
      const used = list.shots.map((shot) => [...new Set(assetsIn(shot))].filter((id) => ids.has(id)))
      if (!used.some((found) => found.length)) return []
      const brief = StoryboardBrief.safeParse(row.brief === null ? null : JSON.parse(row.brief))
      const nameOf = shotNames(list, brief.success ? brief.data : null)
      return list.shots.flatMap((shot, at) =>
        (used[at] ?? []).map((id) => ({
          id,
          projectId: row.project_id,
          item: { kind: SHOT_ITEM, id: shot.id, code: shotCode(at), name: nameOf(at) },
        })),
      )
    })
  }
}
