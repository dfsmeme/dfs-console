import { TURN_ID_HEADER, TURN_THREAD_HEADER } from '@dfs/contracts'
import { type Diff, mergeDiff } from './records.ts'

export interface AgentTurn {
  threadId: string
  turnId: string
}

const KEY = /^[\x21-\x7e]{1,200}$/

export function agentTurnOf(headers: Headers): AgentTurn | null {
  const threadId = headers.get(TURN_THREAD_HEADER)
  const turnId = headers.get(TURN_ID_HEADER)
  if (!threadId || !turnId || !KEY.test(threadId) || !KEY.test(turnId)) return null
  return { threadId, turnId }
}

export interface StoredTurn {
  threadId: string
  diff: Diff
  interleaved: string[]
  undoneAt: number | null
}

export function mergeTurn(
  existing: StoredTurn | null,
  threadId: string,
  diff: Diff,
  orderFields: ReadonlySet<string>,
): StoredTurn | null {
  if (existing && (existing.threadId !== threadId || existing.undoneAt !== null)) return null
  const merged = mergeDiff(existing?.diff ?? {}, diff, orderFields)
  const interleaved = [...new Set([...(existing?.interleaved ?? []), ...merged.interleaved])]
  return { threadId, diff: merged.diff, interleaved, undoneAt: null }
}
