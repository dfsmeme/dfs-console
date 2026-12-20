import type { PanelContent, StoryboardAuthor, StoryboardMaterial } from '@dfs/contracts'
import { changedFields, type Fields } from '@dfs/plugin-server/records'
import type { UnreadChange, UnreadField, UnreadView } from '../shared/api.ts'
import { panelContent } from './records.ts'

const TEXT_LIMIT = 200
const LIST_JOIN = ' · '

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

function voiceText(content: PanelContent) {
  return content.lines.map((line) => line.text).join('\n')
}

export type NameOf = (material: StoryboardMaterial) => string

export function materialName(material: StoryboardMaterial, assetName: (id: string) => string) {
  if (material.ref?.kind === 'asset') return assetName(material.ref.assetId)
  if (material.ref?.kind === 'file') return material.ref.path
  return material.what
}

const PANEL_UNREAD: Record<string, UnreadField> = {
  name: 'name',
  lines: 'voice',
  visual: 'visual',
  materials: 'materials',
  notes: 'notes',
}

const UNREAD_ORDER: readonly UnreadField[] = ['name', 'voice', 'visual', 'materials', 'notes']

function fieldsOf(table: Record<string, UnreadField>, before: Fields, after: Fields) {
  const found = new Set(changedFields(before, after).flatMap((field) => table[field] ?? []))
  return UNREAD_ORDER.filter((field) => found.has(field))
}

function change(field: UnreadField, before: string | null, after: string | null): UnreadChange {
  return { field, before: before === null ? null : clipped(before), after: after === null ? null : clipped(after) }
}

export function panelUnread(was: PanelContent | null, now: PanelContent, nameOf: NameOf): UnreadView {
  if (!was) return { added: false, known: false, changes: [] }
  const before = panelContent(was)
  const after = panelContent(now)
  const text = (field: UnreadField, content: PanelContent): string | null => {
    if (field === 'voice') return voiceText(content)
    if (field === 'materials') return content.materials.map(nameOf).join(LIST_JOIN)
    if (field === 'name' || field === 'visual' || field === 'notes') return content[field]
    return null
  }
  const changes = fieldsOf(PANEL_UNREAD, before as unknown as Fields, after as unknown as Fields).map((field) =>
    change(field, text(field, before), text(field, after)),
  )
  return { added: false, known: true, changes }
}

export const ADDED: UnreadView = { added: true, known: true, changes: [] }
