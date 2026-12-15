import {
  type BoardAction,
  BoardTools,
  type DirectoryItem,
  BoardTitle as SharedTitle,
} from '@dfs/ui/components/board-tools'
import { findMatches, timeRange } from '@dfs/ui/lib/board-time'
import { useCopy } from '@dfs/ui/lib/language'
import { AlignJustify, Clapperboard, GalleryHorizontal, LayoutGrid, Table2 } from 'lucide-react'
import type { ScriptLineView, ShotListState, ShotView } from '../../../shared/api'
import type { TimedShot } from '../../../shared/timeline'
import { browseCopy } from '../copy/board/browse'
import { pageCopy } from '../copy/board/page'
import { panelOverlaps } from './panel-links'
import { ESTIMATED, panelCode, shotCode, shotName, startText } from './shot-names'

export const MODES = ['list', 'compact', 'grid', 'strip'] as const
export type Mode = (typeof MODES)[number]

const ICONS = { list: Table2, compact: AlignJustify, grid: LayoutGrid, strip: GalleryHorizontal }

export function ShotListTitle() {
  const copy = useCopy(pageCopy)
  return <SharedTitle icon={<Clapperboard />} name={copy.title} />
}

export function ShotTools({
  state,
  lines,
  shots,
  counts,
  mode,
  onMode,
  onLocate,
  actions,
}: {
  state: ShotListState
  lines: ReadonlyMap<string, ScriptLineView>
  shots: readonly TimedShot<ShotView>[]
  counts: string
  mode: Mode
  onMode: (mode: Mode) => void
  onLocate: (id: string) => void
  actions: readonly BoardAction[]
}) {
  const copy = useCopy(browseCopy)
  const search = (query: string) =>
    shots.flatMap((entry) => {
      const { shot, at, start, end } = entry
      const name = shotName(state, shot)
      const texts = [shot.fragments.join(''), name, shot.id]
      if (!findMatches({ letter: 'S', at, start, end, timed: true, texts }, query)) return []
      return [{ id: shot.id, code: shotCode(at), text: name, time: startText(entry) }]
    })
  const loose = shots.filter((entry) => !entry.shot.panels.length)
  const items: DirectoryItem[] = panelOverlaps(state, lines, shots).map((overlap) => ({
    id: overlap.first,
    code: panelCode(overlap.panel.number - 1),
    text: copy.directoryItem(overlap.panel.name, overlap.count),
    time: timeRange(overlap.start, overlap.end, overlap.estimated ? ESTIMATED : ''),
  }))
  if (loose[0]) items.push({ id: loose[0].shot.id, code: '–', text: copy.directoryItem(copy.noPanel, loose.length) })
  return (
    <BoardTools
      directory={{
        label: copy.directory,
        title: [copy.directory, counts].filter(Boolean).join(' · '),
        items,
        onOpen: onLocate,
      }}
      counts={counts}
      find={{ placeholder: copy.query, empty: copy.empty, search, onOpen: onLocate }}
      modes={MODES.map((value) => ({ value, label: copy[value], icon: ICONS[value], testId: `view-${value}` }))}
      mode={mode}
      onMode={onMode}
      actions={actions}
    />
  )
}
