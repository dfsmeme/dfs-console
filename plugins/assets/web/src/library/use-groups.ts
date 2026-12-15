import { copyOf, formatList, type LocalizedText, localized } from '@dfs/contracts'
import type { AssetItemUse, AssetUsesResponse } from '../../../shared/api'
import { assetUsesCopy } from '../copy/library/asset-uses'

export const USES_SHOWN_LIMIT = 6

export interface UseGroup {
  projectId: string
  projectName: string | null
  projectDir: string | null
  uses: AssetItemUse[]
}

export function groupUses(uses: readonly AssetItemUse[]): UseGroup[] {
  const groups = new Map<string, UseGroup>()
  const seen = new Set<string>()
  for (const use of uses) {
    const key = JSON.stringify([use.projectId, use.plugin, use.kind, use.itemId])
    if (seen.has(key)) continue
    seen.add(key)
    const { projectId, projectName, projectDir } = use
    const group = groups.get(projectId) ?? { projectId, projectName, projectDir, uses: [] }
    group.uses.push(use)
    groups.set(projectId, group)
  }
  return [...groups.values()]
}

export function startsFolded(groups: readonly UseGroup[]) {
  return groups.reduce((sum, group) => sum + group.uses.length, 0) > USES_SHOWN_LIMIT
}

export function groupSummary(group: UseGroup) {
  const kinds = new Map<string, { name: LocalizedText; count: number }>()
  for (const use of group.uses) {
    const key = `${use.plugin}/${use.kind}`
    const kind = kinds.get(key) ?? { name: use.kindName, count: 0 }
    kind.count += 1
    kinds.set(key, kind)
  }
  const copy = copyOf(assetUsesCopy)
  return copy.counts([...kinds.values()].map(({ name, count }) => copy.count(localized(name), count)))
}

export function unansweredText(unanswered: AssetUsesResponse['unanswered']) {
  if (!unanswered.length) return null
  const copy = copyOf(assetUsesCopy)
  return copy.unanswered(
    formatList(
      unanswered.map(({ name, reason }) => (reason === 'missing' ? copy.missing(localized(name)) : localized(name))),
    ),
  )
}
