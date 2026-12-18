import type { AssetDetail } from '../../../shared/api'

export { assetSource } from '@dfs/contracts'
export { assetCard as assetHandoff, assetPreview } from '../../../shared/hand-off'

export function usedInProject(asset: Pick<AssetDetail, 'projects' | 'usedBy'>, projectId: string | null) {
  return (
    asset.projects.some((project) => project.id === projectId) ||
    asset.usedBy.some((use) => use.projectId === projectId)
  )
}
