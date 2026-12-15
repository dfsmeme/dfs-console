import type { AssetItemUse, DeletePlan } from '../../../shared/api'
import { groupUses, type UseGroup } from './use-groups'

export interface UsedAsset {
  id: string
  name: string
  groups: UseGroup[]
}

export function usedAssets(plan: Pick<DeletePlan, 'used' | 'names'>): UsedAsset[] {
  const uses = new Map<string, AssetItemUse[]>()
  for (const use of plan.used.uses) uses.set(use.assetId, [...(uses.get(use.assetId) ?? []), use])
  return [...uses].map(([id, found]) => ({ id, name: plan.names[id] ?? id, groups: groupUses(found) }))
}

export function deletable(plan: DeletePlan) {
  return [...plan.free, ...usedAssets(plan).map((asset) => asset.id)]
}

export function doomedRenders(plan: DeletePlan) {
  const gone = new Set(deletable(plan))
  return plan.renders.filter((id) => gone.has(id)).length
}
