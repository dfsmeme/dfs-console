import { expect, it, vi } from 'vitest'
import type { ThreadSummary } from '../../../shared/api'
import { continuationBlock, continuationTarget, localSubtask } from '../../../shared/subtask'
import { pendingApprovals } from './pending-approvals'

const get = vi.hoisted(() => vi.fn())
vi.mock('./api', () => ({ api: get, ApiError: class extends Error {} }))

const parent: ThreadSummary = {
  id: 'thr_parent',
  projectId: 'prj_local',
  provider: 'codex',
  model: 'demo',
  permissionMode: 'supervised',
  title: '分组设计',
  titleSource: 'owner',
  createdAt: 0,
  updatedAt: 0,
  actedAt: 0,
  seenAt: null,
  effort: null,
  fast: false,
  ultracode: false,
  lastTurn: null,
  attentionDismissedAt: null,
  state: 'running',
  pinned: false,
  pinnedAt: null,
  archived: false,
  parentId: null,
  subtask: null,
  worktree: null,
}
const child: ThreadSummary = {
  ...parent,
  id: 'thr_child',
  parentId: parent.id,
  state: 'idle',
  lastTurn: { seq: 9, outcome: 'completed', endedAt: 10 },
  subtask: { id: 'task_1', status: 'completed', finishedAt: 10, result: '镜头 18 v2' },
}

it('卡片只接受同一项目的本机直接子任务，不携带结果或任务正文', () => {
  expect(localSubtask(parent, child, 'task_1')).toBe(true)
  expect(localSubtask(parent, child, 'task_old')).toBe(false)
  for (const change of [{ id: 'thr_delegated_1' }, { projectId: 'prj_other' }, { parentId: null }])
    expect(localSubtask(parent, { ...child, ...change }, 'task_1')).toBe(false)
  const projectId = 'remote~peer_demo~prj_local'
  expect(localSubtask({ ...parent, projectId }, { ...child, projectId }, 'task_1')).toBe(false)
  expect(continuationBlock(parent, child)).toBeNull()
  expect(continuationTarget(child)).toEqual({
    taskId: 'task_1',
    threadId: 'thr_child',
    seq: 9,
    finishedAt: 10,
    provider: 'codex',
    model: 'demo',
    permissionMode: 'supervised',
  })
})

it('历史、归档、提权、未结束、状态不一致和需恢复的轮次不能从卡片发送', () => {
  expect(continuationBlock({ ...parent, historyThrough: 1 }, child)).toBe('readOnly')
  expect(continuationBlock(parent, { ...child, archived: true })).toBe('readOnly')
  expect(continuationBlock(parent, { ...child, permissionMode: 'full-access' })).toBe('permission')
  expect(continuationBlock(parent, { ...child, state: 'waiting' })).toBe('busy')
  expect(continuationBlock(parent, { ...child, state: 'running' })).toBe('busy')
  expect(continuationBlock(parent, { ...child, recoveryTurnId: 'turn_1' })).toBe('recover')
  expect(continuationBlock(parent, { ...child, lastTurn: null })).toBe('unknown')
  expect(continuationBlock(parent, { ...child, lastTurn: { seq: 10, endedAt: 11, outcome: 'failed' } })).toBe('unknown')
})

it('卡片和收件箱复用同一等待快照，新事件即使时间相同也重新核对，失败不留缓存', async () => {
  const waiting: ThreadSummary = { ...child, state: 'waiting' }
  get
    .mockResolvedValueOnce([{ approvalId: 'first' }])
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce([{ approvalId: 'new' }])
  const [card, inbox] = await Promise.all([pendingApprovals(waiting), pendingApprovals(waiting)])
  expect(card).toBe(inbox)
  expect(get).toHaveBeenCalledTimes(1)
  const next = { ...waiting }
  expect(await pendingApprovals(next)).toBeNull()
  expect(await pendingApprovals(next)).toEqual([{ approvalId: 'new' }])
  expect(get).toHaveBeenCalledTimes(3)
})
