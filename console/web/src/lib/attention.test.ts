import { describe, expect, it } from 'vitest'
import type { ThreadState, ThreadSummary } from '../../../shared/api'
import {
  finishedLead,
  NOTICE_LIMIT,
  threadChanges,
  threadStates,
  titlePrefix,
  unattended,
  waitingLead,
} from './attention'
import { notifySupport } from './notify'

function thread(id: string, state: ThreadState, parentId: string | null = null) {
  return { id, state, parentId, title: id } as ThreadSummary
}

describe('标题前缀', () => {
  it('一条在等写"● 等待回应 ·"，几条写个数，做完了加 ✓', () => {
    expect(titlePrefix(0, false)).toBe('')
    expect(titlePrefix(1, false)).toBe('● 等待回应 · ')
    expect(titlePrefix(2, false)).toBe('● 等待回应 (2) · ')
    expect(titlePrefix(0, true)).toBe('✓ ')
    expect(titlePrefix(1, true)).toBe('● 等待回应 · ✓ ')
  })
})

describe('会话状态的变化', () => {
  it('第一次读到不算变化；变成等待回应、运行完回到空闲各记一次，子会话做完不算', () => {
    const first = [thread('a', 'running'), thread('b', 'idle'), thread('c', 'running', 'a')]
    expect(threadChanges(null, first)).toEqual({ waiting: [], finished: [] })
    const next = [thread('a', 'waiting'), thread('b', 'idle'), thread('c', 'idle', 'a'), thread('d', 'running')]
    const changes = threadChanges(threadStates(first), next)
    expect(changes.waiting.map((t) => t.id)).toEqual(['a'])
    expect(changes.finished).toEqual([])
    const done = threadChanges(threadStates(next), [thread('a', 'idle'), thread('d', 'waiting')])
    expect(done.finished.map((t) => t.id)).toEqual(['a'])
    expect(done.waiting.map((t) => t.id)).toEqual(['d'])
  })
})

describe('有没有人看着', () => {
  it('有标签页在前台，或可见的标签页正显示这个会话，就算看着', () => {
    const background = { foreground: false, visible: false, threadId: 'a' }
    expect(unattended([background], 'a')).toBe(true)
    expect(unattended([background, { foreground: true, visible: true, threadId: 'b' }], 'a')).toBe(false)
    expect(unattended([{ foreground: false, visible: true, threadId: 'a' }], 'a')).toBe(false)
    expect(unattended([{ foreground: false, visible: true, threadId: 'b' }], 'a')).toBe(true)
  })
})

describe('通知的一句话', () => {
  it('提问取头一句，批准写在等什么，做完取回复的头一句', () => {
    expect(
      waitingLead({
        kind: 'question',
        questions: [{ header: '主风格', question: '选哪个**主风格**？两个都行。', options: [], multiSelect: false }],
      }),
    ).toBe('选哪个主风格？')
    expect(waitingLead({ kind: 'command', command: 'pnpm build', cwd: null, reason: null })).toBe(
      '等待批准：运行 pnpm build',
    )
    expect(waitingLead({ kind: 'command', command: "/bin/bash -lc 'touch made.txt'", cwd: null, reason: null })).toBe(
      '等待批准：运行 touch made.txt',
    )
    expect(waitingLead(null)).toBe('等待回应')
    expect(finishedLead('改好了。')).toBe('改好了。')
    expect(finishedLead(null)).toBe('这一轮已完成')
    expect(finishedLead('长'.repeat(NOTICE_LIMIT + 5))).toHaveLength(NOTICE_LIMIT)
  })
})

describe('能不能发通知', () => {
  const base = { secure: true, origin: 'https://box.tailnet.ts.net', notification: true, serviceWorker: true }
  it('不是安全上下文时写明要 https 或 localhost', () => {
    const result = notifySupport({ ...base, secure: false, origin: 'http://192.168.1.5:9010' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toContain('http://192.168.1.5:9010')
  })
  it('没有 Notification 或 service worker 时写明浏览器不支持', () => {
    const result = notifySupport({ ...base, notification: false })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toContain('添加到主屏幕')
    expect(notifySupport(base).ok).toBe(true)
  })
})
