import { ASSETS_PLUGIN_ID, type CitationSource } from '@dfs/contracts'
import type { AssetDetail } from '../../../shared/api'

export { assetCard as assetHandoff, assetPreview } from '../../../shared/hand-off'

export function assetSource(id: string): CitationSource {
  return { window: ASSETS_PLUGIN_ID, params: { asset: id } }
}

export function usedInProject(asset: Pick<AssetDetail, 'projects' | 'usedBy'>, projectId: string | null) {
  return (
    asset.projects.some((project) => project.id === projectId) ||
    asset.usedBy.some((use) => use.projectId === projectId)
  )
}
