import type { AssetKind } from './api.ts'

export function matchesRemoteFilter(
  asset: { name: string; kind: AssetKind },
  query: string | null | undefined,
  kind: AssetKind | null | undefined,
) {
  const needle = query?.trim().toLocaleLowerCase()
  return (!kind || asset.kind === kind) && (!needle || asset.name.toLocaleLowerCase().includes(needle))
}
