import { copyOf as agentCopy, copyOf, listSeparator, type RefKind, refHandoffId } from '@dfs/contracts'
import type { ComposedText } from '@dfs/ui/lib/compose'
import type { ShotListState } from '../../../shared/api'
import { pageAgentText } from '../agent-text/board/page'
import { pageCopy } from '../copy/board/page'
import { findShot, lineMap, shotVoice } from './format'
import { untimedShots } from './strip-layout'

const say = () => agentCopy(pageAgentText)

const HEAD_CHARS = 80

function head(text: string) {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > HEAD_CHARS ? `${line.slice(0, HEAD_CHARS)}…` : line
}

export function designText(state: ShotListState, ids: readonly string[]): ComposedText {
  const shots = state.shots.filter((shot) => ids.includes(shot.id))
  const numbers = shots.map((shot) => shot.number).join(listSeparator())
  return {
    ok: true,
    title: copyOf(pageCopy).designTitle(numbers),
    text: say().design(numbers, shots.map((shot) => shot.id).join(listSeparator())),
  }
}

export const DESIGN_ALL = {
  ok: true as const,
  get title() {
    return copyOf(pageCopy).designAll
  },
  get text() {
    return say().designAll
  },
}

export function fillItems(state: ShotListState) {
  const lines = lineMap(state)
  const panelOf = new Map(state.panels.map((panel) => [panel.id, panel.number]))
  const uncovered = state.uncovered.flatMap((id) => {
    const line = lines.get(id)
    return line ? [say().line(panelOf.get(line.panel) ?? '?', head(line.text), id)] : []
  })
  const items = [
    uncovered.length ? say().uncovered(uncovered.join(say().list)) : '',
    ...state.shots.flatMap((shot) => {
      const problem = shot.lineState
      if (!problem) return []
      return [
        problem.lost.length ? say().lost(shot.number, shot.id) : '',
        problem.broken === 'gap' ? say().gap(shot.number, shot.id) : '',
        problem.broken === 'order' ? say().order(shot.number, shot.id) : '',
      ]
    }),
    ...state.seams.flatMap((seam) => {
      if (seam.motions.length) return []
      const from = findShot(state, seam.after)?.shot.number
      const to = findShot(state, seam.before)?.shot.number
      return from && to ? [say().seam(from, to)] : []
    }),
    ...state.motions.flatMap((motion) => (motion.span ? [] : [say().spanLost(motion.id)])),
    ...untimedShots(state).map((shot) => say().untimed(shot.number, shot.id)),
  ]
  return items.filter(Boolean)
}

export function fillText(state: ShotListState): ComposedText {
  const items = fillItems(state)
  return {
    ok: true,
    title: copyOf(pageCopy).fillTitle,
    text: [say().fillIntro, ...items.map((item) => say().item(item))].join('\n'),
  }
}

export interface RefCard {
  kind: RefKind
  title: string
  text: string
  handoff: string
}

export function refCard(state: ShotListState, id: string): RefCard | null {
  const found = findShot(state, id)
  if (!found) return null
  const { shot } = found
  const voice = head(shotVoice(lineMap(state), shot))
  return {
    kind: 'shot',
    title: copyOf(pageCopy).shotTitle(shot.number),
    text: [
      say().refShot(shot.number),
      say().refId(shot.id),
      ...(voice ? [say().refVoice(voice)] : []),
      say().refTool,
    ].join('\n'),
    handoff: refHandoffId('shot', shot.id),
  }
}
