import { REMOTE_REF_PREFIX } from '@dfs/contracts'
import { DELEGATED_THREAD_PREFIX } from '@dfs/contracts/uploads'
import { PERMISSION_MODES, type ThreadSummary } from './api.ts'

export function localSubtask(parent: ThreadSummary, child: ThreadSummary, taskId: string | null) {
  return (
    child.parentId === parent.id &&
    child.projectId === parent.projectId &&
    child.subtask?.id === taskId &&
    !parent.projectId.startsWith(REMOTE_REF_PREFIX) &&
    !parent.id.startsWith(DELEGATED_THREAD_PREFIX) &&
    !child.id.startsWith(DELEGATED_THREAD_PREFIX)
  )
}

export function continuationBlock(parent: ThreadSummary, child: ThreadSummary) {
  if (parent.historyThrough !== undefined || child.historyThrough !== undefined || parent.archived || child.archived)
    return 'readOnly'
  if (PERMISSION_MODES.indexOf(child.permissionMode) > PERMISSION_MODES.indexOf(parent.permissionMode))
    return 'permission'
  if (child.recoveryTurnId || child.lastTurn?.failure?.recoveryFailed) return 'recover'
  if (child.state !== 'idle' || child.stopTarget || child.subtask?.status === 'running') return 'busy'
  const task = child.subtask
  const last = child.lastTurn
  if (
    !task ||
    task.finishedAt === null ||
    !last?.seq ||
    last.outcome !== (task.status === 'cancelled' || task.status === 'interrupted' ? 'stopped' : task.status)
  )
    return 'unknown'
  return null
}

export function continuationTarget(child: ThreadSummary) {
  return {
    threadId: child.id,
    taskId: child.subtask?.id,
    seq: child.lastTurn?.seq,
    finishedAt: child.subtask?.finishedAt,
    provider: child.provider,
    model: child.model,
    permissionMode: child.permissionMode,
  }
}
