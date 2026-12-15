import { useMemo } from 'react'
import { useProjectAssets } from '@/lib/api'
import { filesInOf, repoPathOf } from '@/solo/sources'
import type { MediaProject, ProjectAssetsState } from '../../../shared/api'
import type { PanelSpan } from './panels'
import {
  type AssetMention,
  groupByFile,
  otherReferences,
  type PathOf,
  referenceContext,
  referenceItems,
} from './references'
import type { TimelineItem, Track } from './tracks'

export interface ReferenceSource {
  project: MediaProject
  item: TimelineItem
  tracks: readonly Track[]
  panels: readonly PanelSpan[]
  fps: number
  pathOf: PathOf
}

export function assetMentionOf(state: ProjectAssetsState | null, repoPath: string | null): AssetMention | null {
  const entry = repoPath ? state?.entries.find((candidate) => candidate.path === repoPath) : undefined
  return entry
    ? { id: entry.id, name: entry.asset?.name ?? null, path: entry.path, manifest: state?.file ?? null }
    : null
}

export function contextOf(
  { project, item, tracks, panels, fps, pathOf }: ReferenceSource,
  assets: ProjectAssetsState | null,
) {
  const path = pathOf(item.src)
  if (!path) return null
  const items = referenceItems(tracks)
  return referenceContext(item, {
    path,
    fps,
    panels,
    roots: [project.repoDir, project.remotionDir],
    items,
    others: otherReferences(groupByFile(items, pathOf), path, item).length,
    asset: assetMentionOf(assets, repoPathOf(project, path)),
    filesIn: filesInOf(project),
  })
}

export function useReferenceContext({ project, item, tracks, panels, fps, pathOf }: ReferenceSource) {
  const roots = useMemo(() => [project.repoDir, project.remotionDir], [project.repoDir, project.remotionDir])
  const items = useMemo(() => referenceItems(tracks), [tracks])
  const groups = useMemo(() => groupByFile(items, pathOf), [items, pathOf])
  const path = pathOf(item.src)
  const others = useMemo(() => (path ? otherReferences(groups, path, item) : []), [groups, path, item])
  const repoPath = path ? repoPathOf(project, path) : null
  const assets = useProjectAssets()
  const context = useMemo(
    () => contextOf({ project, item, tracks, panels, fps, pathOf }, assets),
    [project, item, tracks, panels, fps, pathOf, assets],
  )
  return { path, repoPath, roots, others, context }
}
