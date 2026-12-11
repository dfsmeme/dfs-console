import { describe, expect, it } from 'vitest'
import type { ThreadSummary } from '../../../shared/api'
import { attentionLabel, switcherTitle, threadStatusBadge, threadsAttention } from './thread-switcher'

function thread(id: string, state: ThreadSummary['state'], title = id): ThreadSummary {
  return {
    id,
    projectId: 'p1',
    provider: 'claude',
    model: 'sonnet',
    permissionMode: 'supervised',
    effort: null,
    fast: false,
    ultracode: false,
    title,
    createdAt: 0,
    updatedAt: 0,
    state,
    pinned: false,
    archived: false,
    parentId: null,
    subtask: null,
    worktree: null,
  }
}

describe('对话下拉', () => {
  it('按钮写当前对话的标题，没有对话时写新对话', () => {
    const threads = [thread('a', 'idle', '把 C6 的标注改小'), thread('b', 'idle', '换字幕颜色')]
    expect(switcherTitle(threads, 'b')).toBe('换字幕颜色')
    expect(switcherTitle(threads, null)).toBe('新对话')
    expect(switcherTitle(null, 'a')).toBe('对话')
  })

  it('标出运行中和等批准', () => {
    expect(threadStatusBadge('idle')).toBeNull()
    expect(threadStatusBadge('running')).toMatchObject({ label: '运行中', tone: 'info', pulse: true })
    expect(threadStatusBadge('waiting')).toMatchObject({ label: '等待回应', tone: 'warning' })
  })

  it('数出在等批准和在跑的对话，可以不算当前对话', () => {
    const threads = [thread('a', 'waiting'), thread('b', 'waiting'), thread('c', 'running'), thread('d', 'idle')]
    expect(threadsAttention(threads, 'a')).toEqual({ waiting: 1, running: 1 })
    expect(attentionLabel(threadsAttention(threads, 'a'))).toBe('1 个对话等待回应，1 个对话正在运行')
    expect(attentionLabel(threadsAttention(threads, 'd'))).toBe('2 个对话等待回应，1 个对话正在运行')
    expect(threadsAttention(threads)).toEqual({ waiting: 2, running: 1 })
    expect(attentionLabel({ waiting: 0, running: 0 })).toBe('')
  })
})
