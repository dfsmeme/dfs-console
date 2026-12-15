import {
  MOTION_FIELDS,
  type Motion,
  type MotionContent,
  SHOT_FIELDS,
  type Shot,
  type ShotContent,
  type ShotList,
} from '@dfs/contracts'
import { sameJsonValue } from '../shared/json.ts'

export interface ListFields {
  order: string[]
  motions: string[]
}

export type Fields = Record<string, unknown>
export type Records = Map<string, Fields>

export const LIST_KEY = 'list'
export const shotKey = (id: string) => `shot:${id}`
export const motionKey = (id: string) => `motion:${id}`

export type RecordKey = { kind: 'list' } | { kind: 'shot'; id: string } | { kind: 'motion'; id: string }

export function parseKey(key: string): RecordKey {
  const [kind, id = ''] = key.split(':')
  if (kind === 'shot' || kind === 'motion') return { kind, id }
  return { kind: 'list' }
}

const ORDER_FIELDS = new Set(['order', 'motions'])

export function isOrderField(field: string) {
  return ORDER_FIELDS.has(field)
}

export function shotContent(shot: ShotContent): ShotContent {
  return Object.fromEntries(
    SHOT_FIELDS.filter((field) => shot[field] !== undefined).map((field) => [field, shot[field]]),
  ) as ShotContent
}

export function motionContent(motion: MotionContent): MotionContent {
  return Object.fromEntries(MOTION_FIELDS.map((field) => [field, motion[field]])) as MotionContent
}

export function recordsOf(list: ShotList): Records {
  const records: Records = new Map()
  records.set(LIST_KEY, {
    order: list.shots.map((shot) => shot.id),
    motions: list.motions.map((motion) => motion.id),
  } satisfies ListFields)
  for (const shot of list.shots) records.set(shotKey(shot.id), { ...shotContent(shot) })
  for (const motion of list.motions) records.set(motionKey(motion.id), { ...motionContent(motion) })
  return records
}

function ordered<T extends { id: string }>(items: readonly T[], order: readonly string[]) {
  const at = new Map(order.map((id, index) => [id, index]))
  const place = (item: T) => at.get(item.id) ?? Number.POSITIVE_INFINITY
  return [...items].sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)))
}

const UNTRACED = { version: 0, by: 'owner', at: 0 } as const

export function listOf(records: Records): ShotList {
  const head = (records.get(LIST_KEY) ?? { order: [], motions: [] }) as unknown as ListFields
  const shots: Shot[] = []
  const motions: Motion[] = []
  for (const [key, fields] of records) {
    const parsed = parseKey(key)
    if (parsed.kind === 'shot') shots.push({ id: parsed.id, ...(fields as unknown as ShotContent), ...UNTRACED })
    if (parsed.kind === 'motion') motions.push({ id: parsed.id, ...(fields as unknown as MotionContent), ...UNTRACED })
  }
  return {
    shots: ordered(shots, head.order),
    motions: ordered(motions, head.motions ?? []),
    ...UNTRACED,
  }
}

export interface RecordDiff {
  before: Fields | null
  after: Fields | null
}

export type Diff = Record<string, RecordDiff>

export function diffRecords(before: Records, after: Records): Diff {
  const diff: Diff = {}
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(key) ?? null
    const now = after.get(key) ?? null
    if (!sameJsonValue(was, now)) diff[key] = { before: was, after: now }
  }
  return diff
}

export function diffLists(before: ShotList, after: ShotList): Diff {
  return diffRecords(recordsOf(before), recordsOf(after))
}

export function isEmptyDiff(diff: Diff) {
  return Object.keys(diff).length === 0
}

export function changedFields(before: Fields, after: Fields) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (field) => !sameJsonValue(before[field], after[field]),
  )
}

export function mergedOrder(wanted: readonly string[], current: readonly string[], present: ReadonlySet<string>) {
  const order = wanted.filter((id) => present.has(id))
  const placed = new Set(order)
  current.forEach((id, index) => {
    if (placed.has(id) || !present.has(id)) return
    let at = 0
    for (let back = index - 1; back >= 0; back--) {
      const found = order.indexOf(current[back] as string)
      if (found >= 0) {
        at = found + 1
        break
      }
    }
    order.splice(at, 0, id)
    placed.add(id)
  })
  return order
}

export interface Reversal {
  records: Records
  touched: string[]
  conflicts: string[]
  reused: string[]
}

function presentFor(records: Records, field: string) {
  const kind = field === 'order' ? 'shot' : 'motion'
  const ids = new Set<string>()
  for (const key of records.keys()) {
    const parsed = parseKey(key)
    if (parsed.kind === kind) ids.add(parsed.id)
  }
  return ids
}

export function reverse(current: Records, diff: Diff): Reversal {
  const records: Records = new Map(current)
  const conflicts = new Set<string>()
  const reused: string[] = []
  const orders: { key: string; field: string; order: string[] }[] = []
  for (const [key, { before, after }] of Object.entries(diff)) {
    const now = current.get(key) ?? null
    if (!before && after) {
      if (!now) continue
      if (changedFields(after, now).length) conflicts.add(key)
      records.delete(key)
    } else if (before && !after) {
      if (now) reused.push(key)
      else records.set(key, before)
    } else if (before && after) {
      if (!now) {
        conflicts.add(key)
        records.set(key, before)
        continue
      }
      const next: Fields = { ...now }
      for (const field of changedFields(before, after)) {
        if (isOrderField(field)) {
          orders.push({ key, field, order: before[field] as string[] })
          continue
        }
        if (!sameJsonValue(now[field], after[field])) conflicts.add(key)
        next[field] = before[field]
      }
      records.set(key, next)
    }
  }
  for (const field of ORDER_FIELDS) {
    const wanted = orders.find((entry) => entry.field === field)
    const fields = records.get(LIST_KEY)
    if (!fields) continue
    const now = (current.get(LIST_KEY)?.[field] as string[] | undefined) ?? []
    records.set(LIST_KEY, { ...fields, [field]: mergedOrder(wanted?.order ?? now, now, presentFor(records, field)) })
  }
  return { records, touched: Object.keys(diff), conflicts: [...conflicts], reused }
}

export function mergeDiff(earlier: Diff, later: Diff): { diff: Diff; interleaved: string[] } {
  const merged: Diff = { ...earlier }
  const interleaved: string[] = []
  for (const [key, next] of Object.entries(later)) {
    const first = earlier[key]
    if (!first) {
      merged[key] = next
      continue
    }
    if (!first.after || !next.before || !first.before || !next.after) {
      if (!sameJsonValue(first.after, next.before)) interleaved.push(key)
      merged[key] = { before: first.before, after: next.after }
      continue
    }
    const before: Fields = { ...first.before }
    const after: Fields = { ...first.after }
    for (const field of changedFields(next.before, next.after)) {
      const untouched = sameJsonValue(first.before[field], first.after[field])
      if (untouched) before[field] = next.before[field]
      else if (!isOrderField(field) && !sameJsonValue(first.after[field], next.before[field])) interleaved.push(key)
      after[field] = next.after[field]
    }
    merged[key] = { before, after }
  }
  for (const [key, { before, after }] of Object.entries(merged)) if (sameJsonValue(before, after)) delete merged[key]
  return { diff: merged, interleaved }
}
