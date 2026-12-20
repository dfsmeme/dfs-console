import type { MotionContent, ShotContent, StoryboardAuthor } from '@dfs/contracts'
import { changedFields, type Fields } from '@dfs/plugin-server/records'
import type { UnreadChange, UnreadField, UnreadView } from '../shared/api.ts'
import { motionContent, shotContent } from './records.ts'

const TEXT_LIMIT = 200

export interface Traced {
  id: string
  version: number
  by: StoryboardAuthor
}

export function isUnread(item: Traced, seen: ReadonlyMap<string, number>) {
  return item.by === 'agent' && item.version > (seen.get(item.id) ?? 0)
}

function clipped(text: string) {
  return text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}…` : text
}

const SHOT_UNREAD: Record<string, UnreadField> = {
  lines: 'lines',
  startText: 'lines',
  panelId: 'lines',
  seconds: 'seconds',
  html: 'frame',
}
const MOTION_UNREAD: Record<string, UnreadField> = { text: 'text', from: 'range', to: 'range', effect: 'effect' }
const UNREAD_ORDER: readonly UnreadField[] = ['lines', 'seconds', 'frame', 'text', 'range', 'effect']

function fieldsOf(table: Record<string, UnreadField>, before: Fields, after: Fields) {
  const found = new Set(changedFields(before, after).flatMap((field) => table[field] ?? []))
  return UNREAD_ORDER.filter((field) => found.has(field))
}

function change(field: UnreadField, before: string | null, after: string | null): UnreadChange {
  return { field, before: before === null ? null : clipped(before), after: after === null ? null : clipped(after) }
}

export function shotUnread(was: ShotContent | null, now: ShotContent, lineText: (id: string) => string): UnreadView {
  if (!was) return { added: false, known: false, changes: [] }
  const before = shotContent(was)
  const after = shotContent(now)
  const text = (field: UnreadField, content: ShotContent): string | null => {
    if (field === 'lines')
      return [content.panelId, content.lines.map(lineText).join(''), content.startText].filter(Boolean).join(' · ')
    if (field === 'seconds') return content.seconds === null ? '' : String(content.seconds)
    return null
  }
  const changes = fieldsOf(SHOT_UNREAD, before as unknown as Fields, after as unknown as Fields).map((field) =>
    change(field, text(field, before), text(field, after)),
  )
  return { added: false, known: true, changes }
}

export function motionUnread(
  was: MotionContent | null,
  now: MotionContent,
  rangeText: (motion: MotionContent) => string,
  effectName: (id: string | null) => string,
): UnreadView {
  if (!was) return { added: false, known: false, changes: [] }
  const before = motionContent(was)
  const after = motionContent(now)
  const text = (field: UnreadField, content: MotionContent): string | null => {
    if (field === 'text') return content.text
    if (field === 'range') return rangeText(content)
    if (field === 'effect') return effectName(content.effect)
    return null
  }
  const changes = fieldsOf(MOTION_UNREAD, before as unknown as Fields, after as unknown as Fields).map((field) =>
    change(field, text(field, before), text(field, after)),
  )
  return { added: false, known: true, changes }
}

export const ADDED: UnreadView = { added: true, known: true, changes: [] }
