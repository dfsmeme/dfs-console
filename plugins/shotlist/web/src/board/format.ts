import { type CitationSource, SHOTLIST_PLUGIN_ID } from '@dfs/contracts'
import type { MotionView, PanelMark, ScriptLineView, ShotListState, ShotView } from '../../../shared/api'

export interface FoundShot {
  shot: ShotView
  at: number
}

export function findShot(state: Pick<ShotListState, 'shots'>, id: string): FoundShot | null {
  const at = state.shots.findIndex((shot) => shot.id === id)
  const shot = state.shots[at]
  return shot ? { shot, at } : null
}

export function findMotion(state: Pick<ShotListState, 'motions'>, id: string): MotionView | null {
  return state.motions.find((motion) => motion.id === id) ?? null
}

export function lineMap(state: Pick<ShotListState, 'script'>) {
  return new Map(state.script.map((line) => [line.id, line]))
}

export function shotLines(lines: ReadonlyMap<string, ScriptLineView>, shot: Pick<ShotView, 'lines' | 'fragments'>) {
  return shot.lines.flatMap((id, i) => {
    const line = lines.get(id)
    return line ? [{ ...line, text: shot.fragments[i] ?? '' }] : []
  })
}

export function shotVoice(lines: ReadonlyMap<string, ScriptLineView>, shot: Pick<ShotView, 'lines' | 'fragments'>) {
  return shotLines(lines, shot)
    .map((line) => line.text)
    .join('')
}

export function shotPanels(state: Pick<ShotListState, 'panels'>, shot: Pick<ShotView, 'panels'>): PanelMark[] {
  return state.panels.filter((panel) => shot.panels.includes(panel.id))
}

export function panelStarts(state: Pick<ShotListState, 'panels' | 'shots'>) {
  let previous: string | undefined
  const starts = new Map<string, PanelMark>()
  for (const shot of state.shots) {
    const first = shot.panels[0]
    const continued = first === previous
    previous = shot.panels.at(-1)
    if (!first || continued) continue
    const panel = state.panels.find((candidate) => candidate.id === first)
    if (panel) starts.set(shot.id, panel)
  }
  return starts
}

export function shotMotions(state: Pick<ShotListState, 'motions'>, shot: Pick<ShotView, 'motions'>) {
  return shot.motions.flatMap((id) => findMotion(state, id) ?? [])
}

export function openSeam(state: Pick<ShotListState, 'seams'>, after: string) {
  return state.seams.find((seam) => seam.after === after && seam.motions.length === 0) ?? null
}

export function lineIssue(shot: Pick<ShotView, 'lineState'>) {
  return shot.lineState !== null && (shot.lineState.lost.length > 0 || shot.lineState.broken !== null)
}

export function issueCount(state: ShotListState) {
  return (
    state.emptyPanels.length +
    state.uncovered.length +
    state.shots.filter(lineIssue).length +
    state.seams.filter((seam) => seam.motions.length === 0).length +
    state.motions.filter((motion) => motion.span === null).length +
    state.shots.filter((shot) => !shot.lines.length && shot.seconds === null).length
  )
}

export function shotSource(id: string): CitationSource {
  return { window: SHOTLIST_PLUGIN_ID, params: { shot: id } }
}
