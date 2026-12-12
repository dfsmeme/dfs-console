import type { BoardOp } from './use-board'

export { ROW_MENU_ATTR as PANEL_MENU_ATTR } from '@dfs/ui/lib/marquee'
export const MISSING_MENU_ATTR = 'data-missing-menu'

const SUBMENU_WIDTH = 224
const MENU_WIDTH = 240
const MENU_EDGE = 8

interface Ordered {
  id: string
}

export function menuForGroup(selected: ReadonlySet<string>, id: string) {
  return selected.size > 1 && selected.has(id)
}

export function forwardTarget(panels: readonly Ordered[], id: string): { after: string | null } | null {
  const at = panels.findIndex((panel) => panel.id === id)
  if (at <= 0) return null
  return { after: panels[at - 2]?.id ?? null }
}

export function backwardTarget(panels: readonly Ordered[], id: string): { after: string } | null {
  const at = panels.findIndex((panel) => panel.id === id)
  const next = at < 0 ? undefined : panels[at + 1]
  return next ? { after: next.id } : null
}

export function moveTargets<T extends Ordered>(panels: readonly T[], picked: ReadonlySet<string>) {
  return panels.filter((panel) => !picked.has(panel.id))
}

export function moveAfterOps(panels: readonly Ordered[], picked: ReadonlySet<string>, target: string): BoardOp[] {
  const ordered = panels.filter((panel) => picked.has(panel.id))
  let after = target
  return ordered.map((panel) => {
    const op: BoardOp = { op: 'move_panel', id: panel.id, after }
    after = panel.id
    return op
  })
}

export function drillsIntoSubmenu(viewWidth: number) {
  return viewWidth > 0 && viewWidth < MENU_WIDTH + 2 * (SUBMENU_WIDTH + MENU_EDGE)
}
