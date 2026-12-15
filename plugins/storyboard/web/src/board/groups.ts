import { timeCode as codeOf, findMatches, timeRange as rangeOf } from '@dfs/ui/lib/board-time'
import { linesSeconds } from '../../../shared/animatic'
import type { PanelView } from '../../../shared/api'
import { panelCode } from '../../../shared/panel-text'
import { voiceOf } from './format'

export interface PanelTime {
  at: number
  start: number
  end: number
  seconds: number | null
  estimated: boolean
  approximate: boolean
}

export interface PanelGroup {
  number: number
  title: string
  panels: PanelView[]
  range: string
}

export const ESTIMATED = '≈'
const markOf = (approximate: boolean) => (approximate ? ESTIMATED : '')

export { panelCode }

export const timeCode = (seconds: number, approximate = false) => codeOf(seconds, markOf(approximate))
export const timeRange = (start: number, end: number, approximate: boolean) => rangeOf(start, end, markOf(approximate))

export function groupPanels(panels: readonly PanelView[]) {
  const times = new Map<string, PanelTime>()
  const groups: PanelGroup[] = []
  let start = 0
  let elapsed = 0
  let approximate = false
  let first = 0
  for (const [at, panel] of panels.entries()) {
    const seconds = linesSeconds(panel.lines)
    const estimated = seconds !== null && panel.lines.some((line) => !line.take && linesSeconds([line]) !== null)
    const end = Math.round((elapsed + (seconds ?? 0)) * 10) / 10
    times.set(panel.id, { at, start: elapsed, end, seconds, estimated, approximate })
    elapsed = end
    approximate ||= estimated
    const next = panels[at + 1]
    if (next) {
      const nextLength = linesSeconds(next.lines)
      if (nextLength === null || elapsed === start || elapsed - start + nextLength / 2 < 60) continue
    }
    const members = panels.slice(first, at + 1)
    const codes = first === at ? panelCode(at) : `${panelCode(first)}–${panelCode(at)}`
    groups.push({
      number: groups.length + 1,
      panels: members,
      title: members.find((item) => item.name.trim())?.name || codes,
      range: timeRange(start, elapsed, approximate),
    })
    start = elapsed
    first = at + 1
  }
  return { groups, times, duration: elapsed ? timeCode(elapsed, approximate) : '' }
}

export type Timeline = ReturnType<typeof groupPanels>

export function matches(panel: PanelView, time: PanelTime, query: string) {
  const { at, start, end, seconds } = time
  const texts = [panel.name, voiceOf(panel), panel.visual, panel.notes, panel.id]
  return findMatches({ letter: 'P', at, start, end, timed: seconds !== null, texts }, query)
}

export function toggleGroup(selected: ReadonlySet<string>, panels: readonly PanelView[]) {
  const result = new Set(selected)
  const clear = panels.some((panel) => result.has(panel.id))
  for (const { id } of panels)
    if (clear) result.delete(id)
    else result.add(id)
  return result
}
