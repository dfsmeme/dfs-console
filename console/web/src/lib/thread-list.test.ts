import { describe, expect, it } from 'vitest'
import type { ThreadSummary } from '../../../shared/api'
import { movedAhead } from './held-order'
import {
  heldActedAt,
  isEmptyList,
  parseIdSet,
  RECENT_MIN_ROWS,
  RECENT_MS,
  scopeThreads,
  threadListModel,
  toggleIdSet,
} from './thread-list'
import { latestThreadOf, splitHistory, threadsActivity, upsertThread } from './threads'

const NOW = 1_000_000_000_000

function thread(id: string, projectId: string, actedAt: number, extra: Partial<ThreadSummary> = {}): ThreadSummary {
  return {
    id,
    projectId,
    provider: 'codex',
    model: 'm',
    permissionMode: 'supervised',
    effort: null,
    fast: false,
    ultracode: false,
    title: id,
    titleSource: 'owner',
    createdAt: 0,
    updatedAt: actedAt,
    actedAt,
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

it('历史单列，只按原关系和项目匹配，等待项目清单且不把委托会话当普通历史', () => {
  const local = thread('local', 'prj_x', 1)
  const other = thread('other', 'remote~peer_new~prj_x', 2)
  const saved = thread('saved', 'remote~peer_old~prj_x', 3, { archived: true, pinned: true, historyThrough: 4 })
  const delegated = thread('thr_delegated_example', saved.projectId, 4)
  const all = [saved, other, local, delegated, thread('virtual', 'remote~thr_delegated_example~prj_x', 5)]
  const stale = { ...saved, historyThrough: undefined }
  expect(splitHistory([stale], [])).toEqual({ threads: [], history: [] })
  expect(
    splitHistory([stale], [{ id: saved.projectId, remote: { machine: 't', status: 'expired', scopes: ['read'] } }]),
  ).toEqual({ threads: [], history: [] })
  expect(splitHistory(all, undefined)).toEqual({ threads: [local], history: [] })
  expect(splitHistory(all, [{ id: local.projectId }, { id: other.projectId }])).toEqual({
    threads: [other, local],
    history: [saved],
  })
  expect(splitHistory(all, [{ id: saved.projectId }, { id: other.projectId }])).toEqual({
    threads: [saved, other, local],
    history: [],
  })
})

it('只读会话有可停止的工作，列表不再提示等审批，原来的摘要不变', () => {
  const saved = thread('saved', 'remote~peer_old~prj_x', 3, { state: 'waiting', historyThrough: 5 })
  const live = thread('live', saved.projectId, 4, { state: 'waiting' })
  const { threads } = splitHistory([saved, live], [{ id: saved.projectId }])
  expect(threads?.[0]?.state).toBe('running')
  expect(saved.state).toBe('waiting')
  expect(threadsActivity(threads?.slice(0, 1) ?? null)).toBe('running')
  expect(threadsActivity(threads)).toBe('waiting')
  expect(threads?.[1]).toBe(live)
})

const ids = (nodes: { thread: ThreadSummary }[]) => nodes.map((node) => node.thread.id)

describe('子会话挂在父会话下面', () => {
  const child = (id: string, parentId: string, createdAt: number) => thread(id, 'p1', 1, { parentId, createdAt })

  it('按派出的先后挂在父会话下，子会话的子会话再往下挂；父会话不在列表里的照常列', () => {
    const { recent: tree } = threadListModel({
      now: NOW,
      currentThreadId: 'a11',
      threads: [
        thread('a', 'p1', 9),
        child('a2', 'a', 2),
        child('a1', 'a', 1),
        child('a11', 'a1', 3),
        child('lost', 'gone', 1),
      ],
    })
    expect(ids(tree)).toEqual(['a', 'lost'])
    expect(ids(tree[0]?.children ?? [])).toEqual(['a1', 'a2'])
    expect(ids(tree[0].children[0].children)).toEqual(['a11'])
    expect(tree[0].descendantCount).toBe(3)
    expect(tree[0].containsCurrent).toBe(true)
    expect(tree[0].children.map((each) => each.containsCurrent)).toEqual([true, false])
  })

  it('收着时父会话取它和子会话里最急的；展开时只算自己', () => {
    const model = threadListModel({
      now: NOW,
      threads: [
        thread('a', 'p1', 9),
        thread('b', 'p1', 1, { parentId: 'a', state: 'running' }),
        thread('c', 'p1', 1, { parentId: 'b', state: 'waiting' }),
      ],
    })
    const [node] = scopeThreads(model, 'all', 'c').recent
    expect(node.collapsedAttention).toBe('waiting')
    expect(node.attention).toBeNull()
    expect(node.children[0].attention).toBe('running')
  })
})

describe('平铺的会话列表', () => {
  it('置顶的在上（最近置顶的在前），再是草稿（最近打开的在前），其余按 actedAt', () => {
    const model = threadListModel({
      threads: [
        thread('a', 'p1', NOW - 3),
        thread('b', 'p2', NOW - 1),
        thread('c', 'p1', NOW - 2, { pinned: true, pinnedAt: 1 }),
        thread('d', 'p2', NOW - 9, { pinned: true, pinnedAt: 2 }),
      ],
      drafts: [
        { key: 'k1', projectId: 'p1', openedAt: 1, snippet: 'x' },
        { key: 'k2', projectId: 'p2', openedAt: 2, snippet: 'y' },
      ],
      now: NOW,
    })
    expect(ids(model.pinned)).toEqual(['d', 'c'])
    expect(model.drafts.map((draft) => draft.key)).toEqual(['k2', 'k1'])
    expect(ids(model.recent)).toEqual(['b', 'a'])
  })

  it('助手的动静不改次序：只看 actedAt，不看 updatedAt 和状态', () => {
    const model = threadListModel({
      threads: [thread('a', 'p1', NOW - 5, { updatedAt: NOW, state: 'running' }), thread('b', 'p1', NOW - 1)],
      now: NOW,
    })
    expect(ids(model.recent)).toEqual(['b', 'a'])
  })

  it('7 天前的收进更早的，不到 15 行时往前补；有状态、当前、置顶的不收', () => {
    const old = (index: number, extra: Partial<ThreadSummary> = {}) =>
      thread(`o${index}`, 'p1', NOW - RECENT_MS - index * 1000, extra)
    const threads = [
      ...Array.from({ length: RECENT_MIN_ROWS + 5 }, (_, index) => old(index)),
      old(30, { state: 'waiting' }),
      old(31),
      old(32, { pinned: true }),
    ]
    const model = threadListModel({ threads, now: NOW, currentThreadId: 'o31' })
    expect(model.recent).toHaveLength(RECENT_MIN_ROWS)
    expect(ids(model.recent)).toContain('o30')
    expect(ids(model.recent)).toContain('o31')
    expect(ids(model.recent).slice(0, 3)).toEqual(['o0', 'o1', 'o2'])
    expect(ids(model.pinned)).toEqual(['o32'])
    expect(model.older).toHaveLength(threads.length - 1 - RECENT_MIN_ROWS)
  })

  it('归档的只在已归档里；筛选只留这个项目的（草稿、已归档也一样）', () => {
    const threads = [thread('a', 'p1', NOW), thread('b', 'p2', NOW), thread('z', 'p1', NOW, { archived: true })]
    const drafts = [{ key: 'k', projectId: 'p2', openedAt: 1, snippet: '' }]
    const all = threadListModel({ threads, drafts, now: NOW })
    expect(ids(all.recent)).toEqual(['a', 'b'])
    expect(all.archived.map((each) => each.id)).toEqual(['z'])
    const p1 = threadListModel({ threads, drafts, now: NOW, filter: 'p1' })
    expect(ids(p1.recent)).toEqual(['a'])
    expect(p1.drafts).toEqual([])
    expect(threadListModel({ threads, drafts, now: NOW, filter: 'p2' }).archived).toEqual([])
  })

  it('什么都没有时是空的；只有归档的不算空', () => {
    expect(isEmptyList(threadListModel({ threads: [], now: NOW }))).toBe(true)
    expect(isEmptyList(threadListModel({ threads: [thread('z', 'p1', 1, { archived: true })], now: NOW }))).toBe(false)
  })

  it('指针在侧栏里时按记下的 actedAt 摆，新的会话照常插进去', () => {
    const before = new Map([
      ['a', 1],
      ['b', 2],
    ])
    const threads = [thread('a', 'p1', 5), thread('b', 'p1', 2), thread('c', 'p1', 3)]
    expect(movedAhead(before, new Map(threads.map((each) => [each.id, each.actedAt])))).toBe(true)
    const model = threadListModel({ threads, now: 10, actedOf: heldActedAt(before) })
    expect(ids(model.recent)).toEqual(['c', 'b', 'a'])
    expect(heldActedAt(null)).toBeUndefined()
  })

  it('展开的子会话按设备记，读不出就都收着', () => {
    expect([...parseIdSet('["a",3]')]).toEqual(['a'])
    expect(parseIdSet('{bad').size).toBe(0)
    expect(toggleIdSet(new Set(['a']), 'a')).toBeNull()
    expect(toggleIdSet(new Set(), 'b')).toBe('["b"]')
  })
})

describe('会话列表的数据', () => {
  it('换掉同一个会话，最近的在前', () => {
    const list = [thread('a', 'p1', 3), thread('b', 'p1', 2)]
    expect(upsertThread(list, thread('b', 'p1', 5)).map((t) => t.id)).toEqual(['b', 'a'])
    expect(upsertThread(null, thread('c', 'p1', 1)).map((t) => t.id)).toEqual(['c'])
  })

  it.each(['completed', 'failed'] as const)('结束事件 %s 早于发送响应，旧的 running 不能盖过空闲状态', (outcome) => {
    const running = thread('a', 'p1', NOW, { state: 'running', lastTurn: { outcome: 'failed', endedAt: NOW - 1 } })
    for (const endedAt of [NOW, NOW + 1]) {
      const idle = thread('a', 'p1', endedAt, { state: 'idle', lastTurn: { outcome, endedAt } })
      const ended = upsertThread([running], idle)
      expect(upsertThread(ended, running)).toEqual([idle])
      expect(upsertThread(ended, { ...idle, updatedAt: NOW + 2, state: 'running' })[0]?.state).toBe('running')
    }
  })

  it('一个项目最近的会话，归档的不算', () => {
    const list = [thread('b', 'p2', 5), thread('x', 'p1', 4, { archived: true }), thread('a', 'p1', 3)]
    expect(latestThreadOf(list, 'p1')).toBe('a')
    expect(latestThreadOf(list, 'p3')).toBeNull()
    expect(latestThreadOf(null, 'p1')).toBeNull()
  })

  it('有等批准的就是等批准，其次是运行中', () => {
    expect(
      threadsActivity([thread('a', 'p1', 1, { state: 'running' }), thread('b', 'p1', 2, { state: 'waiting' })]),
    ).toBe('waiting')
    expect(threadsActivity(null)).toBe('idle')
    expect(threadsActivity([], 'running')).toBe('running')
  })
})

it('项目会话按同一搜索词切范围，全部不混入归档或其他项目', () => {
  const model = threadListModel({
    threads: [
      thread('Pin', 'a', NOW, { pinned: true }),
      thread('Pin2', 'b', NOW, { pinned: true }),
      thread('pin3', 'a', NOW, { archived: true }),
      thread('other', 'a', NOW),
    ],
    drafts: [{ key: 'draft', snippet: 'Pin it', openedAt: NOW, projectId: 'a' }],
    filter: 'a',
    now: NOW,
  })
  const all = scopeThreads(model, 'all', ' pin ')
  expect(all.drafts).toHaveLength(1)
  expect(all.pinned.map((n) => n.thread.id)).toEqual(['Pin'])
  expect(all.archived).toHaveLength(0)
  expect(all.recent).toHaveLength(0)
  expect(scopeThreads(model, 'pinned', 'pin').drafts).toHaveLength(0)
  expect(scopeThreads(model, 'archivedOnly', 'PIN').archived.map((t) => t.id)).toEqual(['pin3'])
  expect(isEmptyList(scopeThreads(model, 'archivedOnly', 'other'))).toBe(true)
})
