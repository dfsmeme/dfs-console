import { describe, expect, it } from 'vitest'
import type { ThreadItem } from '../../../shared/api'
import { firstSentence } from '../../../shared/first-sentence'
import { lastReplyLead, miniAnchor, miniRows, shownMiniRows } from './mini-chat'
import { EMPTY_THREAD, type TimelineEntry } from './thread-state'

function item(key: string, data: ThreadItem): TimelineEntry {
  return { key, kind: 'item', itemId: key, turnId: 'turn', item: data }
}

const user = (key: string, text: string) => item(key, { type: 'user', text })
const reply = (key: string, text: string) => item(key, { type: 'assistant', text, streaming: false })
const command = (key: string) =>
  item(key, { type: 'command', command: 'ls', output: '', exitCode: 0, status: 'completed' })
const reasoning = (key: string) => item(key, { type: 'reasoning', text: '想一想', streaming: false })

function approval(key: string, resolved: boolean): TimelineEntry {
  return {
    key,
    kind: 'approval',
    approvalId: key,
    requestedAt: 0,
    request: { kind: 'command', command: 'rm -rf out', cwd: null, reason: null, turnId: 'turn' } as never,
    resolution: resolved ? { decision: 'accept', feedback: null } : null,
  }
}

describe('miniRows', () => {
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

  it('等着的批准、提问放进列表，处理过的算一步', () => {
    const rows = miniRows([user('u1', '删掉 out'), approval('a1', false)])
    expect(rows.map((row) => row.kind)).toEqual(['user', 'approval'])
  })

  it('往上滚时多给一页，最新的在最后', () => {
    const rows = miniRows(Array.from({ length: 5 }, (_, index) => user(`u${index}`, `第 ${index} 条`)))
    expect(shownMiniRows(rows, 2).map((row) => row.key)).toEqual(['u3', 'u4'])
    expect(shownMiniRows(rows, 10)).toHaveLength(5)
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
  it('从看着的那条往前找对话栏里有的一条', () => {
    const rows = miniRows([user('u1', 'a'), command('c1'), reply('m1', 'b'), reply('m2', 'c')])
    expect(miniAnchor(rows, 2, (key) => key === 'u1' || key === 'm2')).toBe('u1')
    expect(miniAnchor(rows, 3, (key) => key === 'm2')).toBe('m2')
    expect(miniAnchor(rows, 3, () => false)).toBeNull()
  })
})
