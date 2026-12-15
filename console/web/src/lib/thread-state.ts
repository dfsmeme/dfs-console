import { useEffect, useRef, useState } from 'react'
import type {
  ApprovalDecision,
  ApprovalEvent,
  PluginTurnChange,
  PluginTurnUndone,
  QuestionAnswer,
  ThreadEvent,
  ThreadItem,
  ThreadStreamMessage,
  TurnEvent,
  TurnFile,
} from '../../../shared/api'
import { threadEventsPath } from '../../../shared/event-stream'
import { openConsoleSocket } from './console-socket'
import { forgetThread } from './threads'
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
  | { key: string; kind: 'turn'; turnId: string; at: number; event: TurnRow }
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

export type TurnRow = Extract<TurnEvent, { type: 'interrupted' | 'failed' | 'retrying' | 'completed' }>

export interface ThreadState {
  entries: TimelineEntry[]
  index: Record<string, number>
  runningTurn: string | null
  lastSeq: number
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
  lastSeq: 0,
  turns: [],
  undone: {},
  turnTimes: {},
}

export function changesKey(turnId: string) {
  return `changes:${turnId}`
}

class ThreadDraft {
  readonly state: ThreadState
  readonly #owned = new Set<'entries' | 'index' | 'turns' | 'undone' | 'turnTimes'>()

  constructor(state: ThreadState) {
    this.state = { ...state }
  }

  #own<K extends 'entries' | 'index' | 'turns' | 'undone' | 'turnTimes'>(key: K): ThreadState[K] {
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
      const key = `approval:${event.itemId}`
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
    if (turn.type === 'retrying') {
      this.last({ key, kind: 'turn', turnId: event.turnId, at: event.at, event: turn })
      return
    }
    if (this.state.runningTurn === event.turnId) this.state.runningTurn = null
    const started = this.state.turnTimes[event.turnId]
    this.#own('turnTimes')[event.turnId] = {
      startedAt: started?.startedAt ?? event.at,
      endedAt: event.at,
      outcome: turn.type,
    }
    if (turn.type !== 'completed') this.last({ key, kind: 'turn', turnId: event.turnId, at: event.at, event: turn })
    else if (turn.retries) this.upsert({ key, kind: 'turn', turnId: event.turnId, at: event.at, event: turn })
  }
}

export function applyMessages(state: ThreadState, messages: ThreadStreamMessage[]): ThreadState {
  const draft = new ThreadDraft(state)
  for (const message of messages) {
    if (message.kind === 'backlog') {
      const seen = draft.state.lastSeq
      for (const event of message.events) if (event.seq > seen) draft.apply(event)
      draft.state.lastSeq = Math.max(seen, message.seq)
      continue
    }
    if (message.seq <= draft.state.lastSeq) continue
    draft.apply(message)
    draft.state.lastSeq = message.seq
  }
  return draft.state.lastSeq === state.lastSeq ? state : draft.state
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

export function retryWaiting(state: ThreadState) {
  if (!state.runningTurn) return false
  const position = state.index[`turn:${state.runningTurn}`]
  const entry = position === undefined ? undefined : state.entries[position]
  return entry?.kind === 'turn' && entry.event.type === 'retrying' && entry.event.waiting
}

export function continuableTurn(state: ThreadState) {
  if (state.runningTurn) return null
  const last = state.turns.at(-1)
  return last && state.turnTimes[last]?.outcome === 'failed' ? last : null
}

export function approvalOutcomes(state: ThreadState) {
  const outcomes: Record<string, ApprovalDecision | 'expired'> = {}
  for (const entry of state.entries) {
    if (entry.kind === 'approval' && entry.resolution) outcomes[entry.approvalId] = entry.resolution.decision
  }
  return outcomes
}

export function pendingApprovals(state: ThreadState) {
  return state.entries.filter((entry) => entry.kind === 'approval' && !entry.resolution)
}

export function useThreadEvents(threadId: string | null, live = true) {
  const [state, setState] = useState<{
    threadId: string | null
    thread: ThreadState
    loaded: boolean
    connected: boolean
  }>({ threadId, thread: EMPTY_THREAD, loaded: false, connected: false })
  const lastSeq = useRef<{ threadId: string | null; seq: number }>({ threadId, seq: 0 })

  useEffect(() => {
    if (lastSeq.current.threadId === threadId) return
    lastSeq.current = { threadId, seq: 0 }
    setState({ threadId, thread: EMPTY_THREAD, loaded: false, connected: false })
  }, [threadId])

  useEffect(() => {
    if (!threadId || !live) return
    let queued: ThreadStreamMessage[] = []
    let frame = 0
    const drain = () => {
      frame = 0
      const messages = queued
      queued = []
      setState((current) => {
        if (current.threadId !== threadId) return current
        const caughtUp = current.loaded || messages.some((message) => message.kind === 'backlog')
        return { ...current, thread: applyMessages(current.thread, messages), loaded: caughtUp }
      })
    }
    const connect = () =>
      openConsoleSocket<ThreadStreamMessage>({
        path: () => threadEventsPath(threadId, lastSeq.current.threadId === threadId ? lastSeq.current.seq : 0),
        onMessage: (message) => {
          if (lastSeq.current.threadId === threadId) lastSeq.current.seq = Math.max(lastSeq.current.seq, message.seq)
          queued.push(message)
          frame ||= requestAnimationFrame(drain)
        },
        onOpen: () => {
          setState((current) => (current.threadId === threadId ? { ...current, connected: true } : current))
        },
        onDrop: () => {
          setState((current) => (current.threadId === threadId ? { ...current, connected: false } : current))
        },
        onGone: () => forgetThread(threadId),
      })
    const stop = openWhileShown(connect)
    return () => {
      stop()
      if (frame) cancelAnimationFrame(frame)
      if (queued.length) drain()
    }
  }, [threadId, live])

  const shown =
    state.threadId === threadId ? state : { threadId, thread: EMPTY_THREAD, loaded: false, connected: false }
  return live ? shown : { ...shown, connected: true }
}
