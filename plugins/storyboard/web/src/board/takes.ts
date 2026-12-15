import {
  ASSETS_PLUGIN_ID,
  copyOf,
  type LineTake,
  listSeparator,
  mediaClock,
  type ViewOpenRequest,
} from '@dfs/contracts'
import type { PanelView } from '../../../shared/api'
import { panelCode } from '../../../shared/panel-text'
import { takesCopy } from '../copy/board/takes'

export const NO_TAKES = (): string => copyOf(takesCopy).noTakes

export interface TakeStop {
  key: string
  panel: string
  panelAt: number
  lineAt: number
  text: string
  take: LineTake | null
}

export type TakeScope = { kind: 'line'; panel: string; line: string } | { kind: 'panels'; panels: readonly string[] }

export function takeStops(panels: readonly PanelView[], scope: TakeScope): TakeStop[] {
  const wanted = scope.kind === 'line' ? new Set([scope.panel]) : new Set(scope.panels)
  return panels.flatMap((panel, panelAt) =>
    wanted.has(panel.id)
      ? panel.lines
          .map((line, lineAt) => ({
            key: `${panel.id}:${line.id}`,
            panel: panel.id,
            panelAt,
            lineAt,
            text: line.text,
            take: line.take ?? null,
          }))
          .filter((stop) => scope.kind === 'panels' || stop.key === `${scope.panel}:${scope.line}`)
      : [],
  )
}

export function hasTakes(panels: readonly Pick<PanelView, 'lines'>[]) {
  return panels.some((panel) => panel.lines.some((line) => line.take))
}

export function playableAfter(stops: readonly TakeStop[], at: number, step: 1 | -1) {
  for (let next = at + step; next >= 0 && next < stops.length; next += step) if (stops[next]?.take) return next
  return null
}

export function firstPlayable(stops: readonly TakeStop[]) {
  return playableAfter(stops, -1, 1)
}

export function stopName(stop: Pick<TakeStop, 'panelAt' | 'lineAt'>) {
  return copyOf(takesCopy).stopName(panelCode(stop.panelAt), stop.lineAt + 1)
}

export function takeSpan(take: Pick<LineTake, 'start' | 'end'>) {
  return `${mediaClock(take.start)}–${mediaClock(take.end)}`
}

export function takeCommentText(stop: Pick<TakeStop, 'lineAt' | 'take'>) {
  return stop.take ? copyOf(takesCopy).lineTake(stop.lineAt + 1, takeSpan(stop.take)) : ''
}

export function missingTakesText(stops: readonly TakeStop[]) {
  const missing = stops.filter((stop) => !stop.take)
  if (missing.length === 0) return null
  const multiPanel = new Set(stops.map((stop) => stop.panel)).size > 1
  const names = missing.map((stop) =>
    copyOf(takesCopy).panelLine(multiPanel ? panelCode(stop.panelAt) : null, stop.lineAt + 1),
  )
  return copyOf(takesCopy).skipped(names.join(listSeparator()))
}

export function takesTitle(panels: readonly Pick<PanelView, 'id'>[], scope: TakeScope, stops: readonly TakeStop[]) {
  if (scope.kind === 'line') {
    const stop = stops[0]
    return stop ? copyOf(takesCopy).takeOf(stopName(stop)) : copyOf(takesCopy).take
  }
  if (scope.panels.length === panels.length && panels.length > 1) return copyOf(takesCopy).listenBoard
  const numbers = panels.flatMap((panel, at) => (scope.panels.includes(panel.id) ? [panelCode(at)] : []))
  return copyOf(takesCopy).listenPanels(numbers.join(listSeparator()))
}

export function takeRequest(take: LineTake): ViewOpenRequest['params'] {
  return {
    plugin: ASSETS_PLUGIN_ID,
    params: { asset: take.assetId, from: String(take.start), to: String(take.end) },
  }
}

export const SAME_SPOT_SECONDS = 0.05

export function needsSeek(now: number, from: number) {
  return Math.abs(now - from) > SAME_SPOT_SECONDS
}
