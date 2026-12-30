import {
  ASSET_API,
  ASSET_KIND_LABELS,
  ASSETS_PLUGIN_ID,
  type AssetCard,
  type CardPreview,
  copyOf,
  listSeparator,
  pluginBase,
  refHandoffId,
} from '@dfs/contracts'
import { handOffAgentText } from './agent-text/hand-off.ts'
import type { AssetDetail } from './api.ts'
import { formatBytes } from './bytes.ts'
import { cardCopy } from './copy/hand-off.ts'
import { formatDuration, formatResolution } from './media-format.ts'
import { originText } from './project-text.ts'

export type CardSource = Pick<
  AssetDetail,
  | 'id'
  | 'name'
  | 'kind'
  | 'media'
  | 'duration'
  | 'width'
  | 'height'
  | 'size'
  | 'projectId'
  | 'projectName'
  | 'imported'
  | 'usedBy'
  | 'projectNamesKnown'
> & { info?: Pick<AssetDetail['info'], 'audioCodec'> }

const MEDIA_ICONS: Partial<Record<AssetDetail['media'], string>> = { video: 'video', audio: 'music', image: 'image' }

export function assetIcon(media: AssetDetail['media']) {
  return MEDIA_ICONS[media] ?? 'file'
}

export function assetPreview(asset: Pick<AssetDetail, 'id' | 'media'>): CardPreview {
  const visual = asset.media === 'video' || asset.media === 'image'
  return {
    icon: assetIcon(asset.media),
    ...(visual ? { thumb: `${pluginBase(null, ASSETS_PLUGIN_ID)}${ASSET_API.thumbnail(asset.id, true)}` } : {}),
  }
}

export function hasSound(asset: Pick<CardSource, 'media' | 'info'>) {
  return asset.media === 'audio' || (asset.media === 'video' && Boolean(asset.info?.audioCodec))
}

export function readLines(asset: Pick<CardSource, 'media' | 'info'>) {
  const say = copyOf(handOffAgentText)
  const visual = asset.media === 'video' || asset.media === 'image'
  return [
    ...(hasSound(asset) ? [say.readSpeech] : []),
    ...(visual ? [say.readLook] : []),
    say.readFile,
    say.readDetail,
    say.readUse,
    say.readById,
  ]
}

export function projectPaths(asset: Pick<CardSource, 'usedBy'>, projectId: string | null) {
  return asset.usedBy.filter((use) => use.projectId === projectId).map((use) => use.path)
}

export function assetCard(asset: CardSource, projectId: string | null): AssetCard {
  const say = copyOf(handOffAgentText)
  const timed = asset.media === 'video' || asset.media === 'audio'
  const visual = asset.media === 'video' || asset.media === 'image'
  const duration = timed ? formatDuration(asset.duration) : null
  const resolution = visual ? formatResolution(asset.width, asset.height) : null
  const paths = projectPaths(asset, projectId)
  const origin = originText(asset, asset.projectNamesKnown)
  const lines = [
    say.intro(asset.name),
    say.idLine(asset.id),
    say.kindLine(copyOf(ASSET_KIND_LABELS)[asset.kind]),
    ...(duration ? [say.durationLine(duration)] : []),
    ...(resolution ? [say.resolutionLine(resolution)] : []),
    say.sizeLine(formatBytes(asset.size)),
    asset.projectId ? say.originProject(origin) : say.originOther(origin),
    paths.length ? say.pathsLine(paths.join(listSeparator())) : `- ${say.notInProject}`,
    ...readLines(asset),
  ]
  return {
    title: copyOf(cardCopy).cardTitle(asset.name),
    text: lines.join('\n'),
    handoff: refHandoffId('asset', asset.id),
  }
}
