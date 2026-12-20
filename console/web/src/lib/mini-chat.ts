import { type CardPreview, type CitationSource, copyOf } from '@dfs/contracts'
import type { ThreadItem } from '../../../shared/api'
import { firstSentence } from '../../../shared/first-sentence'
import { errorTextCopy } from '../copy/lib/error-text'
import { miniChatCopy } from '../copy/lib/mini-chat'
import { pickLabel, shownCards } from './handoff'
import type { ApprovalEntry, ThreadState, TimelineEntry } from './thread-state'
import { entryTurnId, type TurnFold, timelineInfo } from './timeline-rows'
import { isWorkItem, unapprovedWork } from './work-log'

export interface MiniCard {
  source?: CitationSource
  preview?: CardPreview
  key: string
  title: string
}

export type MiniRow =
  | { kind: 'user'; key: string; text: string; cards: MiniCard[]; steer: boolean }
  | { kind: 'reply'; key: string; text: string }
  | { kind: 'tools'; key: string; count: number; unapproved: number }
  | { kind: 'card'; key: string; title: string }
  | { kind: 'approval'; key: string; entry: ApprovalEntry }
  | { kind: 'note'; key: string; tone: 'info' | 'error'; text: string }
  | { kind: 'fold'; key: string; turnId: string; fold: TurnFold; rows: MiniRow[] }

export interface MiniLine {
  row: MiniRow
  nested: boolean
}

function userRow(key: string, item: Extract<ThreadItem, { type: 'user' }>): MiniRow | null {
  const shown = shownCards(item)
  const cards: MiniCard[] = shown
    ? shown.cards.map((card) => ({
        key: card.key,
        title: card.title,
        ...(card.source ? { source: card.source } : {}),
        ...(card.preview ? { preview: card.preview } : {}),
      }))
    : item.pick
      ? [{ key: 'pick', title: pickLabel(item.pick) }]
      : item.subtasks?.length && !item.text
        ? item.subtasks.map((note, index) => ({
            key: `${note.taskId}:${index}`,
            title: copyOf(miniChatCopy).subtask(note.title),
          }))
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

function entryRow(entry: TimelineEntry, idleHistory: boolean): MiniRow | null {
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
      if (entry.event.type === 'completed') return null
      if (entry.event.type === 'retrying')
        return {
          kind: 'note',
          key: entry.key,
          tone: 'info',
          text: idleHistory ? copyOf(errorTextCopy).retryHistory(entry.event) : copyOf(miniChatCopy).retrying,
        }
      return entry.event.type === 'interrupted'
        ? { kind: 'note', key: entry.key, tone: 'info', text: copyOf(miniChatCopy).stopped }
        : { kind: 'note', key: entry.key, tone: 'error', text: copyOf(miniChatCopy).failed }
  }
}

function isStep(entry: TimelineEntry) {
  if (entry.kind === 'approval') return entry.resolution !== null
  return entry.kind === 'item' && isWorkItem(entry.item)
}

function flatRows(
  entries: Iterable<TimelineEntry>,
  idleHistory: boolean,
  byItem: ReadonlyMap<string, ApprovalEntry>,
): MiniRow[] {
  const rows: MiniRow[] = []
  let tools: Extract<MiniRow, { kind: 'tools' }> | null = null
  for (const entry of entries) {
    if (isStep(entry)) {
      if (entry.kind !== 'item' || entry.item.type === 'reasoning') continue
      const approval = byItem.get(entry.itemId)
      if (approval?.resolution === null) continue
      if (!tools) {
        tools = { kind: 'tools', key: entry.key, count: 0, unapproved: 0 }
        rows.push(tools)
      }
      if (unapprovedWork(entry.item, approval)) tools.unapproved++
      else tools.count++
      continue
    }
    const row = entryRow(entry, idleHistory)
    if (!row) continue
    tools = null
    rows.push(row)
  }
  return rows
}

export function miniRows(
  state: Pick<ThreadState, 'entries' | 'runningTurn' | 'turnTimes'>,
  idleHistory = false,
  { folds, byItem } = timelineInfo(state),
): MiniRow[] {
  const shown = new Set<string>()
  const rows: MiniRow[] = []
  let run: TimelineEntry[] = []
  for (const entry of state.entries) {
    const turnId = entryTurnId(entry)
    const fold = folds.get(turnId)
    if (fold?.entries.has(entry)) {
      if (shown.has(turnId)) continue
      shown.add(turnId)
      rows.push(...flatRows(run, idleHistory, byItem))
      run = []
      rows.push({
        kind: 'fold',
        key: `fold:${turnId}`,
        turnId,
        fold: fold.summary,
        rows: flatRows(fold.entries, idleHistory, byItem),
      })
    } else if (!(fold && entry.kind === 'turn' && entry.event.type === 'interrupted')) run.push(entry)
  }
  rows.push(...flatRows(run, idleHistory, byItem))
  return rows
}

export function miniLines(rows: readonly MiniRow[], expanded: ReadonlySet<string>): MiniLine[] {
  const lines: MiniLine[] = []
  for (const row of rows) {
    lines.push({ row, nested: false })
    if (row.kind === 'fold' && expanded.has(row.turnId))
      for (const inner of row.rows) lines.push({ row: inner, nested: true })
  }
  return lines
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
