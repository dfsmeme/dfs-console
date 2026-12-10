import { describe, expect, it } from 'vitest'
import type { ProjectSummary, ThreadSummary } from '../../../shared/api'
import { descendantsOf, groupThreads, parseCollapsedGroups, threadTree, toggleCollapsedGroup } from './thread-groups'
import { latestThreadOf, threadsActivity, upsertThread } from './threads'

function thread(
  id: string,
  projectId: string,
  updatedAt: number,
  state: ThreadSummary['state'] = 'idle',
  flags: Partial<Pick<ThreadSummary, 'pinned' | 'archived'>> = {},
): ThreadSummary {
  return {
    id,
    projectId,
    provider: 'claude',
    model: 'haiku',
    permissionMode: 'supervised',
    effort: null,
    fast: false,
    ultracode: false,
    title: id,
    createdAt: 0,
    updatedAt,
    state,
    pinned: false,
    archived: false,
    parentId: null,
    subtask: null,
    worktree: null,
    ...flags,
  }
}

function project(id: string): ProjectSummary {
  return { id, name: id, title: null, dir: `/w/${id}`, openedAt: null, problem: null }
}

const projects = [project('p1'), project('p2'), project('p3')]

describe('子对话挂在父对话下面', () => {
  const child = (id: string, parentId: string, createdAt: number, updatedAt = 1) => ({
    ...thread(id, 'p1', updatedAt),
    parentId,
    createdAt,
  })

  it('子对话按派出的先后挂在父对话下，子对话的子对话再往下挂；父对话不在列表里的照常列', () => {
    const list = [
      thread('a', 'p1', 9),
      child('a2', 'a', 2, 8),
      child('a1', 'a', 1, 3),
      child('a11', 'a1', 3),
      child('lost', 'gone', 1, 7),
    ]
    const tree = threadTree(list)
    expect(tree.map((node) => node.thread.id)).toEqual(['a', 'lost'])
    expect(tree[0]?.children.map((node) => node.thread.id)).toEqual(['a1', 'a2'])
    expect(tree[0]?.children[0]?.children.map((node) => node.thread.id)).toEqual(['a11'])
    expect(descendantsOf(tree[0] as never).map((each) => each.id)).toEqual(['a1', 'a11', 'a2'])
  })
})

describe('按工程分组的对话', () => {
  it('只列有对话的工程，有最近对话的工程在前；组里最近的在前', () => {
    const groups = groupThreads([thread('a', 'p1', 3), thread('b', 'p2', 5), thread('c', 'p1', 4)], projects)
    expect(groups.map((group) => [group.project.id, group.threads.map((t) => t.id)])).toEqual([
      ['p2', ['b']],
      ['p1', ['c', 'a']],
    ])
  })

  it('不在项目列表里的工程的对话不列', () => {
    expect(groupThreads([thread('a', 'gone', 9)], projects)).toEqual([])
  })

  it('组按最近的动静排：对话按最后一条消息，还没发消息的新对话按打开的时候', () => {
    const groups = groupThreads([thread('a', 'p1', 3), thread('b', 'p2', 9)], projects, [
      { projectId: 'p3', openedAt: 5 },
    ])
    expect(groups.map((group) => [group.project.id, group.draft])).toEqual([
      ['p2', false],
      ['p3', true],
      ['p1', false],
    ])
  })

  it('只有一个空的新对话的工程不因为是新对话就排在最前', () => {
    const groups = groupThreads([thread('a', 'p1', 8)], projects, [{ projectId: 'p2', openedAt: 2 }])
    expect(groups.map((group) => group.project.id)).toEqual(['p1', 'p2'])
  })

  it('有对话的工程里开了新对话，按两者里更近的算', () => {
    const groups = groupThreads([thread('a', 'p1', 3), thread('b', 'p2', 5)], projects, [
      { projectId: 'p1', openedAt: 7 },
    ])
    expect(groups.map((g) => [g.project.id, g.draft])).toEqual([
      ['p1', true],
      ['p2', false],
    ])
  })

  it('新对话发出第一条消息后整组不往下跳', () => {
    const before = groupThreads([thread('a', 'p1', 3)], projects, [{ projectId: 'p2', openedAt: 6 }])
    const after = groupThreads([thread('a', 'p1', 3), thread('b', 'p2', 7)], projects)
    expect(before.map((group) => group.project.id)).toEqual(['p2', 'p1'])
    expect(after.map((group) => group.project.id)).toEqual(['p2', 'p1'])
  })

  it('不在项目列表里的工程的新对话不列', () => {
    const groups = groupThreads([thread('a', 'p1', 3)], projects, [
      { projectId: 'gone', openedAt: 9 },
      { projectId: 'p3', openedAt: 4 },
    ])
    expect(groups.map((group) => [group.project.id, group.draft])).toEqual([
      ['p3', true],
      ['p1', false],
    ])
  })

  it('置顶的排在组里最上面，几个置顶的之间按最近的动静；其余照旧最近的在前', () => {
    const [group] = groupThreads(
      [
        thread('a', 'p1', 9),
        thread('b', 'p1', 2, 'idle', { pinned: true }),
        thread('c', 'p1', 5, 'idle', { pinned: true }),
        thread('d', 'p1', 7),
      ],
      projects,
    )
    expect(group.threads.map((t) => t.id)).toEqual(['c', 'b', 'a', 'd'])
  })

  it('归档的不在列表里，另列在组的 archived 里（最近的在前）；组的排序照旧算上它们', () => {
    const groups = groupThreads(
      [
        thread('a', 'p1', 3),
        thread('b', 'p1', 8, 'idle', { archived: true }),
        thread('c', 'p2', 5),
        thread('d', 'p1', 6, 'idle', { archived: true, pinned: true }),
      ],
      projects,
    )
    expect(groups.map((g) => [g.project.id, g.threads.map((t) => t.id), g.archived.map((t) => t.id)])).toEqual([
      ['p1', ['a'], ['b', 'd']],
      ['p2', ['c'], []],
    ])
  })

  it('只剩归档的对话的工程照样列出，列表是空的', () => {
    const groups = groupThreads([thread('a', 'p3', 4, 'idle', { archived: true })], projects)
    expect(groups.map((g) => [g.project.id, g.threads.length, g.archived.length])).toEqual([['p3', 0, 1]])
  })

  it('工程没有对话、只留着新对话：组里只有"新对话"那一行', () => {
    const [group] = groupThreads([], projects, [{ projectId: 'p2', openedAt: 4 }])
    expect([group.project.id, group.draft, group.threads, group.archived]).toEqual(['p2', true, [], []])
  })

  it('工程有对话也留着新对话：列"新对话"那一行；只有归档的对话也算有', () => {
    const groups = groupThreads([thread('a', 'p1', 3), thread('b', 'p2', 2, 'idle', { archived: true })], projects, [
      { projectId: 'p1', openedAt: 5 },
      { projectId: 'p2', openedAt: 4 },
    ])
    expect(groups.map((g) => [g.project.id, g.draft, g.threads.length, g.archived.length])).toEqual([
      ['p1', true, 1, 0],
      ['p2', true, 0, 1],
    ])
  })

  it('没有留着的新对话：组里没有这一行，没有对话的工程不列', () => {
    const groups = groupThreads([thread('a', 'p1', 3)], projects)
    expect(groups.map((g) => [g.project.id, g.draft])).toEqual([['p1', false]])
  })

  it('收起的组按设备记，读不出就都展开', () => {
    expect([...parseCollapsedGroups('["p1",3]')]).toEqual(['p1'])
    expect(parseCollapsedGroups('{bad').size).toBe(0)
    expect(parseCollapsedGroups(null).size).toBe(0)
    expect(toggleCollapsedGroup(new Set(), 'p1')).toBe('["p1"]')
    expect(toggleCollapsedGroup(new Set(['p1']), 'p1')).toBeNull()
  })
})

describe('对话列表', () => {
  it('换掉同一个对话，最近的在前', () => {
    const list = [thread('a', 'p1', 3), thread('b', 'p1', 2)]
    expect(upsertThread(list, thread('b', 'p1', 5)).map((t) => t.id)).toEqual(['b', 'a'])
    expect(upsertThread(null, thread('c', 'p1', 1)).map((t) => t.id)).toEqual(['c'])
  })

  it('一个工程最近的对话，归档的不算', () => {
    const list = [thread('b', 'p2', 5), thread('x', 'p1', 4, 'idle', { archived: true }), thread('a', 'p1', 3)]
    expect(latestThreadOf(list, 'p1')).toBe('a')
    expect(latestThreadOf([thread('x', 'p1', 4, 'idle', { archived: true })], 'p1')).toBeNull()
    expect(latestThreadOf(list, 'p3')).toBeNull()
    expect(latestThreadOf(null, 'p1')).toBeNull()
  })

  it('有等批准的就是等批准，其次是运行中', () => {
    expect(threadsActivity([thread('a', 'p1', 1, 'running'), thread('b', 'p1', 2, 'waiting')])).toBe('waiting')
    expect(threadsActivity([thread('a', 'p1', 1, 'running')])).toBe('running')
    expect(threadsActivity([thread('a', 'p1', 1)])).toBe('idle')
    expect(threadsActivity(null)).toBe('idle')
    expect(threadsActivity([], 'running')).toBe('running')
  })
})
