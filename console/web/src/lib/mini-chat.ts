import { copyOf } from '@dfs/contracts'
import type { ThreadItem } from '../../../shared/api'
import { firstSentence } from '../../../shared/first-sentence'
import { miniChatCopy } from '../copy/lib/mini-chat'
import { pickLabel, shownCards } from './handoff'
import type { ThreadState, TimelineEntry } from './thread-state'
import { isWorkItem } from './work-log'

export type MiniApproval = Extract<TimelineEntry, { kind: 'approval' }>

export interface MiniCard {
  key: string
  title: string
}

export type MiniRow =
  | { kind: 'user'; key: string; text: string; cards: MiniCard[]; steer: boolean }
  | { kind: 'reply'; key: string; text: string }
  | { kind: 'tools'; key: string; count: number }
  | { kind: 'card'; key: string; title: string }
  | { kind: 'approval'; key: string; entry: MiniApproval }
  | { kind: 'note'; key: string; tone: 'info' | 'error'; text: string }

export const MINI_PAGE = 30

function userRow(key: string, item: Extract<ThreadItem, { type: 'user' }>): MiniRow | null {
  const shown = shownCards(item)
  const cards: MiniCard[] = shown
    ? shown.cards.map((card) => ({ key: card.key, title: card.title }))
    : item.pick
      ? [{ key: 'pick', title: pickLabel(item.pick) }]
      : item.subtasks?.length && !item.text
        ? item.subtasks.map((note) => ({ key: note.taskId, title: copyOf(miniChatCopy).subtask(note.title) }))
        : []
  const text = shown ? shown.words : item.text
  if (!text.trim() && !cards.length) return null
  return { kind: 'user', key, text, cards, steer: Boolean(item.steer) }
}

function itemRow(entry: Extract<TimelineEntry, { kind: 'item' }>): MiniRow | null {
  const { item, key } = entry
  switch (item.type) {
    case 'user':
      return userRow(key, item)
    case 'assistant':
      return item.text.trim() ? { kind: 'reply', key, text: item.text } : null
    case 'card':
      return { kind: 'card', key, title: item.title }
    case 'plan':
      return { kind: 'card', key, title: copyOf(miniChatCopy).plan }
    case 'notice':
      return { kind: 'note', key, tone: item.tone === 'error' ? 'error' : 'info', text: item.text }
    default:
      return null
  }
}

function entryRow(entry: TimelineEntry): MiniRow | null {
  switch (entry.kind) {
    case 'item':
      return itemRow(entry)
    case 'approval':
      return entry.resolution ? null : { kind: 'approval', key: entry.key, entry }
    case 'changes':
      return entry.files.length
        ? { kind: 'card', key: entry.key, title: copyOf(miniChatCopy).filesChanged(entry.files.length) }
        : null
    case 'undone':
      return { kind: 'note', key: entry.key, tone: 'info', text: copyOf(miniChatCopy).undone }
    case 'turn':
      return entry.event.type === 'interrupted'
        ? { kind: 'note', key: entry.key, tone: 'info', text: copyOf(miniChatCopy).stopped }
        : { kind: 'note', key: entry.key, tone: 'error', text: copyOf(miniChatCopy).failed }
  }
}

function isStep(entry: TimelineEntry) {
  if (entry.kind === 'approval') return entry.resolution !== null
  return entry.kind === 'item' && isWorkItem(entry.item)
}

function countsAsTool(entry: TimelineEntry) {
  return entry.kind === 'item' && isWorkItem(entry.item) && entry.item.type !== 'reasoning'
}

export function miniRows(entries: readonly TimelineEntry[]): MiniRow[] {
  const rows: MiniRow[] = []
  let tools: Extract<MiniRow, { kind: 'tools' }> | null = null
  for (const entry of entries) {
    if (isStep(entry)) {
      if (!countsAsTool(entry)) continue
      if (tools) tools.count += 1
      else {
        tools = { kind: 'tools', key: entry.key, count: 1 }
        rows.push(tools)
      }
      continue
    }
    const row = entryRow(entry)
    if (!row) continue
    tools = null
    rows.push(row)
  }
  return rows
}

export function shownMiniRows(rows: readonly MiniRow[], limit: number) {
  return rows.slice(Math.max(0, rows.length - limit))
}

export function lastReplyLead(state: ThreadState) {
  for (let index = state.entries.length - 1; index >= 0; index -= 1) {
    const entry = state.entries[index]
    if (entry?.kind === 'item' && entry.item.type === 'assistant' && entry.item.text.trim())
      return firstSentence(entry.item.text)
  }
  return null
}

export function miniAnchor(rows: readonly MiniRow[], from: number, present: (key: string) => boolean) {
  for (let index = Math.min(from, rows.length - 1); index >= 0; index -= 1) {
    const row = rows[index]
    if (row && present(row.key)) return row.key
  }
  return null
}
