import { useMemo } from 'react'
import { useProjectAssets } from '@/lib/api'
import { filesInOf, repoPathOf, useAssetEntry } from '@/solo/sources'
import type { MediaProject } from '../../../shared/api'
import type { PanelSpan } from './panels'
import { groupByFile, otherReferences, type PathOf, referenceContext, referenceItems } from './references'
import type { TimelineItem, Track } from './tracks'

export interface ReferenceSource {
  project: MediaProject
  item: TimelineItem
  tracks: readonly Track[]
  panels: readonly PanelSpan[]
  fps: number
  pathOf: PathOf
}

export function useReferenceContext({ project, item, tracks, panels, fps, pathOf }: ReferenceSource) {
  const roots = useMemo(() => [project.repoDir, project.remotionDir], [project.repoDir, project.remotionDir])
  const items = useMemo(() => referenceItems(tracks), [tracks])
  const groups = useMemo(() => groupByFile(items, pathOf), [items, pathOf])
  const path = pathOf(item.src)
  const others = useMemo(() => (path ? otherReferences(groups, path, item) : []), [groups, path, item])
  const repoPath = path ? repoPathOf(project, path) : null
  const assetEntry = useAssetEntry(repoPath)
  const assetsFile = useProjectAssets()?.file ?? null
  const assetMention = useMemo(
    () =>
      assetEntry
        ? { id: assetEntry.id, name: assetEntry.asset?.name ?? null, path: assetEntry.path, manifest: assetsFile }
        : null,
    [assetEntry, assetsFile],
  )
  const context = useMemo(
    () =>
      path
        ? referenceContext(item, {
            path,
            fps,
            panels,
            roots,
            items,
            others: others.length,
            asset: assetMention,
            filesIn: filesInOf(project),
          })
        : null,
    [item, path, fps, panels, roots, items, others.length, assetMention, project],
  )
  return { path, repoPath, roots, others, context }
}
