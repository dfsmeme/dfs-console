import { useMemo } from 'react'
import { useProjectAssets } from '@/lib/api'
import { repoPathOf } from '@/solo/sources'
import type { MediaProject } from '../../../shared/api'
import { spokenLines, withNarration } from './narration'
import type { PathOf } from './references'
import type { Track } from './tracks'
import { useEditorBoard } from './use-panels'

export function useNarration(project: MediaProject, tracks: readonly Track[], pathOf: PathOf, fps: number) {
  const board = useEditorBoard()
  const assets = useProjectAssets()
  const lines = useMemo(() => {
    const paths = new Map(assets?.entries.map((entry) => [entry.id, entry.path]))
    return spokenLines(board, (id) => paths.get(id) ?? null)
  }, [board, assets])
  return useMemo(
    () =>
      withNarration(
        tracks,
        lines,
        (src) => {
          const path = pathOf(src)
          return path ? repoPathOf(project, path) : null
        },
        fps,
      ),
    [tracks, lines, pathOf, project, fps],
  )
}
