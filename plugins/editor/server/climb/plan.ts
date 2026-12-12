import { bothOf, CLIMB_FRAMES_LIMIT, type ClimbDimension, type ClimbScopeItem, copyOf } from '@dfs/contracts'
import type { EditorBoard } from '../../shared/panels.ts'
import type { CheckedGroup } from '../checks/run.ts'
import type { CheckKind } from '../checks/types.ts'
import { climbPlanCopy } from '../copy/climb/plan.ts'

export const CLIMB_DIMENSIONS: ClimbDimension[] = [
  { id: 'ui', name: bothOf(climbPlanCopy, 'ui') },
  { id: 'motion', name: bothOf(climbPlanCopy, 'motion') },
  { id: 'alignment', name: bothOf(climbPlanCopy, 'alignment') },
]

export const DIMENSION_KINDS: Record<string, CheckKind[]> = {
  ui: ['brightness', 'layout'],
  motion: ['motion'],
  alignment: ['cuts', 'voice'],
}

const CUT_OFFSETS = [-0.4, -0.12, 0.12, 0.4]
const NARROW_CUT_OFFSETS = [-0.15, 0.15]
const EDGE = 0.05
const DETAIL_LIMIT = 80

export interface PlannedFrame {
  at: number
  label: string
  scope: string | null
}

export function kindsOf(dimensions: readonly string[]): CheckKind[] {
  const kinds = new Set<CheckKind>()
  for (const dimension of dimensions) for (const kind of DIMENSION_KINDS[dimension] ?? []) kinds.add(kind)
  return kinds.size ? [...kinds] : ['brightness', 'layout', 'motion']
}

function short(text: string) {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > DETAIL_LIMIT ? `${line.slice(0, DETAIL_LIMIT - 1)}…` : line
}

export function scopeItems(board: Pick<EditorBoard, 'panels' | 'shots'>): ClimbScopeItem[] {
  return [
    ...board.panels.map((panel, index) => ({
      id: panel.id,
      label: copyOf(climbPlanCopy)
        .panel(index + 1, panel.name)
        .trim(),
      group: copyOf(climbPlanCopy).panels,
      detail: panel.voiceover ? short(panel.voiceover) : null,
    })),
    ...board.shots.map((shot) => ({
      id: shot.id,
      label: copyOf(climbPlanCopy).shot(shot.number),
      group: copyOf(climbPlanCopy).shots,
      detail: shot.voiceover ? short(shot.voiceover) : null,
    })),
  ]
}

function round3(value: number) {
  return Math.round(value * 1000) / 1000
}

function clampAt(at: number, duration: number) {
  return round3(Math.min(Math.max(at, 0), Math.max(0, duration - EDGE)))
}

function nameOf(group: CheckedGroup) {
  return group.kind === 'shot' ? copyOf(climbPlanCopy).shot(group.short) : group.short
}

function seconds(value: number) {
  return copyOf(climbPlanCopy).seconds(round3(value))
}

export function planFrames(
  groups: readonly CheckedGroup[],
  duration: number,
  limit = CLIMB_FRAMES_LIMIT,
): PlannedFrame[] {
  const shown = groups.filter((group) => group.kind !== 'gap' && group.to - group.from > EDGE)
  if (!shown.length) return []
  const settled: PlannedFrame[] = shown.map((group) => ({
    at: clampAt(group.from + (group.to - group.from) / 2, duration),
    label: `${nameOf(group)} · ${seconds(group.from + (group.to - group.from) / 2)}`,
    scope: nameOf(group),
  }))
  const cuts = shown.slice(1).flatMap((group, index) => {
    const before = shown[index] as CheckedGroup
    return Math.abs(before.to - group.from) <= EDGE ? [{ at: group.from, before, after: group }] : []
  })
  const around = (offsets: readonly number[]) =>
    cuts.flatMap((cut) =>
      offsets.map((offset): PlannedFrame => {
        const at = clampAt(cut.at + offset, duration)
        const side = offset < 0 ? cut.before : cut.after
        const where = offset < 0 ? copyOf(climbPlanCopy).before : copyOf(climbPlanCopy).after
        return {
          at,
          label: copyOf(climbPlanCopy).cut(nameOf(cut.before), nameOf(cut.after), where, Math.abs(offset)),
          scope: nameOf(side),
        }
      }),
    )
  let planned = [...settled, ...around(CUT_OFFSETS)]
  if (planned.length > limit) planned = [...settled, ...around(NARROW_CUT_OFFSETS)]
  if (planned.length > limit) planned = settled
  if (planned.length > limit) {
    const all = planned
    const step = all.length / limit
    planned = Array.from({ length: limit }, (_, index) => all[Math.floor(index * step)] as PlannedFrame)
  }
  const seen = new Set<number>()
  return planned
    .filter((frame) => {
      if (seen.has(frame.at)) return false
      seen.add(frame.at)
      return true
    })
    .sort((a, b) => a.at - b.at)
}
