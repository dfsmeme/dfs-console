import { itemCode, timeCode, timeRange } from '@dfs/ui/lib/board-time'
import { itemTitle } from '@dfs/ui/lib/shot-span'
import type { ShotListState, ShotView } from '../../../shared/api'
import type { TimedShot } from '../../../shared/timeline'

export const ESTIMATED = '≈'

export const shotCode = (at: number) => itemCode('S', at)
export const panelCode = (at: number) => itemCode('P', at)

export function shotName(state: Pick<ShotListState, 'panels'>, shot: Pick<ShotView, 'fragments' | 'panels'>) {
  const owner = state.panels.find((panel) => shot.panels.includes(panel.id))
  return itemTitle(shot.fragments.join(''), owner?.name ?? '')
}

type Timed = Pick<TimedShot<unknown>, 'start' | 'end' | 'seconds' | 'estimated' | 'roughStart'>

export const startText = (entry: Timed) => timeCode(entry.start, entry.roughStart ? ESTIMATED : '')

export const rangeText = (entry: Timed) =>
  timeRange(entry.start, entry.end, entry.roughStart || entry.estimated ? ESTIMATED : '')

export const secondsOf = (entry: Timed) => Math.round(entry.seconds * 10) / 10
