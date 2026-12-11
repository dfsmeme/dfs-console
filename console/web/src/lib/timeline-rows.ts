import { comma, copyOf, parens } from '@dfs/contracts'
import type { ThreadItem } from '../../../shared/api'
import { timelineRowsCopy } from '../copy/lib/timeline-rows'
import { delegatedTask } from './child-threads'
import type { ThreadState, TimelineEntry, TurnTime } from './thread-state'
import { isWorkItem } from './work-log'

export type ApprovalTimelineEntry = Extract<TimelineEntry, { kind: 'approval' }>

export type EntryRow = {
  kind: 'entry'
  key: string
  entry: TimelineEntry
  folded: boolean
  approval?: ApprovalTimelineEntry
  resent?: true
}

export type TimelineRow =
  | EntryRow
  | { kind: 'work'; key: string; turnId: string; rows: EntryRow[]; live: boolean }
  | {
      kind: 'fold'
      key: string
      turnId: string
      outcome: TurnTime['outcome'] | null
      durationMs: number | null
      reason: string | null
      expanded: boolean
    }
  | {
      kind: 'working'
      key: string
      turnId: string
      startedAt: number | null
      waitingSince: number | null
      waitingFor: WaitingFor | null
    }

export type WaitingFor = 'approval' | 'answer'

const WORK_ITEM_TYPES = new Set(['command', 'file_change', 'file_read', 'tool', 'reasoning'])

export function entryTurnId(entry: TimelineEntry) {
  return entry.kind === 'approval' ? entry.request.turnId : entry.turnId
}

function isUserMessage(entry: TimelineEntry) {
  return entry.kind === 'item' && entry.item.type === 'user'
}

function isTerminalCandidate(entry: TimelineEntry) {
  return entry.kind === 'item' && entry.item.type === 'assistant' && entry.item.text.trim().length > 0
}

function isFoldable(entry: TimelineEntry, terminal: TimelineEntry | undefined) {
  if (entry === terminal) return false
  if (entry.kind === 'item' && delegatedTask(entry.item)) return false
  if (entry.kind === 'approval') return entry.resolution !== null && entry.request.kind !== 'question'
  if (entry.kind !== 'item') return false
  return WORK_ITEM_TYPES.has(entry.item.type) || entry.item.type === 'assistant'
}

export function groupByTurn(entries: readonly TimelineEntry[]) {
  const turns = new Map<string, TimelineEntry[]>()
  for (const entry of entries) {
    const turnId = entryTurnId(entry)
    const list = turns.get(turnId)
    if (list) list.push(entry)
    else turns.set(turnId, [entry])
  }
  return turns
}

export function foldedEntries(turnEntries: readonly TimelineEntry[]) {
  const terminal = turnEntries.findLast(isTerminalCandidate)
  return new Set(turnEntries.filter((entry) => isFoldable(entry, terminal)))
}

function linkedApprovals(entries: TimelineEntry[]) {
  const items = new Set(entries.flatMap((entry) => (entry.kind === 'item' ? [entry.itemId] : [])))
  const byItem = new Map<string, ApprovalTimelineEntry>()
  for (const entry of entries) {
    if (entry.kind !== 'approval' || !entry.request.itemId || !items.has(entry.request.itemId)) continue
    byItem.set(entry.request.itemId, entry)
  }
  return byItem
}

function isResentSteer(entry: TimelineEntry) {
  return entry.kind === 'item' && entry.item.type === 'user' && entry.item.steer === 'resent'
}

function userMessageKey(item: Extract<ThreadItem, { type: 'user' }>) {
  return item.card ? `${item.card.text}\n\n${item.text}` : item.text
}

function waitingSince(entries: TimelineEntry[]) {
  let since: number | null = null
  for (const entry of entries) {
    if (entry.kind !== 'approval' || entry.resolution) continue
    since = since === null ? entry.requestedAt : Math.min(since, entry.requestedAt)
  }
  return since
}

function waitingFor(entries: TimelineEntry[]): WaitingFor | null {
  let found: WaitingFor | null = null
  for (const entry of entries) {
    if (entry.kind !== 'approval' || entry.resolution) continue
    if (entry.request.kind !== 'question') return 'approval'
    found = 'answer'
  }
  return found
}

function stopOf(turnEntries: readonly TimelineEntry[]) {
  for (const entry of turnEntries) {
    if (entry.kind === 'turn' && entry.event.type === 'interrupted') return entry.event
  }
  return null
}

export type TurnFold = Pick<Extract<TimelineRow, { kind: 'fold' }>, 'outcome' | 'durationMs' | 'reason'>

export function turnFold(
  turnTimes: ThreadState['turnTimes'],
  turnId: string,
  turnEntries: readonly TimelineEntry[],
): TurnFold {
  const time = turnTimes[turnId]
  return {
    outcome: time?.outcome ?? null,
    durationMs: time?.endedAt ? Math.max(0, time.endedAt - time.startedAt) : null,
    reason: stopOf(turnEntries)?.reason ?? null,
  }
}

export function buildTimelineRows(state: ThreadState, expandedTurns: ReadonlySet<string>): TimelineRow[] {
  const turns = groupByTurn(state.entries)
  const approvals = linkedApprovals(state.entries)
  const mergedApprovals = new Set([...approvals.values()].filter((entry) => entry.resolution !== null))
  const resentTexts: string[] = []
  const folds = new Map<string, Set<TimelineEntry>>()
  const foldAnchors = new Map<TimelineEntry, string>()
  for (const [turnId, turnEntries] of turns) {
    if (turnId === state.runningTurn) continue
    const folded = foldedEntries(turnEntries)
    if (!folded.size) continue
    folds.set(turnId, folded)
    const anchor = turnEntries.find((entry) => !isUserMessage(entry))
    if (anchor) foldAnchors.set(anchor, turnId)
  }

  const rows: TimelineRow[] = []
  let workingPlaced = false
  const placeWorking = () => {
    if (workingPlaced || !state.runningTurn) return
    workingPlaced = true
    const time = state.turnTimes[state.runningTurn]
    rows.push({
      kind: 'working',
      key: `working:${state.runningTurn}`,
      turnId: state.runningTurn,
      startedAt: time?.startedAt ?? null,
      waitingSince: waitingSince(state.entries),
      waitingFor: waitingFor(state.entries),
    })
  }

  for (const entry of state.entries) {
    const turnId = entryTurnId(entry)
    if (turnId === state.runningTurn && !isUserMessage(entry)) placeWorking()
    const folded = folds.get(turnId)?.has(entry) ?? false
    if (foldAnchors.has(entry)) {
      rows.push({
        kind: 'fold',
        key: `fold:${turnId}`,
        turnId,
        ...turnFold(state.turnTimes, turnId, turns.get(turnId) ?? []),
        expanded: expandedTurns.has(turnId),
      })
    }
    if (folded && !expandedTurns.has(turnId)) continue
    if (entry.kind === 'approval' && mergedApprovals.has(entry)) continue
    if (entry.kind === 'turn' && entry.event.type === 'interrupted' && folds.has(turnId)) continue
    if (entry.kind === 'item' && entry.item.type === 'user' && isResentSteer(entry)) {
      resentTexts.push(userMessageKey(entry.item))
      continue
    }
    const approval = entry.kind === 'item' ? approvals.get(entry.itemId) : undefined
    if (approval && approval.resolution === null) continue
    const resentAt =
      entry.kind === 'item' && entry.item.type === 'user' && !entry.item.steer
        ? resentTexts.indexOf(userMessageKey(entry.item))
        : -1
    if (resentAt >= 0) resentTexts.splice(resentAt, 1)
    rows.push({
      kind: 'entry',
      key: entry.key,
      entry,
      folded,
      ...(approval ? { approval } : {}),
      ...(resentAt >= 0 ? { resent: true as const } : {}),
    })
  }
  placeWorking()
  return rows
}

export function formatDuration(ms: number) {
  const totalSeconds = Math.floor(ms / 1000)
  if (totalSeconds < 1) return copyOf(timelineRowsCopy).underSecond
  if (totalSeconds < 60) return copyOf(timelineRowsCopy).seconds(totalSeconds)
  const totalMinutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (totalMinutes < 60)
    return seconds
      ? copyOf(timelineRowsCopy).minSec(totalMinutes, seconds)
      : copyOf(timelineRowsCopy).minutes(totalMinutes)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return minutes ? copyOf(timelineRowsCopy).hourMin(hours, minutes) : copyOf(timelineRowsCopy).hours(hours)
}

export const STOPPED_KEPT = (): string => copyOf(timelineRowsCopy).stoppedKept

export function stoppedLabel(details: (string | null)[]) {
  const shown = details.filter(Boolean)
  return copyOf(timelineRowsCopy).stopped(shown.length ? parens(shown.join(comma())) : '', STOPPED_KEPT())
}

export function foldLabel(row: TurnFold) {
  const duration = row.durationMs === null ? null : formatDuration(row.durationMs)
  if (row.outcome === 'interrupted') return stoppedLabel([duration, row.reason])
  return duration ? copyOf(timelineRowsCopy).took(duration) : copyOf(timelineRowsCopy).workLog
}

function workTurn(row: TimelineRow) {
  if (row.kind !== 'entry' || row.entry.kind !== 'item' || !isWorkItem(row.entry.item)) return null
  if (delegatedTask(row.entry.item)) return null
  return row.entry.turnId
}

export function groupWorkRows(rows: readonly TimelineRow[], runningTurn: string | null): TimelineRow[] {
  const grouped: TimelineRow[] = []
  let index = 0
  while (index < rows.length) {
    const row = rows[index] as TimelineRow
    const turnId = workTurn(row)
    let end = index + 1
    while (turnId !== null && end < rows.length && workTurn(rows[end] as TimelineRow) === turnId) end++
    if (turnId === null || end - index < 2) {
      grouped.push(row)
      index = end
      continue
    }
    const members = rows.slice(index, end) as EntryRow[]
    const laterInTurn = rows.slice(end).some((later) => later.kind === 'entry' && entryTurnId(later.entry) === turnId)
    grouped.push({
      kind: 'work',
      key: `work:${members[0]?.key}`,
      turnId,
      rows: members,
      live: turnId === runningTurn && !laterInTurn,
    })
    index = end
  }
  return grouped
}
