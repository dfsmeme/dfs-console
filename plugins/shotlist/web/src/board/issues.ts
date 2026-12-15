import { copyOf } from '@dfs/contracts'
import type { ScriptLineView, ShotListState } from '../../../shared/api'
import { pageCopy } from '../copy/board/page'
import { lineIssue } from './format'
import { panelCode, shotCode } from './shot-names'
import { untimedShots } from './strip-layout'

export interface IssueRow {
  text: string
  where: string[]
}

export function issueRows(state: ShotListState, lines: ReadonlyMap<string, ScriptLineView>): IssueRow[] {
  const copy = copyOf(pageCopy)
  const panels = new Map(state.panels.map((panel) => [panel.id, panelCode(panel.number - 1)]))
  const shots = new Map(state.shots.map((shot, at) => [shot.id, shotCode(at)]))
  const codes = (found: (string | undefined)[]) => [...new Set(found.flatMap((code) => code ?? []))]
  const codesOf = (found: readonly { id: string }[]) => codes(found.map(({ id }) => shots.get(id)))
  const broken = state.shots.filter(lineIssue)
  const seams = state.seams.filter((seam) => seam.motions.length === 0)
  const lost = state.motions.filter((motion) => !motion.span)
  const untimed = untimedShots(state)
  const row = (count: number, text: (count: number) => string, where: () => string[]) =>
    count ? [{ text: text(count), where: where() }] : []
  return [
    ...row(state.emptyPanels.length, copy.emptyPanels, () => codes(state.emptyPanels.map((id) => panels.get(id)))),
    ...row(state.uncovered.length, copy.uncovered, () =>
      codes(state.uncovered.map((id) => panels.get(lines.get(id)?.panel ?? ''))),
    ),
    ...row(broken.length, copy.lines, () => codesOf(broken)),
    ...row(seams.length, copy.seams, () =>
      seams.map(({ after, before }) => `${shots.get(after)}–${shots.get(before)}`),
    ),
    ...row(lost.length, copy.spans, () => lost.map(({ id }) => id)),
    ...row(untimed.length, copy.untimed, () => codesOf(untimed)),
  ]
}
