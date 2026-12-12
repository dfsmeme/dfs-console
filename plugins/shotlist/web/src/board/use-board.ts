import { type BoardSource, type BoardWrite as SharedWrite, useBoard as useSharedBoard } from '@dfs/ui/lib/use-board'
import { fetchState, postOps, postRefresh } from '@/lib/api'
import { subscribeEvents } from '@/lib/events'
import type { ShotListState } from '../../../shared/api'

export type { BoardOp, WriteNotice } from '@dfs/ui/lib/use-board'

export type BoardWrite = SharedWrite<ShotListState>

const source: BoardSource<ShotListState> = {
  fetchState,
  postOps,
  postRefresh,
  subscribe: (listener) => subscribeEvents((event) => listener(event.stamp)),
  stampOf: (state) => state.stamp,
  versionOf: (state, op) => {
    const id = String(op.id ?? '')
    return (
      state.shots.find((shot) => shot.id === id)?.version ??
      state.motions.find((motion) => motion.id === id)?.version ??
      null
    )
  },
  targetOf: (op) => String(op.id ?? ''),
}

export function useBoard() {
  return useSharedBoard(source)
}
