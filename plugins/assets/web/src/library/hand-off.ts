import { ASSET_KIND_LABELS, copyOf, listSeparator } from '@dfs/contracts'
import { formatBytes, formatDuration, formatResolution } from '@/lib/format'
import type { AssetDetail } from '../../../shared/api'
import { handOffAgentText } from '../agent-text/library/hand-off'
import { handOffCopy } from '../copy/library/hand-off'
import { originText } from './project-name'

export const HANDED_OFF_TITLE = (): string => copyOf(handOffCopy).handedOff
export const NOT_IN_PROJECT = (): string => copyOf(handOffAgentText).notInProject
export const TOOL_NOTE = (): string => copyOf(handOffAgentText).toolNote

export function assetHandoffId(assetId: string) {
  return `asset-${assetId}`
}

export function assetHandoff(asset: AssetDetail, projectId: string) {
  const timed = asset.media === 'video' || asset.media === 'audio'
  const visual = asset.media === 'video' || asset.media === 'image'
  const duration = timed ? formatDuration(asset.duration) : null
  const resolution = visual ? formatResolution(asset.width, asset.height) : null
  const paths = asset.usedBy.filter((use) => use.projectId === projectId).map((use) => use.path)
  const origin = originText(asset, asset.projectNamesKnown)
  const lines = [
    copyOf(handOffAgentText).intro(asset.name),
    copyOf(handOffAgentText).idLine(asset.id),
    copyOf(handOffAgentText).kindLine(copyOf(ASSET_KIND_LABELS)[asset.kind]),
    ...(duration ? [copyOf(handOffAgentText).durationLine(duration)] : []),
    ...(resolution ? [copyOf(handOffAgentText).resolutionLine(resolution)] : []),
    copyOf(handOffAgentText).sizeLine(formatBytes(asset.size)),
    asset.projectId ? copyOf(handOffAgentText).originProject(origin) : copyOf(handOffAgentText).originOther(origin),
    paths.length ? copyOf(handOffAgentText).pathsLine(paths.join(listSeparator())) : `- ${NOT_IN_PROJECT()}`,
    TOOL_NOTE(),
  ]
  return { title: copyOf(handOffCopy).cardTitle(asset.name), text: lines.join('\n'), handoff: assetHandoffId(asset.id) }
}
