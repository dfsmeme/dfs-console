import { bandGroups, bandParts } from '@dfs/ui/lib/panel-bands'
import type { MotionView, RelayBlock, SeamView, ShotListState, ShotView } from '../../../shared/api'
import { shotTimeline, type TimedShot } from '../../../shared/timeline'

export const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300] as const
export const MIN_TICK_PX = 56
export const ZOOM_STEP = 1.5
export const MAX_PX_PER_SECOND = 600

export type StripShot = TimedShot<ShotView>

export interface PanelBand {
  id: string
  number: number
  name: string
  start: number
  end: number
}

export interface MotionBand {
  motion: MotionView
  from: number
  to: number
  start: number
  end: number
  lane: number
  long: boolean
}

export interface StripLayout {
  shots: StripShot[]
  total: number
  panels: PanelBand[]
  motions: MotionBand[]
  lanes: number
  lost: MotionView[]
}

export function untimedShots(state: Pick<ShotListState, 'shots'>) {
  return state.shots.filter((shot) => !shot.lines.length && shot.seconds === null)
}

function panelBands(state: Pick<ShotListState, 'panels'>, shots: readonly StripShot[]): PanelBand[] {
  const byId = new Map(state.panels.map((panel) => [panel.id, panel]))
  const spans = shots.map((entry) => ({ key: entry.shot.id, from: entry.start, to: entry.end, shot: entry.shot }))
  const parts = bandParts(spans, (span) => span.shot.panels.flatMap((id) => byId.get(id) ?? []))
  return bandGroups(parts, (panel) => panel.id).flatMap((group) => {
    const first = group[0]
    const last = group.at(-1)
    if (!first || !last) return []
    const { id, number, name } = first.entry
    return [{ id, number, name, start: first.from, end: last.to }]
  })
}

function motionBands(motions: readonly MotionView[], shots: readonly StripShot[]) {
  const placed = motions
    .flatMap((motion) => {
      const span = motion.span
      const first = span ? shots[span.from] : undefined
      const last = span ? shots[span.to] : undefined
      if (!span || !first || !last) return []
      return [{ motion, from: span.from, to: span.to, start: first.start, end: last.end, long: span.to > span.from }]
    })
    .sort((a, b) => a.from - b.from || b.to - a.to)
  const ends: number[] = []
  const bands: MotionBand[] = placed.map((band) => {
    let lane = ends.findIndex((end) => end < band.from)
    if (lane < 0) {
      lane = ends.length
      ends.push(band.to)
    } else ends[lane] = band.to
    return { ...band, lane }
  })
  return { bands, lanes: ends.length }
}

export function stripLayout(state: Pick<ShotListState, 'shots' | 'motions' | 'panels'>): StripLayout {
  const { shots, total } = shotTimeline(state.shots)
  const { bands, lanes } = motionBands(state.motions, shots)
  return {
    shots,
    total,
    panels: panelBands(state, shots),
    motions: bands,
    lanes,
    lost: state.motions.filter((motion) => !motion.span),
  }
}

export function tickStep(pxPerSecond: number) {
  return TICK_STEPS.find((step) => step * pxPerSecond >= MIN_TICK_PX) ?? (TICK_STEPS.at(-1) as number)
}

export function clockText(seconds: number) {
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

export function relayNames(seams: readonly SeamView[]) {
  const names = new Map<string, Set<string>>()
  const add = (shot: string, name: string) => {
    const known = names.get(shot) ?? new Set<string>()
    known.add(name)
    names.set(shot, known)
  }
  for (const seam of seams)
    for (const name of seam.relay.names) {
      add(seam.after, name)
      add(seam.before, name)
    }
  return names
}

export const RELAY_COLORS = ['text-chart-1', 'text-chart-2', 'text-chart-3', 'text-chart-4', 'text-chart-5'] as const

export function relayColor(name: string) {
  let hash = 0
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 9973
  return RELAY_COLORS[hash % RELAY_COLORS.length] as string
}

export function blockCenter(block: RelayBlock) {
  return { x: block.x + block.width / 2, y: block.y + block.height / 2 }
}

export function relayCounts(seams: readonly SeamView[]) {
  return {
    linked: seams.filter((seam) => seam.relay.kind === 'linked').length,
    unrelayed: seams.filter((seam) => seam.relay.kind === 'unrelayed').length,
  }
}
