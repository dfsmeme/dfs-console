import { describe, expect, it } from 'vitest'
import type { ThreadSummary } from '../../../shared/api'
import { busyChildrenReason, busyReason } from '../../../shared/thread-actions'
import {
  busyChildrenByParent,
  canCloseThread,
  deleteConfirmText,
  draftMenuModel,
  leftoverRows,
  menuTargetValue,
  parseMenuTarget,
  threadLink,
  threadMenuModel,
} from './thread-menu'

function actions(groups: ReturnType<typeof threadMenuModel>) {
  return groups.map((group) => group.map((entry) => entry.action))
}

describe('会话的右键菜单', () => {
  it('有子会话在跑时归档和删除灰掉，写明先停下哪几个', () => {
    const summary = (id: string, parentId: string | null, state: ThreadSummary['state']) =>
      ({ id, title: id, parentId, state }) as ThreadSummary
    const threads = [
      summary('p', null, 'idle'),
      summary('a', 'p', 'idle'),
      summary('b', 'p', 'running'),
      summary('a1', 'a', 'waiting'),
      summary('x', null, 'running'),
    ]
    const busy = busyChildrenByParent(threads)
    const titles = busy.get('p') ?? []
    expect(titles).toEqual(['b', 'a1'])
    const entries = threadMenuModel({ state: 'idle', pinned: false, archived: false }, titles).flat()
    expect(entries.find((entry) => entry.action === 'delete')?.disabled).toBe(busyChildrenReason(titles, 'delete'))
    expect(busyChildrenReason(titles, 'archive')).toBe('子会话正在运行，请先停止再归档：「b」、「a1」')
    expect(busy.get('a')).toEqual(['a1'])
    expect(canCloseThread(threads[0], titles)).toBe(false)
  })

  it('行尾关闭只给能归档的普通会话，已归档的中间层也不能漏掉等待中的子会话', () => {
    const thread = { id: 'p', state: 'idle', pinned: true, archived: false } as ThreadSummary
    const child = { ...thread, id: 'a', parentId: 'p', archived: true }
    const waiting = { ...thread, id: 'b', parentId: 'a', state: 'waiting' } as const
    const busy = busyChildrenByParent([thread, child, waiting])
    expect(canCloseThread(thread, busy.get(thread.id))).toBe(false)
    expect(canCloseThread(thread)).toBe(true)
    expect(canCloseThread(child)).toBe(false)
    expect(canCloseThread(waiting)).toBe(false)
    expect(canCloseThread({ ...thread, historyThrough: 1 })).toBe(false)
  })

  it('按故事的次序分组：新标签页打开；重命名、置顶；只看这个项目、开新会话、复制链接；归档、删除', () => {
    expect(actions(threadMenuModel({ state: 'idle', pinned: false, archived: false }))).toEqual([
      ['open-tab'],
      ['rename', 'retitle', 'pin'],
      ['only-project', 'new-thread', 'copy-link'],
      ['archive', 'delete'],
    ])
  })

  it('不可新开时仍能看项目会话、复制旧会话链接', () => {
    const groups = threadMenuModel({ state: 'idle', pinned: false, archived: false }, [], { canStart: false })
    expect(actions(groups)[2]).toEqual(['only-project', 'copy-link'])
  })

  it('做完已看的多一项标为未看；已经在筛选这个项目时没有只看这个项目', () => {
    const facts = { filtered: true, canUnseen: true }
    expect(actions(threadMenuModel({ state: 'idle', pinned: false, archived: false }, [], facts))).toEqual([
      ['open-tab'],
      ['rename', 'retitle', 'pin', 'mark-unseen'],
      ['new-thread', 'copy-link'],
      ['archive', 'delete'],
    ])
  })

  it('出错停下、还没点过知道了的，最后一组多一项知道了', () => {
    const groups = threadMenuModel({ state: 'idle', pinned: false, archived: false }, [], { canDismiss: true })
    expect(actions(groups)[3]).toEqual(['dismiss', 'archive', 'delete'])
  })

  it('已置顶的是取消置顶；归档的是取消归档，不出置顶', () => {
    expect(actions(threadMenuModel({ state: 'idle', pinned: true, archived: false }))[1]).toEqual([
      'rename',
      'retitle',
      'unpin',
    ])
    expect(actions(threadMenuModel({ state: 'idle', pinned: true, archived: true }))).toEqual([
      ['open-tab'],
      ['rename'],
      ['only-project', 'new-thread', 'copy-link'],
      ['unarchive', 'delete'],
    ])
  })

  it('运行中、等批准的归档和删除灰掉，写原因；别的项照常', () => {
    for (const state of ['running', 'waiting'] as const) {
      const entries = threadMenuModel({ state, pinned: false, archived: false }).flat()
      const disabled = Object.fromEntries(entries.map((entry) => [entry.action, entry.disabled]))
      expect(disabled).toEqual({
        'open-tab': null,
        rename: null,
        retitle: null,
        pin: null,
        'only-project': null,
        'new-thread': null,
        'copy-link': null,
        archive: busyReason(state, 'archive'),
        delete: busyReason(state, 'delete'),
      })
    }
    expect(busyReason('running', 'delete')).toBe('助手正在运行，请先停止再删除')
    expect(busyReason('waiting', 'archive')).toBe('助手正在等待批准或回答，请先停止再归档')
    expect(busyReason('idle', 'delete')).toBeNull()
  })

  it('草稿只有一项"放弃草稿"', () => {
    expect(draftMenuModel()).toEqual([[{ action: 'discard-draft', label: '放弃草稿', disabled: null }]])
  })

  it('菜单挂在哪一行：会话和新会话的值互相转换，认不出的不算', () => {
    expect(parseMenuTarget(menuTargetValue({ kind: 'thread', threadId: 'thr_1:x' }))).toEqual({
      kind: 'thread',
      threadId: 'thr_1:x',
    })
    expect(parseMenuTarget(menuTargetValue({ kind: 'draft', projectId: 'prj_1' }))).toEqual({
      kind: 'draft',
      projectId: 'prj_1',
    })
    for (const bad of [null, '', 'thread:', 'other:x', 'nocolon']) expect(parseMenuTarget(bad)).toBeNull()
  })

  it('复制的链接是这个会话的完整地址；删除的确认写标题和会丢什么', () => {
    expect(threadLink('thr_1', 'https://box.tail.ts.net')).toBe('https://box.tail.ts.net/t/thr_1')
    expect(deleteConfirmText('换字幕颜色')).toEqual({
      title: '删除「换字幕颜色」？',
      description: '会话的消息和撤销记录将被删除，无法恢复；工程中的文件不受影响',
    })
    expect(deleteConfirmText('改片头', { branch: 'dfs/thr_1', removed: true }).description).toBe(
      '会话的消息、撤销记录、工作树和分支 dfs/thr_1 将被删除，无法恢复；主目录中的文件不受影响',
    )
    expect(deleteConfirmText('改片头', { branch: 'dfs/thr_1', removed: false }).description).toBe(
      '会话的消息和撤销记录将被删除，无法恢复；工程中的文件不受影响',
    )
  })

  it('工作树里没合回去的改动按提交和没提交的文件各一行，列不全的写总数', () => {
    expect(
      leftoverRows({
        branch: 'dfs/thr_1',
        dir: '/w',
        commits: ['abc1234 改片头'],
        commitCount: 1,
        uncommitted: ['M index.html'],
        uncommittedCount: 25,
      }),
    ).toEqual([
      { key: 'commits', text: '1 个提交未合并', items: ['abc1234 改片头'] },
      { key: 'uncommitted', text: '25 个文件的改动未提交', items: ['M index.html', '等 25 个'] },
    ])
  })
})
