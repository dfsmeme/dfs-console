import type { RelayBlock, ShotListState, ShotView } from '../../../shared/api'
import type { TimedShot } from '../../../shared/timeline'
import { panelSpans } from '../../../shared/timeline'

const MINUTE = 60

export interface RhythmCell {
  entry: TimedShot<ShotView>
  opens: boolean
  cuts: number[]
  same: boolean
}

export interface Rhythm {
  from: number
  to: number
  cells: RhythmCell[]
  average: number
  estimated: boolean
  rough: boolean
}

export interface Seat {
  panel: string
  at: number
  total: number
}

export type Joint =
  | { kind: 'first' }
  | { kind: 'sameLine' }
  | { kind: 'linked'; names: RelayBlock['name'][] }
  | { kind: 'unrelayed' }
  | { kind: 'open' }

type Placed = Pick<ShotView, 'id' | 'panels'>

export function seatsOf(shots: readonly Placed[], shot: Placed): Seat[] {
  return shot.panels.map((panel) => {
    const mates = shots.filter((other) => other.panels.includes(panel))
    return { panel, at: mates.findIndex((other) => other.id === shot.id) + 1, total: mates.length }
  })
}

export function jointsOf(state: Pick<ShotListState, 'shots' | 'seams' | 'relayProblem'>, at: number): Joint[] {
  const shot = state.shots[at]
  const before = state.shots[at - 1]
  if (!shot) return []
  if (!before) return [{ kind: 'first' }]
  const joints: Joint[] = []
  if (shot.lines[0] && before.lines.at(-1) === shot.lines[0]) joints.push({ kind: 'sameLine' })
  const seam = state.seams.find((candidate) => candidate.after === before.id)
  if (!seam) return joints
  if (state.relayProblem === null && seam.relay.kind === 'linked')
    joints.push({ kind: 'linked', names: [...seam.relay.names] })
  if (!seam.motions.length) joints.push({ kind: 'open' })
  else if (state.relayProblem === null && seam.relay.kind === 'unrelayed') joints.push({ kind: 'unrelayed' })
  return joints
}

function materialKey(shot: Pick<ShotView, 'refs'>) {
  return [...new Set(shot.refs.map((ref) => ref.ref))].sort().join('\n')
}

export function sameMaterial<S extends Pick<ShotView, 'id' | 'refs'>>(shots: readonly S[], shot: S): S[] {
  const key = materialKey(shot)
  if (!key) return []
  const same = shots.filter((other) => materialKey(other) === key)
  return same.length > 1 ? same : []
}

export function nextOf(ids: readonly string[], id: string) {
  return ids[(ids.indexOf(id) + 1) % ids.length] ?? null
}

export function rhythmOf(
  shots: readonly TimedShot<ShotView>[],
  total: number,
  current: TimedShot<ShotView>,
  same: ReadonlySet<string>,
): Rhythm {
  const from = Math.floor(current.start / MINUTE) * MINUTE
  const mine = shots.filter((entry) => entry.start >= from && entry.start < from + MINUTE)
  const cells = mine.map((entry): RhythmCell => {
    const before = shots[entry.at - 1]?.shot.panels.at(-1)
    const first = entry.shot.panels[0]
    return {
      entry,
      opens: first !== undefined && first !== before,
      cuts: panelSpans(entry)
        .slice(1)
        .map((span) => (span.start - entry.start) / entry.seconds),
      same: same.has(entry.shot.id),
    }
  })
  const seconds = mine.reduce((sum, entry) => sum + entry.seconds, 0)
  return {
    from,
    to: Math.min(from + MINUTE, Math.max(total, from)),
    cells,
    average: mine.length ? Math.round((seconds / mine.length) * 10) / 10 : 0,
    estimated: mine.some((entry) => entry.estimated),
    rough: current.roughStart,
  }
}
