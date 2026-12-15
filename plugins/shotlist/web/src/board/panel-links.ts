import type { LinkItem } from '@dfs/ui/components/link-tray'
import { timeRange } from '@dfs/ui/lib/board-time'
import type { PanelMark, ScriptLineView, ShotListState, ShotView } from '../../../shared/api'
import { panelSpans, type TimedShot } from '../../../shared/timeline'
import { shotLines } from './format'
import { ESTIMATED, panelCode } from './shot-names'

export interface PanelOverlap {
  panel: PanelMark
  start: number
  end: number
  seconds: number
  estimated: boolean
  said: string
  first: string
  count: number
}

export function panelOverlaps(
  state: Pick<ShotListState, 'panels'>,
  lines: ReadonlyMap<string, ScriptLineView>,
  shots: readonly TimedShot<ShotView>[],
): PanelOverlap[] {
  return state.panels.flatMap((panel) => {
    const mine = shots.flatMap((entry) => {
      const span = panelSpans(entry).find((candidate) => candidate.panel === panel.id)
      return span ? [{ entry, span }] : []
    })
    const first = mine[0]
    const last = mine.at(-1)
    if (!first || !last) return []
    const seconds = mine.reduce((sum, { span }) => sum + span.end - span.start, 0)
    return [
      {
        panel,
        start: first.span.start,
        end: last.span.end,
        seconds: Math.round(seconds * 10) / 10,
        estimated: mine.some(({ entry }) => entry.estimated || entry.roughStart),
        said: mine
          .flatMap(({ entry }) => shotLines(lines, entry.shot).filter((line) => line.panel === panel.id))
          .map((line) => line.text)
          .join('')
          .replace(/\s+/g, ' ')
          .trim(),
        first: first.entry.shot.id,
        count: mine.length,
      },
    ]
  })
}

export function panelLinks(overlaps: readonly PanelOverlap[]): LinkItem[] {
  return overlaps.map(({ panel, start, end, seconds, estimated, said }) => {
    const mark = estimated ? ESTIMATED : ''
    return {
      id: panel.id,
      code: panelCode(panel.number - 1),
      title: panel.name,
      range: timeRange(start, end, mark),
      seconds,
      mark,
      text: said,
    }
  })
}
