import { describe, expect, it } from 'vitest'
import type { ThreadSummary } from '../../../shared/api'
import { EMPTY_NEEDS, needsKind, needsRows, needsSummary, stepNeeds, unseenToMark } from './needs-you'

const NOW = 1_000_000_000_000

function thread(id: string, extra: Partial<ThreadSummary> = {}): ThreadSummary {
  return {
    id,
    projectId: 'prj',
    provider: 'codex',
    model: 'm',
    permissionMode: 'supervised',
    effort: null,
    fast: false,
    ultracode: false,
    title: id,
    titleSource: 'owner',
    createdAt: 0,
    updatedAt: 0,
    actedAt: 0,
    seenAt: null,
    lastTurn: null,
    attentionDismissedAt: null,
    state: 'idle',
    pinned: false,
    pinnedAt: null,
    archived: false,
    parentId: null,
    subtask: null,
    worktree: null,
    ...extra,
  }
}

const done = (at: number) => ({ lastTurn: { outcome: 'completed' as const, endedAt: at } })
const failed = (at: number) => ({ lastTurn: { outcome: 'failed' as const, endedAt: at, error: 'x' } })
const waiting = (at: number) => ({ state: 'waiting' as const, updatedAt: at })

const rowIds = (state: ReturnType<typeof stepNeeds>, threads: ThreadSummary[]) =>
  needsRows(state, threads).map((row) => `${row.thread.id}${row.fading ? '~' : ''}`)

describe('收件箱收哪些', () => {
  it('等你含子会话；出错和做完未看只收顶层；在跑、负责人停的、归档的不收', () => {
    expect(needsKind(thread('a', waiting(1)), NOW)).toBe('waiting')
    expect(needsKind(thread('b', { ...waiting(1), parentId: 'a' }), NOW)).toBe('waiting')
    expect(needsKind(thread('c', failed(1)), NOW)).toBe('failed')
    expect(needsKind(thread('d', { ...failed(1), parentId: 'a' }), NOW)).toBeNull()
    expect(needsKind(thread('e', done(1)), NOW)).toBe('unseen')
    expect(needsKind(thread('f', { ...done(1), parentId: 'a' }), NOW)).toBeNull()
    expect(needsKind(thread('g', { state: 'running' }), NOW)).toBeNull()
    expect(needsKind(thread('h', { lastTurn: { outcome: 'stopped', endedAt: 1 } }), NOW)).toBeNull()
    expect(needsKind(thread('i', { ...failed(1), archived: true }), NOW)).toBeNull()
    expect(needsKind(thread('j', { ...failed(5), attentionDismissedAt: 6 }), NOW)).toBeNull()
    expect(needsKind(thread('k', done(NOW - 500)), NOW)).toBeNull()
  })

  it('已作废的审批从收件箱直接移除，当前会话也不保留旧摘要，其他会话仍可回应', () => {
    const active = thread('active', waiting(1))
    const other = thread('other', waiting(2))
    const warm = stepNeeds(EMPTY_NEEDS, [active, other], NOW, active.id)
    for (const state of ['waiting', 'running', 'idle'] as const) {
      const expired = { ...active, state, historyThrough: 0 }
      const threads = [expired, other]
      expect(needsKind(expired, NOW)).toBeNull()
      expect(needsSummary(threads, NOW)).toEqual({ count: 1, urgent: 'waiting' })
      for (const previous of [warm, EMPTY_NEEDS]) {
        const next = stepNeeds(previous, threads, NOW, active.id)
        expect(rowIds(next, threads)).toEqual(['other'])
      }
    }
  })

  it('个数和最急的那种', () => {
    expect(needsSummary([thread('a', done(1)), thread('b', failed(1))], NOW)).toEqual({ count: 2, urgent: 'failed' })
    expect(needsSummary([thread('a', done(1))], NOW)).toEqual({ count: 1, urgent: 'unseen' })
    expect(needsSummary([], NOW)).toEqual({ count: 0, urgent: null })
  })
})

describe('收件箱的次序', () => {
  it('按种类排；刚读到时每种里按结束时间排，新来的接在这一种末尾，已有的不挪', () => {
    let threads = [thread('u2', done(20)), thread('f1', failed(30)), thread('u1', done(10)), thread('w1', waiting(40))]
    let state = stepNeeds(EMPTY_NEEDS, threads, NOW, null)
    expect(rowIds(state, threads)).toEqual(['w1', 'f1', 'u1', 'u2'])
    threads = [...threads, thread('u0', done(5))]
    state = stepNeeds(state, threads, NOW, null)
    expect(rowIds(state, threads)).toEqual(['w1', 'f1', 'u1', 'u2', 'u0'])
    expect(stepNeeds(state, threads, NOW, null)).toBe(state)
  })

  it('处理了的：正显示着时变淡留在原处，离开后移出；没在显示时直接移出', () => {
    let threads = [thread('u1', done(10)), thread('u2', done(20)), thread('u3', done(30))]
    let state = stepNeeds(EMPTY_NEEDS, threads, NOW, null)
    threads = threads.map((each) => (each.id === 'u1' ? { ...each, seenAt: NOW } : each))
    state = stepNeeds(state, threads, NOW, 'u1')
    expect(rowIds(state, threads)).toEqual(['u1~', 'u2', 'u3'])
    threads = threads.map((each) => (each.id === 'u3' ? { ...each, seenAt: NOW } : each))
    state = stepNeeds(state, threads, NOW, 'u1')
    expect(rowIds(state, threads)).toEqual(['u1~', 'u2'])
    state = stepNeeds(state, threads, NOW, 'u2')
    expect(rowIds(state, threads)).toEqual(['u2'])
  })

  it('换了种类的接到新种类的末尾', () => {
    let threads = [thread('a', done(10)), thread('w', waiting(5))]
    let state = stepNeeds(EMPTY_NEEDS, threads, NOW, null)
    threads = [thread('a', waiting(50)), thread('w', waiting(5))]
    state = stepNeeds(state, threads, NOW, null)
    expect(rowIds(state, threads)).toEqual(['w', 'a'])
  })

  it('删掉的会话移出', () => {
    const threads = [thread('a', done(10))]
    const state = stepNeeds(EMPTY_NEEDS, threads, NOW, 'a')
    expect(rowIds(stepNeeds(state, [], NOW, 'a'), [])).toEqual([])
  })
})

describe('收件箱的入口数和全部已看', () => {
  const threads = [
    thread('q', waiting(40)),
    thread('sub', { ...waiting(41), parentId: 'q' }),
    thread('f', failed(30)),
    thread('u1', done(10)),
    thread('u2', done(20)),
  ]

  it('负责人自己停的不算出错，也不进收件箱', () => {
    const stopped = thread('s', { lastTurn: { outcome: 'stopped', endedAt: 1, error: 'interrupted' } })
    expect(needsKind(stopped, NOW)).toBeNull()
    expect(needsSummary([stopped], NOW)).toEqual({ count: 0, urgent: null })
  })

  it('入口数只算没变淡的；等你回复排最前', () => {
    let state = stepNeeds(EMPTY_NEEDS, threads, NOW, null)
    expect(rowIds(state, threads)).toEqual(['q', 'sub', 'f', 'u1', 'u2'])
    const seen = threads.map((each) => (each.id === 'u1' ? { ...each, seenAt: NOW } : each))
    state = stepNeeds(state, seen, NOW, 'u1')
    const rows = needsRows(state, seen)
    expect(rows.filter((row) => !row.fading)).toHaveLength(4)
    expect(needsSummary(seen, NOW)).toEqual({ count: 4, urgent: 'waiting' })
  })

  it('全部已看只清没变淡的未读，等你回复和出错一个不动', () => {
    let state = stepNeeds(EMPTY_NEEDS, threads, NOW, null)
    expect(unseenToMark(needsRows(state, threads))).toEqual(['u1', 'u2'])
    const seen = threads.map((each) => (each.id === 'u1' ? { ...each, seenAt: NOW } : each))
    state = stepNeeds(state, seen, NOW, 'u1')
    expect(unseenToMark(needsRows(state, seen))).toEqual(['u2'])
    const onlyWaiting = [thread('q', waiting(40)), thread('f', failed(30))]
    expect(unseenToMark(needsRows(stepNeeds(EMPTY_NEEDS, onlyWaiting, NOW, null), onlyWaiting))).toEqual([])
  })
})
