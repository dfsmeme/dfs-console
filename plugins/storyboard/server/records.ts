import {
  type BoardStyle,
  type InheritedStyle,
  PANEL_FIELDS,
  type PanelContent,
  SHOT_FIELDS,
  type ShotContent,
  type Storyboard,
  type StoryboardBuild,
  type StoryboardPanel,
  type StoryboardShot,
} from '@dfs/contracts'
import { sameJsonValue } from '../shared/json.ts'

export interface BoardFields {
  width: number
  height: number
  style: BoardStyle
  inheritedStyle?: InheritedStyle | null
  script: string
  order: string[]
}

export type PanelFields = PanelContent & { shots: string[] }

export type ShotFields = ShotContent & { panel: string }

export interface BuildFields {
  mark: Omit<StoryboardBuild, 'shot'>
}

export type Fields = Record<string, unknown>
export type Records = Map<string, Fields>

export const BOARD_KEY = 'board'
export const panelKey = (id: string) => `panel:${id}`
export const shotKey = (id: string) => `shot:${id}`
export const buildKey = (shot: string) => `build:${shot}`

export type RecordKey =
  | { kind: 'board' }
  | { kind: 'panel'; id: string }
  | { kind: 'shot'; id: string }
  | { kind: 'build'; id: string }

export function parseKey(key: string): RecordKey {
  const [kind, id = ''] = key.split(':')
  if (kind === 'panel' || kind === 'shot' || kind === 'build') return { kind, id }
  return { kind: 'board' }
}

const ORDER_FIELDS = new Set(['order', 'shots'])

export function isOrderField(field: string) {
  return ORDER_FIELDS.has(field)
}

export function panelContent(panel: PanelContent): PanelContent {
  return Object.fromEntries(PANEL_FIELDS.map((field) => [field, panel[field]])) as PanelContent
}

export function shotContent(shot: ShotContent): ShotContent {
  return Object.fromEntries(SHOT_FIELDS.map((field) => [field, shot[field]])) as ShotContent
}

export function recordsOf(board: Storyboard): Records {
  const records: Records = new Map()
  records.set(BOARD_KEY, {
    width: board.width,
    height: board.height,
    style: board.style,
    inheritedStyle: board.inheritedStyle,
    script: board.script,
    order: board.panels.map((panel) => panel.id),
  } satisfies BoardFields)
  for (const panel of board.panels) {
    records.set(panelKey(panel.id), {
      ...panelContent(panel),
      shots: panel.shots.map((shot) => shot.id),
    } satisfies PanelFields)
    for (const shot of panel.shots)
      records.set(shotKey(shot.id), { ...shotContent(shot), panel: panel.id } satisfies ShotFields)
  }
  for (const { shot, ...mark } of board.builds) records.set(buildKey(shot), { mark } satisfies BuildFields & Fields)
  return records
}

function ordered<T extends { id: string }>(items: readonly T[], order: readonly string[]) {
  const at = new Map(order.map((id, index) => [id, index]))
  const place = (item: T) => at.get(item.id) ?? Number.POSITIVE_INFINITY
  return [...items].sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)))
}

const UNTRACED = { version: 0, by: 'owner', at: 0 } as const

export function boardOf(records: Records, base: Storyboard): Storyboard {
  const head = (records.get(BOARD_KEY) ?? recordsOf(base).get(BOARD_KEY)) as unknown as BoardFields
  const panels: StoryboardPanel[] = []
  const orders = new Map<string, string[]>()
  const shots = new Map<string, StoryboardShot[]>()
  const builds: StoryboardBuild[] = []
  for (const [key, fields] of records) {
    const parsed = parseKey(key)
    if (parsed.kind === 'panel') {
      const { shots: order, ...content } = fields as unknown as PanelFields
      orders.set(parsed.id, order ?? [])
      panels.push({ id: parsed.id, ...content, shots: [], ...UNTRACED })
    }
    if (parsed.kind === 'shot') {
      const { panel, ...content } = fields as unknown as ShotFields
      shots.set(panel, [...(shots.get(panel) ?? []), { id: parsed.id, ...content, picture: 0, ...UNTRACED }])
    }
    if (parsed.kind === 'build') builds.push({ shot: parsed.id, ...(fields as unknown as BuildFields).mark })
  }
  for (const panel of panels) panel.shots = ordered(shots.get(panel.id) ?? [], orders.get(panel.id) ?? [])
  const present = new Set(panels.flatMap((panel) => panel.shots.map((shot) => shot.id)))
  return {
    width: head.width,
    height: head.height,
    style: head.style,
    inheritedStyle: head.inheritedStyle ?? null,
    script: head.script ?? base.script,
    panels: ordered(panels, head.order),
    builds: builds.filter((build) => present.has(build.shot)),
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

export function diffBoards(before: Storyboard, after: Storyboard): Diff {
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

function presentFor(records: Records, key: string) {
  const owner = parseKey(key)
  const ids = new Set<string>()
  for (const [candidate, fields] of records) {
    const parsed = parseKey(candidate)
    if (owner.kind === 'board' && parsed.kind === 'panel') ids.add(parsed.id)
    if (owner.kind === 'panel' && parsed.kind === 'shot' && fields.panel === owner.id) ids.add(parsed.id)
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
  for (const { key, field, order } of orders) {
    const fields = records.get(key)
    if (!fields) continue
    const now = (current.get(key)?.[field] as string[] | undefined) ?? []
    records.set(key, { ...fields, [field]: mergedOrder(order, now, presentFor(records, key)) })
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
