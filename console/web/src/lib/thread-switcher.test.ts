import { describe, expect, it } from 'vitest'
import type { ThreadSummary } from '../../../shared/api'
import { switcherTitle } from './thread-switcher'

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
    titleSource: 'owner',
    createdAt: 0,
    updatedAt: 0,
    actedAt: 0,
    seenAt: null,
    lastTurn: null,
    attentionDismissedAt: null,
    state,
    pinned: false,
    pinnedAt: null,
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
})
