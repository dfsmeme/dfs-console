import type { MainStyleState } from '@dfs/contracts'
import type { ShelfItem, ShelfSection } from './shelf'

export type ProjectMark = 'main' | 'added'

export function mainOf(state: MainStyleState) {
  return state.noMain ? null : state.main
}

export function markIn(state: MainStyleState | null, item: ShelfItem): ProjectMark | null {
  if (!state || item.type !== 'style') return null
  if (mainOf(state) === item.id) return 'main'
  return state.brandIds.includes(item.id) ? 'added' : null
}

export function mainFirst(sections: ShelfSection[], main: string | null): ShelfSection[] {
  if (!main) return sections
  return sections.map((section) => {
    const at = section.items.findIndex(({ id }) => id === main)
    if (at <= 0) return section
    const item = section.items[at]
    return item ? { ...section, items: [item, ...section.items.filter(({ id }) => id !== main)] } : section
  })
}
