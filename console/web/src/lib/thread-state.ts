import { useEffect, useMemo, useRef, useState } from 'react'
import type {
  ApprovalDecision,
  ApprovalEvent,
  PluginTurnChange,
  PluginTurnUndone,
  QuestionAnswer,
  ThreadEvent,
  ThreadItem,
  ThreadStopTarget,
  ThreadStreamMessage,
  ThreadSummary,
  TurnEvent,
  TurnFile,
} from '../../../shared/api'
import { threadEventsPath } from '../../../shared/event-stream'
import { openConsoleSocket } from './console-socket'
import { historyStopTarget, observedTurn, rememberTurn, summaryTurnSeq } from './thread-stops'
import { forgetThread, listedThread } from './threads'
import { openWhileShown } from './while-shown'

export type PendingApproval = Extract<ApprovalEvent, { state: 'pending' }>

export type TimelineEntry =
  | { key: string; kind: 'item'; at?: number; itemId: string; turnId: string; item: ThreadItem }
  | {
      key: string
      kind: 'approval'
      approvalId: string
      request: PendingApproval
      requestedAt: number
      resolution: {
        decision: ApprovalDecision | 'expired'
        feedback: string | null
        answers?: QuestionAnswer[]
      } | null
    }
  | { key: string; kind: 'turn'; turnId: string; seq: number; at: number; event: TurnRow }
  | {
      key: string
      kind: 'changes'
      turnId: string
      files: TurnFile[]
      ownerEdits: string[]
      uncertain: string[]
      plugins: PluginTurnChange[]
      undone: boolean
      kept: string[]
    }
  | { key: string; kind: 'undone'; turnId: string; paths: string[]; kept: string[]; plugins: PluginTurnUndone[] }

export type ApprovalEntry = Extract<TimelineEntry, { kind: 'approval' }>

export type TurnEntry = Extract<TimelineEntry, { kind: 'turn' }>

export type TurnRow = Extract<TurnEvent, { type: 'interrupted' | 'failed' | 'retrying' | 'completed' }>

export interface ThreadState {
  entries: TimelineEntry[]
  index: Record<string, number>
  runningTurn: string | null
  turnSeq: number
  lastSeq: number
  receipts: Record<string, number>
  turns: string[]
  undone: Record<string, string[]>
  turnTimes: Record<string, TurnTime>
}

export interface TurnTime {
  startedAt: number
  endedAt: number | null
  outcome: 'running' | 'completed' | 'interrupted' | 'failed'
}

export const EMPTY_THREAD: ThreadState = {
  entries: [],
  index: {},
  runningTurn: null,
  turnSeq: 0,
  lastSeq: 0,
  receipts: {},
  turns: [],
  undone: {},
  turnTimes: {},
}

export function approvalKey(approvalId: string) {
  return `approval:${approvalId}`
}

export function isPendingApproval(thread: ThreadState | null, approvalId: string) {
  if (!thread) return false
  const entry = thread.entries[thread.index[approvalKey(approvalId)]]
  return entry?.kind === 'approval' && !entry.resolution
}

export function changesKey(turnId: string) {
  return `changes:${turnId}`
}

export function receiptKey(threadId: string, taskId: string) {
  return JSON.stringify([threadId, taskId])
}

type DraftCollection = 'entries' | 'index' | 'turns' | 'undone' | 'turnTimes' | 'receipts'

class ThreadDraft {
  readonly state: ThreadState
  readonly #owned = new Set<DraftCollection>()

  constructor(state: ThreadState) {
    this.state = { ...state }
  }

  #own<K extends DraftCollection>(key: K): ThreadState[K] {
    if (!this.#owned.has(key)) {
      const value = this.state[key]
      this.state[key] = (Array.isArray(value) ? value.slice() : { ...value }) as ThreadState[K]
      this.#owned.add(key)
    }
    return this.state[key]
  }

  entry(key: string) {
    const position = this.state.index[key]
    return position === undefined ? undefined : this.state.entries[position]
  }

  last(entry: TimelineEntry) {
    const position = this.state.index[entry.key]
    if (position === undefined || position === this.state.entries.length - 1) {
      this.upsert(entry)
      return
    }
    const entries = this.#own('entries')
    const index = this.#own('index')
    entries.splice(position, 1)
    entries.push(entry)
    for (let i = position; i < entries.length; i++) index[entries[i].key] = i
  }

  upsert(entry: TimelineEntry) {
    const position = this.state.index[entry.key]
    const entries = this.#own('entries')
    if (position !== undefined) {
      entries[position] = entry
      return
    }
    this.#own('index')[entry.key] = entries.length
    entries.push(entry)
  }

  apply(event: ThreadEvent) {
    if (event.kind === 'item') {
      if (event.data.type === 'user' && event.data.subtasks) {
        for (const note of event.data.subtasks) {
          if (!note.resultSeq || note.status === 'question' || note.status === 'running') continue
          const key = receiptKey(note.threadId, note.taskId)
          if (note.resultSeq > (this.state.receipts[key] ?? 0)) this.#own('receipts')[key] = note.resultSeq
        }
      }
      this.upsert({
        key: `item:${event.itemId}`,
        kind: 'item',
        at: event.at,
        itemId: event.itemId,
        turnId: event.turnId,
        item: event.data,
      })
      return
    }
    if (event.kind === 'approval') {
      const key = approvalKey(event.itemId)
      if (event.data.state === 'pending') {
        this.upsert({
          key,
          kind: 'approval',
          approvalId: event.itemId,
          request: event.data,
          requestedAt: event.at,
          resolution: null,
        })
        return
      }
      const existing = this.entry(key)
      if (existing?.kind !== 'approval') return
      const resolution = {
        decision: event.data.decision,
        feedback: event.data.feedback,
        ...(event.data.answers ? { answers: event.data.answers } : {}),
      }
      this.upsert({ ...existing, resolution })
      return
    }
    const turn = event.data
    if (turn.type === 'started') {
      this.state.runningTurn = event.turnId
      this.state.turnSeq = event.seq
      this.#own('turns').push(event.turnId)
      this.#own('turnTimes')[event.turnId] = { startedAt: event.at, endedAt: null, outcome: 'running' }
      return
    }
    if (turn.type === 'changes') {
      const kept = this.state.undone[event.turnId]
      this.upsert({
        key: changesKey(event.turnId),
        kind: 'changes',
        turnId: event.turnId,
        files: turn.files,
        ownerEdits: turn.ownerEdits,
        uncertain: turn.uncertain ?? [],
        plugins: turn.plugins ?? [],
        undone: Boolean(kept),
        kept: kept ?? [],
      })
      return
    }
    if (turn.type === 'undone') {
      const kept = turn.kept ?? []
      this.#own('undone')[event.turnId] = kept
      const existing = this.entry(changesKey(event.turnId))
      if (existing?.kind === 'changes') this.upsert({ ...existing, undone: true, kept })
      this.upsert({
        key: `undone:${event.turnId}`,
        kind: 'undone',
        turnId: event.turnId,
        paths: turn.paths,
        kept,
        plugins: turn.plugins ?? [],
      })
      return
    }
    const key = `turn:${event.turnId}`
    const entry: TurnEntry = { key, kind: 'turn', turnId: event.turnId, seq: event.seq, at: event.at, event: turn }
    if (turn.type === 'retrying') {
      if (this.state.runningTurn === event.turnId) this.state.turnSeq = event.seq
      this.last(entry)
      return
    }
    if (!this.state.runningTurn || this.state.runningTurn === event.turnId) {
      this.state.runningTurn = null
      this.state.turnSeq = event.seq
    }
    const started = this.state.turnTimes[event.turnId]
    this.#own('turnTimes')[event.turnId] = {
      startedAt: started?.startedAt ?? event.at,
      endedAt: event.at,
      outcome: turn.type,
    }
    if (turn.type !== 'completed') this.last(entry)
    else if (turn.retries) this.upsert(entry)
  }
}

export function applyMessages(state: ThreadState, messages: ThreadStreamMessage[], through = Infinity): ThreadState {
  const base = state.lastSeq > through ? EMPTY_THREAD : state
  const draft = new ThreadDraft(base)
  for (const message of messages) {
    if (message.kind === 'backlog') {
      const seen = draft.state.lastSeq
      for (const event of message.events) if (event.seq > seen && event.seq <= through) draft.apply(event)
      draft.state.lastSeq = Math.max(seen, Math.min(through, message.seq))
      continue
    }
    if (message.seq <= draft.state.lastSeq || message.seq > through) continue
    draft.apply(message)
    draft.state.lastSeq = message.seq
  }
  return draft.state.lastSeq === base.lastSeq ? base : draft.state
}

export function applyEvent(state: ThreadState, event: ThreadEvent): ThreadState {
  return applyMessages(state, [event])
}

export function undoableTurn(state: ThreadState) {
  if (state.runningTurn) return null
  for (let i = state.turns.length - 1; i >= 0; i--) {
    const turnId = state.turns[i]
    if (state.undone[turnId]) continue
    const position = state.index[changesKey(turnId)]
    if (position === undefined) return null
    const entry = state.entries[position]
    if (entry?.kind === 'changes' && entry.files.length === 0 && entry.plugins.length === 0) continue
    return turnId
  }
  return null
}

export function waitingRetry(state: ThreadState) {
  if (!state.runningTurn) return
  const entry = state.entries[state.index[`turn:${state.runningTurn}`]]
  if (entry?.kind === 'turn' && entry.event.type === 'retrying' && entry.event.waiting) return entry
}

function runningTarget(state: ThreadState) {
  if (state.runningTurn) return { turnId: state.runningTurn, seq: state.turnSeq, waiting: Boolean(waitingRetry(state)) }
}

export function observeThreadTurn(threadId: string, state: ThreadState) {
  const summary = listedThread(threadId)
  if (summary) rememberTurn(summary, state.turnSeq, runningTarget(state))
}

export function stopTarget(
  state: ThreadState,
  summary: Pick<ThreadSummary, 'id' | 'projectId' | 'state' | 'historyThrough' | 'lastTurn' | 'stopTarget'>,
): ThreadStopTarget | undefined {
  if (summary.historyThrough !== undefined) return historyStopTarget(summary)
  const observed = observedTurn(summary)
  if (summaryTurnSeq(summary) >= Math.max(state.turnSeq, observed?.seq ?? 0)) return summary.stopTarget
  if (observed && observed.seq > state.turnSeq) return observed.target
  return runningTarget(state)
}

export function continuableTurn(state: ThreadState) {
  if (state.runningTurn) return null
  const last = state.turns.at(-1)
  return last && state.turnTimes[last]?.outcome === 'failed' ? last : null
}

type ThreadConnection = 'opening' | 'ready' | 'disconnected'

export function useThreadEvents(threadId: string | null, live = true, through = Infinity) {
  const initial = useMemo(
    () => ({ threadId, through, thread: EMPTY_THREAD, loaded: false, connection: 'opening' as ThreadConnection }),
    [threadId, through],
  )
  const [state, setState] = useState(initial)
  const stream = useRef({ initial, seq: 0, thread: EMPTY_THREAD, queued: [] as ThreadStreamMessage[] })

  useEffect(() => {
    if (stream.current.initial === initial) return
    stream.current = { initial, seq: 0, thread: EMPTY_THREAD, queued: [] }
    setState(initial)
  }, [initial])

  useEffect(() => {
    if (!threadId || !live) return
    const received = stream.current
    let frame = 0
    let connection: ThreadConnection = 'opening'
    const update = (next: ThreadConnection) => {
      connection = next
      const { thread } = received
      setState((current) => {
        if (current.threadId !== threadId || current.through !== through) return current
        return current.thread === thread && current.connection === next
          ? current
          : { ...current, thread, connection: next, loaded: current.loaded || next === 'ready' }
      })
    }
    const drain = () => {
      frame = 0
      const messages = received.queued
      received.queued = []
      const thread = applyMessages(received.thread, messages, through)
      if (through === Infinity && thread.turnSeq !== received.thread.turnSeq) observeThreadTurn(threadId, thread)
      received.thread = thread
      update(connection)
    }
    const connect = () => {
      const socket = openConsoleSocket<ThreadStreamMessage>({
        path: () => threadEventsPath(threadId, received.seq),
        onMessage: (message) => {
          if (stream.current.initial !== initial || (message.kind !== 'backlog' && message.seq > through)) return
          if (message.kind === 'backlog') connection = 'ready'
          received.seq = Math.max(received.seq, Math.min(through, message.seq))
          received.queued.push(message)
          frame ||= requestAnimationFrame(drain)
        },
        onDrop: () => update('disconnected'),
        onGone: () => {
          if (stream.current.initial === initial) forgetThread(threadId)
        },
      })
      return {
        close: () => {
          socket.close()
          update('opening')
        },
      }
    }
    const stop = openWhileShown(connect)
    return () => {
      stop()
      if (frame) cancelAnimationFrame(frame)
      if (received.queued.length) drain()
    }
  }, [threadId, live, initial, through])

  const shown = state.threadId === threadId && state.through === through ? state : initial
  const latestThread = () => {
    const received = stream.current
    if (received.initial !== initial) return null
    return applyMessages(received.thread, received.queued, through)
  }
  return { ...shown, latestThread }
}
