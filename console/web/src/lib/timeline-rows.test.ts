import { describe, expect, it } from 'vitest'
import type { ThreadEvent, ThreadItem, TurnEvent } from '../../../shared/api'
import { approvalChanged, composerMode, heldOutcome, initialApprovalDraft } from './composer-mode'
import { miniRows } from './mini-chat'
import { applyEvent, applyMessages, EMPTY_THREAD, isPendingApproval, type ThreadState } from './thread-state'
import {
  buildTimelineRows,
  foldLabel,
  formatDuration,
  groupWorkRows,
  stoppedLabel,
  type TimelineRow,
  timelineInfo,
} from './timeline-rows'

let seq = 0

function item(turnId: string, itemId: string, data: ThreadItem, at = 0): ThreadEvent {
  return { seq: ++seq, threadId: 't', kind: 'item', itemId, turnId, at, data }
}

function turn(turnId: string, data: TurnEvent, at: number): ThreadEvent {
  return { seq: ++seq, threadId: 't', kind: 'turn', itemId: `${turnId}:${data.type}`, turnId, at, data }
}

function build(events: ThreadEvent[]): ThreadState {
  return events.reduce(applyEvent, EMPTY_THREAD)
}

function describeRows(rows: TimelineRow[]) {
  return rows.map((row) => (row.kind === 'entry' ? row.entry.key : row.key))
}

const command = (status: 'running' | 'completed'): ThreadItem => ({
  type: 'command',
  command: 'ls',
  output: '',
  exitCode: status === 'completed' ? 0 : null,
  status,
})

describe('buildTimelineRows', () => {
  it('派子任务的卡片不收进"用时"，也不和别的工具调用合成一组', () => {
    const delegate = (id: string): ThreadItem => ({
      type: 'tool',
      name: 'console/delegate_task',
      input: '{"task":"设计第 1 条"}',
      output: `{"taskId":"task_${id}","threadId":"thr_${id}"}`,
      status: 'completed',
    })
    const state = build([
      turn('r1', { type: 'started' }, 1_000),
      item('r1', 'u1', { type: 'user', text: '分两半做' }),
      item('r1', 'c1', command('completed')),
      item('r1', 'd1', delegate('1')),
      item('r1', 'd2', delegate('2')),
      item('r1', 'a1', { type: 'assistant', text: '派出去了', streaming: false }),
      turn('r1', { type: 'completed' }, 9_000),
    ])
    const rows = groupWorkRows(buildTimelineRows(state, new Set()), null)
    expect(describeRows(rows)).toEqual(['item:u1', 'fold:r1', 'item:d1', 'item:d2', 'item:a1'])
  })

  it('结束的一轮把工具调用和中间的话收进"用时"，最后的回复和改动留在外面', () => {
    const state = build([
      turn('r1', { type: 'started' }, 1_000),
      item('r1', 'u1', { type: 'user', text: '改小标注' }),
      item('r1', 'a1', { type: 'assistant', text: '先看看', streaming: false }),
      item('r1', 'c1', command('completed')),
      item('r1', 'a2', { type: 'assistant', text: '改好了', streaming: false }),
      turn('r1', { type: 'changes', files: [], ownerEdits: [] }, 64_000),
      turn('r1', { type: 'completed' }, 64_000),
    ])
    const rows = buildTimelineRows(state, new Set())
    expect(describeRows(rows)).toEqual(['item:u1', 'fold:r1', 'item:a2', 'changes:r1'])
    const fold = rows[1]
    expect(fold.kind === 'fold' && foldLabel(fold)).toBe('用时 1 分 3 秒')
    const expanded = buildTimelineRows(state, new Set(['r1']))
    expect(describeRows(expanded)).toEqual(['item:u1', 'fold:r1', 'item:a1', 'item:c1', 'item:a2', 'changes:r1'])
    expect(expanded[1]).toMatchObject({ expanded: true })
  })

  it('原生生图结果留在对话里，不与普通工具一起收起', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'c1', command('completed')),
      item('r1', 'image', { type: 'tool', name: 'image_gen.imagegen', input: '', output: '', status: 'completed' }),
      turn('r1', { type: 'completed' }, 1000),
    ])
    expect(describeRows(groupWorkRows(buildTimelineRows(state, new Set()), null))).toEqual(['fold:r1', 'item:image'])
  })

  it('没有可收的就不出折叠行', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', { type: 'user', text: 'hi' }),
      item('r1', 'a1', { type: 'assistant', text: 'hello', streaming: false }),
      turn('r1', { type: 'completed' }, 1_000),
    ])
    expect(describeRows(buildTimelineRows(state, new Set()))).toEqual(['item:u1', 'item:a1'])
  })

  it('进行中的一轮不收', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', { type: 'user', text: 'hi' }),
      item('r1', 'c1', command('running')),
    ])
    expect(describeRows(buildTimelineRows(state, new Set()))).toEqual(['item:u1', 'item:c1'])
  })

  it('等批准时从最早那条请求起算等待时长，批完就不记', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', { type: 'user', text: 'hi' }),
      { ...approvalEvent('p1', null), at: 7_000 },
      { ...approvalEvent('p2', null), at: 9_000 },
    ])
    expect(timelineInfo(state).waitingSince).toBe(7_000)
    const answered = [approvalEvent('p1', null, 'accept'), approvalEvent('p2', null, 'accept')].reduce(
      applyEvent,
      state,
    )
    expect(timelineInfo(answered).waitingSince).toBeNull()
  })

  it('一轮的图标和时间只写一次：收起时并进"用时"，展开后留给最后的回复，进行中写在第一段', () => {
    const say = (text: string): ThreadItem => ({ type: 'assistant', text, streaming: false })
    const running = build([
      turn('r1', { type: 'started' }, 1_000),
      item('r1', 'u1', { type: 'user', text: '改小标注' }),
      item('r1', 'a1', say('先看看'), 2_000),
      item('r1', 'c1', command('completed')),
      item('r1', 'a2', say('改好了'), 3_000),
    ])
    const heads = (state: ThreadState, expanded = new Set<string>()) =>
      buildTimelineRows(state, expanded).flatMap((row) =>
        row.kind === 'fold' ? [['fold', row.reply?.at]] : row.kind === 'entry' && row.head ? [[row.key, row.head]] : [],
      )
    expect(heads(running)).toEqual([['item:a1', 'own']])
    const done = applyEvent(running, turn('r1', { type: 'completed' }, 4_000))
    expect(heads(done)).toEqual([
      ['fold', 3_000],
      ['item:a2', 'fold'],
    ])
    expect(heads(done, new Set(['r1']))).toEqual([
      ['fold', undefined],
      ['item:a2', 'own'],
    ])
  })

  it('待批请求保留，结束后收起已处理的请求，展开仍能看到结果', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', { type: 'user', text: 'hi' }),
      approvalEvent('p1', null),
    ])
    expect(describeRows(buildTimelineRows(state, new Set()))).toEqual(['item:u1', 'approval:p1'])
    const resolved = [
      approvalEvent('p1', null, 'accept'),
      item('r1', 'a1', { type: 'assistant', text: 'ok', streaming: false }),
      turn('r1', { type: 'completed' }, 2_000),
    ].reduce(applyEvent, state)
    expect(describeRows(buildTimelineRows(resolved, new Set()))).toEqual(['item:u1', 'fold:r1', 'item:a1'])
    expect(buildTimelineRows(resolved, new Set(['r1']))[2]).toMatchObject({
      entry: { resolution: { decision: 'accept' } },
    })
  })

  it('停止的一轮只留一行：已停止、用了多久、做完的步骤保留', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', { type: 'user', text: 'hi' }),
      item('r1', 'c1', command('completed')),
      turn('r1', { type: 'interrupted', reason: null }, 3_000),
    ])
    const rows = buildTimelineRows(state, new Set())
    expect(describeRows(rows)).toEqual(['item:u1', 'fold:r1'])
    const fold = rows[1]
    expect(fold.kind === 'fold' && foldLabel(fold)).toBe('已停止（3 秒），已完成的步骤保留')
  })

  it('停止的原因写在同一行；没有可收的步骤时提示单独一行', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', { type: 'user', text: 'hi' }),
      item('r1', 'c1', command('completed')),
      turn('r1', { type: 'interrupted', reason: '工作台退出了' }, 3_000),
      turn('r2', { type: 'started' }, 4_000),
      item('r2', 'u2', { type: 'user', text: 'again' }),
      turn('r2', { type: 'interrupted', reason: null }, 5_000),
    ])
    const rows = buildTimelineRows(state, new Set())
    expect(describeRows(rows)).toEqual(['item:u1', 'fold:r1', 'item:u2', 'turn:r2'])
    const fold = rows[1]
    expect(fold.kind === 'fold' && foldLabel(fold)).toBe('已停止（3 秒，工作台退出了），已完成的步骤保留')
    expect(stoppedLabel([null])).toBe('已停止，已完成的步骤保留')
  })
})

function approvalEvent(
  approvalId: string,
  itemId: string | null,
  decision?: 'accept' | 'decline' | 'cancel' | 'expired',
): ThreadEvent {
  return {
    seq: ++seq,
    threadId: 't',
    kind: 'approval',
    itemId: approvalId,
    turnId: 'r1',
    at: 0,
    data: decision
      ? { state: 'resolved', decision, feedback: decision === 'decline' ? '先别动' : null }
      : { state: 'pending', turnId: 'r1', itemId, kind: 'command', command: 'ls', cwd: null, reason: null },
  }
}

describe('批准和它对应的工具调用', () => {
  const held = { ...initialApprovalDraft('p1', true), held: 'local' as const }

  it('暂存跟到同一轮的下一项，全部批准才发，原轮结束或被换掉就保留文字', () => {
    const state = build([turn('r1', { type: 'started' }, 0), approvalEvent('p1', null)])
    expect(heldOutcome(held, 'p1', state, 'r1')).toBeNull()
    const accepted = applyEvent(state, approvalEvent('p1', null, 'accept'))
    const sent = heldOutcome(held, null, accepted, 'r1')
    expect(sent).toBe('send')
    expect(approvalChanged(held, null, true, sent)).toEqual(initialApprovalDraft(null))
    expect(heldOutcome(held, null, accepted, null)).toBe('ended')
    const second = applyEvent(accepted, approvalEvent('p2', null))
    const result = heldOutcome(held, 'p2', second, 'r1')
    expect(result).toBe('wait')
    const next = approvalChanged(held, 'p2', true, result)
    expect(composerMode(next, true)).toBe('held')
    const done = applyEvent(second, approvalEvent('p2', null, 'accept'))
    expect(heldOutcome(next, null, done, 'r1')).toBe('send')
    expect(heldOutcome(held, null, done, 'r1')).toBe('send')
    const changed = applyEvent(done, turn('r2', { type: 'started' }, 100))
    expect(heldOutcome(held, 'p3', changed, 'r2')).toBe('ended')
  })

  it('补发中有拒绝、取消或作废，后续批准也不发暂存，只有当前请求能回应', () => {
    const state = build([turn('r1', { type: 'started' }, 0), approvalEvent('p1', null)])
    expect(heldOutcome(held, null, EMPTY_THREAD, null)).toBe('declined')
    for (const decision of ['decline', 'cancel', 'expired'] as const) {
      const rejected = applyEvent(state, approvalEvent('p1', null, decision))
      expect(heldOutcome(held, null, rejected, 'r1')).toBe('declined')
      const events = [
        approvalEvent('p1', null, 'accept'),
        approvalEvent('p2', null),
        approvalEvent('p2', null, decision),
      ]
      const caughtUp = applyMessages(state, [{ kind: 'backlog', seq, events }])
      expect(heldOutcome(held, null, caughtUp, 'r1')).toBe('declined')
      const next = applyEvent(caughtUp, approvalEvent('p3', null))
      expect(timelineInfo(next).pending.map((entry) => entry.approvalId)).toEqual(['p3'])
      expect(isPendingApproval(next, 'p1')).toBe(false)
      expect(isPendingApproval(next, 'p3')).toBe(true)
      const result = heldOutcome(held, 'p3', next, 'r1')
      expect(composerMode(approvalChanged(held, 'p3', true, result), true)).toBe('choose')
    }
  })

  it('等待时只画批准卡，处理后工具行带着结果回来', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', { type: 'user', text: 'hi' }),
      item('r1', 'c1', command('running')),
      approvalEvent('p1', 'c1'),
    ])
    expect(describeRows(buildTimelineRows(state, new Set()))).toEqual(['item:u1', 'approval:p1'])
    expect(miniRows(state).map((row) => row.kind)).toEqual(['user', 'approval'])
    const rejected = applyEvent(state, approvalEvent('p1', null, 'decline'))
    expect(miniRows(rejected).at(-1)).toMatchObject({ kind: 'tools', count: 0, unapproved: 1 })
    const rows = buildTimelineRows(rejected, new Set())
    expect(describeRows(rows)).toEqual(['item:u1', 'item:c1'])
    expect(rows[1]).toMatchObject({ approval: { resolution: { decision: 'decline' } } })
  })

  it('处理过以后合成一行：不再单列"已批准"，结果标在工具调用那一行上', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', { type: 'user', text: 'hi' }),
      item('r1', 'c1', command('running')),
      approvalEvent('p1', 'c1'),
      approvalEvent('p1', null, 'accept'),
      item('r1', 'c1', command('completed')),
      turn('r1', { type: 'completed' }, 2_000),
    ])
    const rows = buildTimelineRows(state, new Set(['r1']))
    expect(describeRows(rows)).toEqual(['item:u1', 'fold:r1', 'item:c1'])
    expect(rows[2]).toMatchObject({ approval: { resolution: { decision: 'accept' } } })
  })

  it('找不到对应工具调用的批准照旧单列一行', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', { type: 'user', text: 'hi' }),
      approvalEvent('p1', 'gone'),
      approvalEvent('p1', null, 'decline'),
      turn('r1', { type: 'completed' }, 2_000),
    ])
    expect(describeRows(buildTimelineRows(state, new Set(['r1'])))).toEqual(['item:u1', 'fold:r1', 'approval:p1'])
  })
})

describe('没赶上的插话', () => {
  it('原来插话的位置不再占一行，说明挂在重新发出的那条消息上', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', { type: 'user', text: '先做这个' }),
      item('r1', 'user:s1', { type: 'user', text: '最后再加一句', steer: 'resent' }),
      item('r1', 'a1', { type: 'assistant', text: '做好了', streaming: false }),
      turn('r1', { type: 'completed' }, 1_000),
      turn('r2', { type: 'started' }, 1_000),
      item('r2', 'user:r2', { type: 'user', text: '最后再加一句' }),
    ])
    const rows = buildTimelineRows(state, new Set())
    expect(describeRows(rows)).toEqual(['item:u1', 'item:a1', 'item:user:r2'])
    expect(rows.find((row) => row.key === 'item:user:r2')).toMatchObject({ resent: true })
    expect(rows.find((row) => row.key === 'item:u1')).not.toHaveProperty('resent')
  })

  it('带交接卡片的插话按卡片全文和写的话一起认，只写了卡片的不会认错', () => {
    const card = { title: '审片批注 · C8', text: '审片批注：C8' }
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', { type: 'user', text: '先做这个' }),
      item('r1', 'user:s1', { type: 'user', text: '', card, steer: 'resent' }),
      turn('r1', { type: 'completed' }, 1_000),
      turn('r2', { type: 'started' }, 1_000),
      item('r2', 'user:r2', { type: 'user', text: '', card: { title: 'x', text: '别的卡片' } }),
      turn('r2', { type: 'completed' }, 2_000),
      turn('r3', { type: 'started' }, 2_000),
      item('r3', 'user:r3', { type: 'user', text: '', card }),
    ])
    const rows = buildTimelineRows(state, new Set())
    expect(rows.find((row) => row.key === 'item:user:r2')).not.toHaveProperty('resent')
    expect(rows.find((row) => row.key === 'item:user:r3')).toMatchObject({ resent: true })
  })
})

describe('折叠行的位置', () => {
  it('照 T3 放在用户消息后面，哪怕留在外面的回复在工具调用前面', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', { type: 'user', text: 'hi' }),
      item('r1', 'a1', { type: 'assistant', text: '我先看看', streaming: false }),
      item('r1', 'c1', command('completed')),
      turn('r1', { type: 'interrupted', reason: null }, 76_000),
    ])
    expect(describeRows(buildTimelineRows(state, new Set()))).toEqual(['item:u1', 'fold:r1', 'item:a1'])
  })
})

describe('formatDuration', () => {
  it('按秒、分、小时写', () => {
    expect(formatDuration(400)).toBe('不足 1 秒')
    expect(formatDuration(45_000)).toBe('45 秒')
    expect(formatDuration(120_000)).toBe('2 分钟')
    expect(formatDuration(3_723_000)).toBe('1 小时 2 分')
  })
})

function questionEvent(
  approvalId: string,
  answers?: { picked: string[]; other: string | null; note: string | null }[],
): ThreadEvent {
  return {
    seq: ++seq,
    threadId: 't',
    kind: 'approval',
    itemId: approvalId,
    turnId: 'r1',
    at: 3_000,
    data: answers
      ? { state: 'resolved', decision: 'accept', feedback: null, answers }
      : {
          state: 'pending',
          turnId: 'r1',
          itemId: 'toolu_q',
          kind: 'question',
          questions: [
            {
              header: '风格',
              question: '用哪种？',
              multiSelect: false,
              options: [{ label: '科技蓝', description: '' }],
            },
          ],
        },
  }
}

describe('问题卡片', () => {
  it('等回答和等批准一起时，从最早的一条起算等待时长', () => {
    const asking = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', { type: 'user', text: '先选风格' }),
      questionEvent('q1'),
    ])
    expect(timelineInfo(asking).waitingSince).toBe(3_000)
    expect(timelineInfo(applyEvent(asking, { ...approvalEvent('p1', null), at: 9_000 })).waitingSince).toBe(3_000)
  })

  it('答完的问题记着回答，这一轮结束后也不收进"工作了 X"', () => {
    const answers = [{ picked: ['科技蓝'], other: null, note: null }]
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', { type: 'user', text: '先选风格' }),
      questionEvent('q1'),
      questionEvent('q1', answers),
      item('r1', 'c1', command('completed')),
      item('r1', 'a1', { type: 'assistant', text: '好，用科技蓝', streaming: false }),
      turn('r1', { type: 'completed' }, 9_000),
    ])
    const rows = buildTimelineRows(state, new Set())
    expect(describeRows(rows)).toEqual(['item:u1', 'fold:r1', 'approval:q1', 'item:a1'])
    expect(rows[2]).toMatchObject({ entry: { resolution: { decision: 'accept', answers } } })
  })
})

describe('groupWorkRows', () => {
  const user: ThreadItem = { type: 'user', text: '做分镜' }
  const say = (text: string): ThreadItem => ({ type: 'assistant', text, streaming: false })

  it('两段回复之间连续两步以上的工作收成一行，只有一步的不收', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', user),
      item('r1', 'a1', say('先找素材')),
      item('r1', 'c1', command('completed')),
      item('r1', 'c2', command('completed')),
      item('r1', 'a2', say('找到了')),
      item('r1', 'c3', command('running')),
    ])
    const rows = groupWorkRows(buildTimelineRows(state, new Set()), 'r1')
    expect(describeRows(rows)).toEqual(['item:u1', 'item:a1', 'work:item:c1', 'item:a2', 'item:c3'])
    expect(rows[2]).toMatchObject({ kind: 'work', live: false })
  })

  it('这一轮正在做、后面没有别的的那一段算正在进行', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', user),
      item('r1', 'c1', command('completed')),
      item('r1', 'c2', command('running')),
    ])
    const rows = groupWorkRows(buildTimelineRows(state, new Set()), 'r1')
    expect(rows.at(-1)).toMatchObject({ kind: 'work', live: true })
    expect(rows.at(-1)?.kind === 'work' && rows.at(-1)).toMatchObject({
      rows: [{ key: 'item:c1' }, { key: 'item:c2' }],
    })
  })

  it('夹着别轮迟到的条目时只把当前轮最后一组标成进行中', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'a', command('completed')),
      item('r1', 'b', command('completed')),
      item('other', 'x', say('上轮结果')),
      item('r1', 'c', command('completed')),
      item('r1', 'd', command('running')),
      item('other', 'y', { type: 'notice', tone: 'info', text: '通知' }),
    ])
    const rows = groupWorkRows(buildTimelineRows(state, new Set()), 'r1')
    expect(rows.filter((row) => row.kind === 'work')).toMatchObject([
      { key: 'work:item:a', live: false },
      { key: 'work:item:c', live: true },
    ])
  })

  it('展开的已结束的一轮里也收，且不算正在进行', () => {
    const state = build([
      turn('r1', { type: 'started' }, 0),
      item('r1', 'u1', user),
      item('r1', 'c1', command('completed')),
      item('r1', 'c2', command('completed')),
      item('r1', 'a1', say('好了')),
      turn('r1', { type: 'completed' }, 10),
    ])
    const rows = groupWorkRows(buildTimelineRows(state, new Set(['r1'])), null)
    expect(describeRows(rows)).toEqual(['item:u1', 'fold:r1', 'work:item:c1', 'item:a1'])
    expect(rows[2]).toMatchObject({ live: false })
  })
})
