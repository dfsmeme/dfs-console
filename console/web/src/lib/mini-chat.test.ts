import { describe, expect, it } from 'vitest'
import type { ThreadItem } from '../../../shared/api'
import { firstSentence } from '../../../shared/first-sentence'
import { lastReplyLead, miniAnchor, miniLines, miniRows as rowsOf } from './mini-chat'
import { EMPTY_THREAD, type TimelineEntry } from './thread-state'

function item(key: string, data: ThreadItem, turnId = 'turn'): TimelineEntry {
  return { key, kind: 'item', itemId: key, turnId, item: data }
}

const miniRows = (entries: TimelineEntry[]) => rowsOf({ entries, runningTurn: 'turn', turnTimes: {} })

const user = (key: string, text: string) => item(key, { type: 'user', text })
const reply = (key: string, text: string) => item(key, { type: 'assistant', text, streaming: false })
const command = (key: string) =>
  item(key, { type: 'command', command: 'ls', output: '', exitCode: 0, status: 'completed' })
const reasoning = (key: string) => item(key, { type: 'reasoning', text: '想一想', streaming: false })

function approval(key: string, resolved: boolean, turnId = 'turn'): TimelineEntry {
  return {
    key,
    kind: 'approval',
    approvalId: key,
    requestedAt: 0,
    request: { kind: 'command', command: 'rm -rf out', cwd: null, reason: null, turnId } as never,
    resolution: resolved ? { decision: 'accept', feedback: null } : null,
  }
}

describe('miniRows', () => {
  it('同组多个提问的写回记录各自有键，独立待办均保留', () => {
    const note = { taskId: 't1', threadId: 'thr_child', title: '镜头', status: 'question' } as const
    const rows = miniRows([
      item('u', { type: 'user', text: '', subtasks: [note, note] }),
      approval('first', false),
      approval('second', false),
    ])
    const cards = rows[0]?.kind === 'user' ? rows[0].cards : []
    expect(cards).toHaveLength(2)
    expect(new Set(cards.map((card) => card.key)).size).toBe(2)
    expect(rows.slice(1)).toMatchObject([
      { kind: 'approval', key: 'first' },
      { kind: 'approval', key: 'second' },
    ])
  })

  it('负责人的话、助手的回复照排，连着的工具调用合成一行、数工具不数思考', () => {
    const rows = miniRows([
      user('u1', '把第 4 条改短'),
      reasoning('r1'),
      command('c1'),
      approval('a1', true),
      command('c2'),
      reply('m1', '改好了。'),
      command('c3'),
    ])
    expect(rows.map((row) => [row.kind, row.kind === 'tools' ? row.count : row.key])).toEqual([
      ['user', 'u1'],
      ['tools', 2],
      ['reply', 'm1'],
      ['tools', 1],
    ])
  })

  it('只有思考的一段不出"用了 n 个工具"', () => {
    expect(miniRows([user('u1', '看看'), reasoning('r1'), reply('m1', '好')]).map((row) => row.kind)).toEqual([
      'user',
      'reply',
    ])
  })

  it('交接卡片只写标题，插件卡片、改动写成一行标题', () => {
    const rows = miniRows([
      item('u1', {
        type: 'user',
        text: '按这个改',
        cards: [{ title: '审片批注 · 开场 · 2 条', text: '全文' }],
      }),
      item('k1', {
        type: 'card',
        plugin: 'styles',
        window: 'styles.proposal',
        key: null,
        params: {},
        title: '风格提议',
      }),
      {
        key: 'ch1',
        kind: 'changes',
        turnId: 'turn',
        files: [{ path: 'a.tsx' }, { path: 'b.tsx' }] as never,
        ownerEdits: [],
        uncertain: [],
        plugins: [],
        undone: false,
        kept: [],
      },
    ])
    expect(rows).toEqual([
      {
        kind: 'user',
        key: 'u1',
        text: '按这个改',
        cards: [{ key: 'card-0', title: '审片批注 · 开场 · 2 条' }],
        steer: false,
      },
      { kind: 'card', key: 'k1', title: '风格提议' },
      { kind: 'card', key: 'ch1', title: '已修改 2 个文件' },
    ])
  })
})

describe('miniRows 按轮', () => {
  const t1 = [
    item('u1', { type: 'user', text: '先定开场' }, 't1'),
    item('c1', { type: 'command', command: 'ls', output: '', exitCode: 0, status: 'completed' }, 't1'),
    item('m1', { type: 'assistant', text: '我先看看。', streaming: false }, 't1'),
    item('c2', { type: 'command', command: 'ls', output: '', exitCode: 0, status: 'completed' }, 't1'),
    item('m2', { type: 'assistant', text: '开场定好了。', streaming: false }, 't1'),
  ]
  const t2 = [
    item('u2', { type: 'user', text: '再改结尾' }, 't2'),
    item('c3', { type: 'command', command: 'ls', output: '', exitCode: 0, status: 'completed' }, 't2'),
    item('m3', { type: 'assistant', text: '在改。', streaming: false }, 't2'),
  ]
  const turnTimes = { t1: { startedAt: 0, endedAt: 4000, outcome: 'completed' as const } }

  it('结束的轮次过程收成一行，留负责人的话和最后一条回复；正在跑的一轮照排', () => {
    const rows = rowsOf({ entries: [...t1, ...t2], runningTurn: 't2', turnTimes })
    expect(rows.map((row) => row.key)).toEqual(['u1', 'fold:t1', 'm2', 'u2', 'c3', 'm3'])
    const fold = rows[1]
    expect(fold?.kind === 'fold' && fold.fold.durationMs).toBe(4000)
    expect(fold?.kind === 'fold' && fold.rows.map((row) => [row.kind, row.key])).toEqual([
      ['tools', 'c1'],
      ['reply', 'm1'],
      ['tools', 'c2'],
    ])
  })

  it('点开的轮次把过程排在那一行下面', () => {
    const rows = rowsOf({ entries: t1, runningTurn: null, turnTimes })
    expect(miniLines(rows, new Set()).map((line) => line.row.key)).toEqual(['u1', 'fold:t1', 'm2'])
    expect(miniLines(rows, new Set(['t1'])).map((line) => [line.row.key, line.nested])).toEqual([
      ['u1', false],
      ['fold:t1', false],
      ['c1', true],
      ['m1', true],
      ['c2', true],
      ['m2', false],
    ])
  })

  it('等批准、等回答的卡片不收进那一行', () => {
    const rows = rowsOf({ entries: [...t1, approval('a1', false, 't1')], runningTurn: null, turnTimes })
    expect(rows.map((row) => row.kind)).toEqual(['user', 'fold', 'reply', 'approval'])
  })

  it('停下的轮次不另写"已停止"，那一行写着', () => {
    const stop: TimelineEntry = {
      key: 's1',
      kind: 'turn',
      turnId: 't1',
      event: { type: 'interrupted', turnId: 't1', reason: null },
    } as never
    const rows = rowsOf({
      entries: [...t1, stop],
      runningTurn: null,
      turnTimes: { t1: { startedAt: 0, endedAt: 1000, outcome: 'interrupted' } },
    })
    expect(rows.map((row) => row.kind)).toEqual(['user', 'fold', 'reply'])
  })
})

describe('firstSentence', () => {
  it('取最后一条回复的头一句，去掉 Markdown 的记号', () => {
    expect(firstSentence('## 改好了\n第二行')).toBe('改好了')
    expect(firstSentence('把**第 4 条**改短了。还调了字号。')).toBe('把第 4 条改短了。')
    expect(firstSentence('\n\n- 看了 `hook.tsx`，没问题! 下一步')).toBe('看了 hook.tsx，没问题!')
    expect(firstSentence('Done. Next step')).toBe('Done.')
    expect(firstSentence('版本 1.5 已经装好')).toBe('版本 1.5 已经装好')
    expect(firstSentence('```\ncode\n```')).toBe('code')
  })

  it('没有回复时是 null', () => {
    expect(lastReplyLead(EMPTY_THREAD)).toBeNull()
    expect(
      lastReplyLead({ ...EMPTY_THREAD, entries: [reply('m1', '第一条。'), user('u1', '嗯'), reply('m2', '   ')] }),
    ).toBe('第一条。')
  })
})

describe('miniAnchor', () => {
  it('从看着的那条往前找会话栏里有的一条', () => {
    const rows = miniRows([user('u1', 'a'), command('c1'), reply('m1', 'b'), reply('m2', 'c')])
    expect(miniAnchor(rows, 2, (key) => key === 'u1' || key === 'm2')).toBe('u1')
    expect(miniAnchor(rows, 3, (key) => key === 'm2')).toBe('m2')
    expect(miniAnchor(rows, 3, () => false)).toBeNull()
  })
})

it('小会话里的引用标题带同一返回位置，不带卡片正文', () => {
  const source = { window: 'storyboard', params: { panel: 'p01' } } as const
  const rows = miniRows([item('u', { type: 'user', text: '', cards: [{ title: 'Panel', text: 'body', source }] })])
  expect(rows[0]?.kind === 'user' && rows[0].cards).toEqual([{ key: 'card-0', title: 'Panel', source }])
})
