import {
  MOTION_FIELDS,
  type Motion,
  type MotionContent,
  SHOT_FIELDS,
  type Shot,
  type ShotContent,
  type ShotList,
} from '@dfs/contracts'
import { type Diff, diffRecords, mergedOrder, ordered, type Records, reverseFields } from '@dfs/plugin-server/records'

export interface ListFields {
  order: string[]
  motions: string[]
}

export const LIST_KEY = 'list'
export const shotKey = (id: string) => `shot:${id}`
export const motionKey = (id: string) => `motion:${id}`

export type RecordKey = { kind: 'list' } | { kind: 'shot'; id: string } | { kind: 'motion'; id: string }

export function parseKey(key: string): RecordKey {
  const [kind, id = ''] = key.split(':')
  if (kind === 'shot' || kind === 'motion') return { kind, id }
  return { kind: 'list' }
}

export const ORDER_FIELDS: ReadonlySet<string> = new Set(['order', 'motions'])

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

export function diffLists(before: ShotList, after: ShotList): Diff {
  return diffRecords(recordsOf(before), recordsOf(after))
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

export function reverse(current: Records, diff: Diff) {
  const { records, orders, conflicts, reused } = reverseFields(current, diff, ORDER_FIELDS)
  for (const field of ORDER_FIELDS) {
    const wanted = orders.find((entry) => entry.field === field)
    const fields = records.get(LIST_KEY)
    if (!fields) continue
    const now = (current.get(LIST_KEY)?.[field] as string[] | undefined) ?? []
    records.set(LIST_KEY, { ...fields, [field]: mergedOrder(wanted?.order ?? now, now, presentFor(records, field)) })
  }
  return { records, conflicts, reused }
}
