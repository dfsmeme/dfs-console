import { ASSET_KINDS, type AssetKind } from '@dfs/contracts'
import type { Grouping } from '@/lib/view-prefs'

export interface AssetSection<T> {
  kind: AssetKind | null
  assets: T[]
}

export function assetSections<T extends { kind: AssetKind }>(assets: readonly T[], group: Grouping): AssetSection<T>[] {
  if (group === 'none') return [{ kind: null, assets: [...assets] }]
  return ASSET_KINDS.map((kind) => ({ kind, assets: assets.filter((asset) => asset.kind === kind) })).filter(
    (section) => section.assets.length > 0,
  )
}

export function shownAssets<T>(sections: readonly AssetSection<T>[], collapsed: readonly AssetKind[]) {
  return sections.flatMap((section) =>
    section.kind !== null && collapsed.includes(section.kind) ? [] : section.assets,
  )
}

export function steppedId(ids: readonly string[], current: string | null, step: 1 | -1) {
  if (!ids.length) return null
  const at = current === null ? -1 : ids.indexOf(current)
  if (at < 0) return step === 1 ? ids[0] : ids[ids.length - 1]
  return ids[Math.min(ids.length - 1, Math.max(0, at + step))]
}
