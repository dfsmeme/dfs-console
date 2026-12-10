import { type ViewLinkTarget, viewParamsQuery } from '@dfs/contracts'
import type { CreatedNotice } from '../../../shared/api'
import { useConsoleEvents } from './events'
import { type PanelRequest, tabIdOf } from './work-panel'

export interface CreatedTurn {
  turnId: string
  windows: string[]
  tabs: string[]
  takenOver: boolean
}

export type OwnerTabAction =
  | { kind: 'select'; tab: string; active: string }
  | { kind: 'close'; tab: string; active: string }
  | { kind: 'new-tab' }
  | { kind: 'open'; tab: string; active: string }

export function createdRequest(target: ViewLinkTarget): PanelRequest {
  return {
    tab: tabIdOf(target.window, target.key ?? null),
    params: viewParamsQuery(target.params ?? undefined) || null,
    label: null,
  }
}

function freshTurn(turnId: string): CreatedTurn {
  return { turnId, windows: [], tabs: [], takenOver: false }
}

export function noteCreated(
  turn: CreatedTurn | undefined,
  notice: Pick<CreatedNotice, 'turnId' | 'targets'>,
): { turn: CreatedTurn; requests: PanelRequest[] } {
  const current = turn?.turnId === notice.turnId ? turn : freshTurn(notice.turnId)
  if (current.takenOver) return { turn: current, requests: [] }
  const windows = [...current.windows]
  const requests: PanelRequest[] = []
  for (const target of notice.targets) {
    if (windows.includes(target.window)) continue
    windows.push(target.window)
    requests.push(createdRequest(target))
  }
  if (!requests.length) return { turn: current, requests }
  return {
    turn: { ...current, windows, tabs: [...current.tabs, ...requests.map((request) => request.tab)] },
    requests,
  }
}

function takesOver(turn: CreatedTurn, action: OwnerTabAction) {
  if (action.kind === 'new-tab') return true
  if (action.kind === 'close') return turn.tabs.includes(action.tab) || action.tab === action.active
  return action.tab !== action.active
}

export function noteOwnerTabAction(turn: CreatedTurn | undefined, action: OwnerTabAction) {
  if (!turn || turn.takenOver || !turn.tabs.length || !takesOver(turn, action)) return turn
  return { ...turn, takenOver: true }
}

type CreatedHandler = (requests: PanelRequest[]) => void

const turns = new Map<string, CreatedTurn>()
const handlers = new Map<string, CreatedHandler>()
const waiting = new Map<string, PanelRequest[]>()

export function deliverCreated(notice: CreatedNotice) {
  const { turn, requests } = noteCreated(turns.get(notice.threadId), notice)
  turns.set(notice.threadId, turn)
  if (!requests.length) return
  const handler = handlers.get(notice.threadId)
  if (handler) handler(requests)
  else waiting.set(notice.threadId, [...(waiting.get(notice.threadId) ?? []), ...requests])
}

export function ownerTabAction(threadId: string | null, action: OwnerTabAction) {
  if (threadId === null) return
  const turn = turns.get(threadId)
  const next = noteOwnerTabAction(turn, action)
  if (next && next !== turn) turns.set(threadId, next)
}

export function registerCreatedHandler(threadId: string, handler: CreatedHandler) {
  handlers.set(threadId, handler)
  const queued = waiting.get(threadId)
  waiting.delete(threadId)
  if (queued?.length) handler(queued)
  return () => {
    if (handlers.get(threadId) === handler) handlers.delete(threadId)
  }
}

export function useCreatedNotices() {
  useConsoleEvents((event) => {
    if (event.type !== 'created') return
    const { type: _type, ...notice } = event
    deliverCreated(notice)
  })
}
