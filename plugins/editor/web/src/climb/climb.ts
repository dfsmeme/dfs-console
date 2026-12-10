import {
  CLIMB_SEVERITIES,
  CLIMB_SEVERITY_NAMES,
  type ClimbSeverity,
  climbRoundName,
  copyOf,
  EDITOR_PLUGIN_ID,
  type HostClimb,
  type HostClimbFrame,
  type HostClimbIssue,
  type HostClimbRound,
  type ViewComposeRequest,
  type ViewOpenRequest,
} from '@dfs/contracts'
import type { Tone } from '@/components/tone'
import { CLIMB_A_PARAM, CLIMB_B_PARAM, CLIMB_PARAM, CLIMB_PATH, CLIMB_WINDOW } from '../../../shared/climb'
import { climbAgentText } from '../agent-text/climb/climb'
import { climbCopy } from '../copy/climb/climb'

export const CLIMB_VIEW_NAME = (): string => copyOf(climbCopy).viewName
export const CLIMB_ACTION = (): string => copyOf(climbCopy).action
export const SEVERITY_TONES: Record<ClimbSeverity, Tone> = { critical: 'danger', major: 'warning', minor: 'muted' }

export function isClimbPath(pathname: string, base: string) {
  const prefix = base.endsWith('/') ? base : `${base}/`
  return pathname === `${prefix}${CLIMB_PATH}` || pathname === `${prefix}${CLIMB_PATH}/`
}

function roundParam(value: string | undefined) {
  if (value === undefined || value === '') return null
  const n = Number(value)
  return Number.isInteger(n) && n >= 0 ? n : null
}

export interface ClimbParams {
  climb: string | null
  a: number | null
  b: number | null
}

export function climbParamsOf(params: Readonly<Record<string, string>>): ClimbParams {
  return {
    climb: params[CLIMB_PARAM] || null,
    a: roundParam(params[CLIMB_A_PARAM]),
    b: roundParam(params[CLIMB_B_PARAM]),
  }
}

export function climbOpenRequest(climbId: string): ViewOpenRequest['params'] {
  return { plugin: EDITOR_PLUGIN_ID, window: CLIMB_WINDOW, params: { [CLIMB_PARAM]: climbId } }
}

export function viewable(climb: HostClimb) {
  return climb.rounds.filter((round) => round.frames.length > 0)
}

export function defaultPair(climb: HostClimb, given: Pick<ClimbParams, 'a' | 'b'> = { a: null, b: null }) {
  const rounds = viewable(climb)
  const has = (n: number | null) => n !== null && rounds.some((round) => round.n === n)
  const first = rounds[0]?.n ?? null
  const last = rounds.at(-1)?.n ?? null
  const a = has(given.a) ? given.a : first
  const fallback = has(climb.recommended) && climb.recommended !== a ? climb.recommended : last
  const b = has(given.b) ? given.b : fallback
  return { a, b }
}

export interface Counts {
  critical: number
  major: number
  minor: number
}

export function countsOf(round: Pick<HostClimbRound, 'issues'>): Counts | null {
  if (!round.issues) return null
  const counts: Counts = { critical: 0, major: 0, minor: 0 }
  for (const issue of round.issues) counts[issue.severity] += 1
  return counts
}

export function countsText(counts: Counts | null) {
  if (!counts) return copyOf(climbCopy).notReviewed
  return CLIMB_SEVERITIES.map((severity) => `${copyOf(CLIMB_SEVERITY_NAMES)[severity]} ${counts[severity]}`).join(' · ')
}

export function roundOptionText(round: HostClimbRound, recommended: number | null) {
  const mark = round.n === recommended ? copyOf(climbCopy).recommended : ''
  return `${climbRoundName(round.n)}${mark}`
}

export interface FrameRow {
  label: string
  at: number
  scope: string | null
  a: HostClimbFrame | null
  b: HostClimbFrame | null
}

export function frameRows(a: HostClimbRound | null, b: HostClimbRound | null): FrameRow[] {
  const rows = new Map<string, FrameRow>()
  const add = (frame: HostClimbFrame, side: 'a' | 'b') => {
    const row = rows.get(frame.label) ?? { label: frame.label, at: frame.at, scope: frame.scope, a: null, b: null }
    row[side] = frame
    rows.set(frame.label, row)
  }
  for (const frame of a?.frames ?? []) add(frame, 'a')
  for (const frame of b?.frames ?? []) add(frame, 'b')
  return [...rows.values()].sort((x, y) => x.at - y.at || x.label.localeCompare(y.label))
}

export function rowOfIssue(rows: readonly FrameRow[], issue: Pick<HostClimbIssue, 'scope' | 'at'>): string | null {
  const scoped = issue.scope ? rows.filter((row) => row.scope === issue.scope) : []
  const pool = scoped.length ? scoped : rows
  if (!pool.length) return null
  if (issue.at === null) return pool[0]?.label ?? null
  const at = issue.at
  let best = pool[0] as FrameRow
  for (const row of pool) if (Math.abs(row.at - at) < Math.abs(best.at - at)) best = row
  return best.label
}

export function secondsText(seconds: number) {
  return copyOf(climbCopy).seconds(Number(seconds.toFixed(1)))
}

export function issuePlace(issue: Pick<HostClimbIssue, 'scope' | 'at'>) {
  const seconds = issue.at === null ? null : secondsText(issue.at)
  const parts = [issue.scope, seconds && !issue.scope?.endsWith(seconds) ? seconds : null].filter(Boolean)
  return parts.length ? parts.join(' · ') : copyOf(climbCopy).whole
}

export function climbHandoff(scope: { id: string; label: string; layer: 'panel' | 'shot' } | null) {
  const copy = copyOf(climbCopy)
  const where = scope ? (scope.layer === 'shot' ? copy.shotLabel : copy.panelLabel)(scope.label) : copy.whole
  const params: ViewComposeRequest['params'] = {
    text: copyOf(climbAgentText).handoff(scope),
    title: `${CLIMB_ACTION()} · ${where}`,
    draft: '',
  }
  return params
}
