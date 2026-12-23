import { copyOf } from '@dfs/contracts'
import type { ViewState } from '@/lib/view-state'
import type { AssetList } from '../../../shared/api'
import { listCountCopy } from '../copy/library/list-count'
import { folderCount } from './folder-view'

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

export function listCountText(
  list: Pick<AssetList, 'total' | 'libraryTotal' | 'projects' | 'folders'>,
  state: ViewState,
) {
  const inFolder = state.source && state.folder ? folderCount(list, state.source, state.folder) : null
  if (inFolder !== null) {
    const narrowed = isFiltered({ ...state, source: null }) || (state.scope === 'project' && state.project)
    const copy = copyOf(listCountCopy)
    return narrowed ? copy.filtered(list.total, inFolder) : copy.total(list.total)
  }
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
