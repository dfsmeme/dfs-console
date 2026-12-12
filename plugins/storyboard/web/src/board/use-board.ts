import {
  type BoardOp,
  type BoardSource,
  type BoardWrite as SharedWrite,
  useBoard as useSharedBoard,
} from '@dfs/ui/lib/use-board'
import { fetchState, postOps, postRefresh } from '@/lib/api'
import { subscribeEvents } from '@/lib/events'
import type { StoryboardState } from '../../../shared/api'

export type { BoardOp, WriteNotice, WriteOptions } from '@dfs/ui/lib/use-board'

export type BoardWrite = SharedWrite<StoryboardState>

const source: BoardSource<StoryboardState> = {
  fetchState,
  postOps,
  postRefresh,
  subscribe: (listener) => subscribeEvents(() => listener()),
  versionOf: (state, op) => {
    if (op.op === 'update_board') return state.version
    const id = String(op.id ?? '')
    return state.panels.find((panel) => panel.id === id)?.version ?? null
  },
  targetOf: (op: BoardOp) => (op.op === 'update_board' ? 'board' : String(op.id ?? '')),
}

export function useBoard() {
  return useSharedBoard(source)
}
