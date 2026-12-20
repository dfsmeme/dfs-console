import { comma, copyOf, parens } from '@dfs/contracts'
import { CODEX_IMAGE_TOOL, type ThreadItem } from '../../../shared/api'
import { timelineRowsCopy } from '../copy/lib/timeline-rows'
import { DELEGATE_TOOL } from './child-threads'
import type { ApprovalEntry, ThreadState, TimelineEntry, TurnTime } from './thread-state'
import { isWorkItem } from './work-log'

type EntryRow = {
  kind: 'entry'
  key: string
  entry: TimelineEntry
  approval?: ApprovalEntry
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

export function entryTurnId(entry: TimelineEntry) {
  return entry.kind === 'approval' ? entry.request.turnId : entry.turnId
}

function isUserMessage(entry: TimelineEntry) {
  return entry.kind === 'item' && entry.item.type === 'user'
}

function isTerminalCandidate(entry: TimelineEntry) {
  return entry.kind === 'item' && entry.item.type === 'assistant' && entry.item.text.trim().length > 0
}

function isWorkStep(item: ThreadItem) {
  return isWorkItem(item) && !(item.type === 'tool' && (item.name === DELEGATE_TOOL || item.name === CODEX_IMAGE_TOOL))
}

function isFoldable(entry: TimelineEntry) {
  if (entry.kind === 'approval') return entry.resolution !== null && entry.request.kind !== 'question'
  if (entry.kind !== 'item') return false
  return isWorkStep(entry.item) || entry.item.type === 'assistant'
}

function userMessageKey(item: Extract<ThreadItem, { type: 'user' }>) {
  return item.card ? `${item.card.text}\n\n${item.text}` : item.text
}

export type TurnFold = Pick<Extract<TimelineRow, { kind: 'fold' }>, 'outcome' | 'durationMs' | 'reason'>

interface Fold {
  anchor: TimelineEntry
  entries: Set<TimelineEntry>
  terminal?: TimelineEntry
  summary: TurnFold
}

export function timelineInfo({
  entries,
  runningTurn,
  turnTimes,
}: Pick<ThreadState, 'entries' | 'runningTurn' | 'turnTimes'>) {
  const folds = new Map<string, Fold>()
  const pending: ApprovalEntry[] = []
  const byItem = new Map<string, ApprovalEntry>()
  let waitingSince: number | null = null
  let waitingFor: WaitingFor | null = null
  for (const entry of entries) {
    if (entry.kind === 'approval') {
      const { request, requestedAt, resolution } = entry
      if (request.itemId) byItem.set(request.itemId, entry)
      if (!resolution) {
        pending.push(entry)
        waitingSince = Math.min(waitingSince ?? requestedAt, requestedAt)
        if (request.kind !== 'question') waitingFor = 'approval'
        else waitingFor ??= 'answer'
      }
    }
    const turnId = entryTurnId(entry)
    if (turnId === runningTurn || isUserMessage(entry)) continue
    let fold = folds.get(turnId)
    if (!fold) {
      const time = turnTimes[turnId]
      fold = {
        anchor: entry,
        entries: new Set(),
        summary: {
          outcome: time?.outcome ?? null,
          durationMs: time?.endedAt ? Math.max(0, time.endedAt - time.startedAt) : null,
          reason: null,
        },
      }
      folds.set(turnId, fold)
    }
    if (isFoldable(entry)) fold.entries.add(entry)
    if (isTerminalCandidate(entry)) fold.terminal = entry
    if (entry.kind === 'turn' && entry.event.type === 'interrupted') fold.summary.reason = entry.event.reason
  }
  for (const [id, fold] of folds) {
    if (fold.terminal) fold.entries.delete(fold.terminal)
    if (!fold.entries.size) folds.delete(id)
  }
  return { folds, pending, byItem, waitingSince, waitingFor }
}

export function buildTimelineRows(
  state: ThreadState,
  expandedTurns: ReadonlySet<string>,
  { folds, byItem, waitingSince, waitingFor } = timelineInfo(state),
): TimelineRow[] {
  const resentTexts: string[] = []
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
      waitingSince,
      waitingFor,
    })
  }

  for (const entry of state.entries) {
    const turnId = entryTurnId(entry)
    if (turnId === state.runningTurn && !isUserMessage(entry)) placeWorking()
    const fold = folds.get(turnId)
    if (fold?.anchor === entry) {
      rows.push({
        kind: 'fold',
        key: `fold:${turnId}`,
        turnId,
        ...fold.summary,
        expanded: expandedTurns.has(turnId),
      })
    }
    if (fold?.entries.has(entry) && !expandedTurns.has(turnId)) continue
    if (
      entry.kind === 'approval' &&
      entry.resolution &&
      entry.request.itemId &&
      byItem.get(entry.request.itemId) === entry &&
      state.index[`item:${entry.request.itemId}`] !== undefined
    )
      continue
    if (entry.kind === 'turn' && entry.event.type === 'interrupted' && fold) continue
    if (entry.kind === 'item' && entry.item.type === 'user' && entry.item.steer === 'resent') {
      resentTexts.push(userMessageKey(entry.item))
      continue
    }
    const approval = entry.kind === 'item' ? byItem.get(entry.itemId) : undefined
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
  if (row.kind !== 'entry' || row.entry.kind !== 'item' || !isWorkStep(row.entry.item)) return null
  return row.entry.turnId
}

export function groupWorkRows(rows: readonly TimelineRow[], runningTurn: string | null): TimelineRow[] {
  const grouped: TimelineRow[] = []
  const lastRunningEntry =
    runningTurn === null
      ? -1
      : rows.findLastIndex((row) => row.kind === 'entry' && entryTurnId(row.entry) === runningTurn)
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
    grouped.push({
      kind: 'work',
      key: `work:${members[0]?.key}`,
      turnId,
      rows: members,
      live: turnId === runningTurn && end > lastRunningEntry,
    })
    index = end
  }
  return grouped
}
