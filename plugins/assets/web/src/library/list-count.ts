import { copyOf } from '@dfs/contracts'
import type { ViewState } from '@/lib/view-state'
import type { AssetList } from '../../../shared/api'
import { listCountCopy } from '../copy/library/list-count'

export function isFiltered(state: ViewState) {
  return Boolean(
    state.source ||
      state.kind ||
      state.show ||
      state.collection ||
      state.query.trim() ||
      (state.scope === 'all' && state.filterProject),
  )
}

export function listCountText(list: Pick<AssetList, 'total' | 'libraryTotal' | 'projects'>, state: ViewState) {
  if (!isFiltered(state)) return copyOf(listCountCopy).total(list.total)
  const scopeTotal =
    state.scope === 'project' && state.project
      ? (list.projects.find((project) => project.id === state.project)?.count ?? 0)
      : list.libraryTotal
  return copyOf(listCountCopy).filtered(list.total, scopeTotal)
}

export type ListEmpty = 'library' | 'project' | 'filtered'

export function listEmpty(list: Pick<AssetList, 'assets'>, state: ViewState): ListEmpty | null {
  if (list.assets.length) return null
  if (isFiltered(state)) return 'filtered'
  return state.project && state.scope === 'project' ? 'project' : 'library'
}
