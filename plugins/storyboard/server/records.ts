import {
  type BoardStyle,
  type InheritedStyle,
  PANEL_FIELDS,
  type PanelContent,
  type Storyboard,
  type StoryboardPanel,
} from '@dfs/contracts'
import { type Diff, diffRecords, mergedOrder, ordered, type Records, reverseFields } from '@dfs/plugin-server/records'

export interface BoardFields {
  width: number
  height: number
  style: BoardStyle
  inheritedStyle?: InheritedStyle | null
  script: string
  order: string[]
}

export type PanelFields = PanelContent

export const BOARD_KEY = 'board'
export const panelKey = (id: string) => `panel:${id}`

export type RecordKey = { kind: 'board' } | { kind: 'panel'; id: string }

export function parseKey(key: string): RecordKey {
  const [kind, id = ''] = key.split(':')
  if (kind === 'panel') return { kind, id }
  return { kind: 'board' }
}

export const ORDER_FIELDS: ReadonlySet<string> = new Set(['order'])

export function panelContent(panel: PanelContent): PanelContent {
  return Object.fromEntries(PANEL_FIELDS.map((field) => [field, panel[field]])) as PanelContent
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
  for (const panel of board.panels) records.set(panelKey(panel.id), { ...panelContent(panel) } satisfies PanelFields)
  return records
}

const UNTRACED = { version: 0, by: 'owner', at: 0 } as const

export function boardOf(records: Records, base: Storyboard): Storyboard {
  const head = (records.get(BOARD_KEY) ?? recordsOf(base).get(BOARD_KEY)) as unknown as BoardFields
  const panels: StoryboardPanel[] = []
  for (const [key, fields] of records) {
    const parsed = parseKey(key)
    if (parsed.kind === 'panel') panels.push({ id: parsed.id, ...(fields as unknown as PanelFields), ...UNTRACED })
  }
  return {
    width: head.width,
    height: head.height,
    style: head.style,
    inheritedStyle: head.inheritedStyle ?? null,
    script: head.script ?? base.script,
    panels: ordered(panels, head.order),
    ...UNTRACED,
  }
}

export function diffBoards(before: Storyboard, after: Storyboard): Diff {
  return diffRecords(recordsOf(before), recordsOf(after))
}

function presentFor(records: Records) {
  const ids = new Set<string>()
  for (const candidate of records.keys()) {
    const parsed = parseKey(candidate)
    if (parsed.kind === 'panel') ids.add(parsed.id)
  }
  return ids
}

export function reverse(current: Records, diff: Diff) {
  const { records, orders, conflicts, reused } = reverseFields(current, diff, ORDER_FIELDS)
  for (const { key, field, order } of orders) {
    const fields = records.get(key)
    if (!fields) continue
    const now = (current.get(key)?.[field] as string[] | undefined) ?? []
    records.set(key, { ...fields, [field]: mergedOrder(order, now, presentFor(records)) })
  }
  return { records, conflicts, reused }
}
