import { assetSource } from '@dfs/contracts'
import type { AssetDetail } from '../../../shared/api'
import { assetCard, assetPreview, type CardSource } from '../../../shared/hand-off'

export { assetCard as assetHandoff, assetPreview, assetSource }

export function handOffCard(asset: CardSource, projectId: string) {
  return {
    ...assetCard(asset, projectId),
    source: assetSource(asset.id),
    refs: [{ kind: 'asset' as const, id: asset.id }],
    preview: assetPreview(asset),
  }
}

export function usedInProject(asset: Pick<AssetDetail, 'projects' | 'usedBy'>, projectId: string | null) {
  return (
    asset.projects.some((project) => project.id === projectId) ||
    asset.usedBy.some((use) => use.projectId === projectId)
  )
}
