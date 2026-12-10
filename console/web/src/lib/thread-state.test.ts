import { describe, expect, it } from 'vitest'
import type { ThreadEvent, ThreadItem, TurnEvent, TurnFile } from '../../../shared/api'
import {
  applyEvent,
  applyMessages,
  approvalOutcomes,
  EMPTY_THREAD,
  pendingApprovals,
  type ThreadState,
  undoableTurn,
} from './thread-state'

const FILE: TurnFile = {
  path: 'remotion/src/C6.tsx',
  previousPath: null,
  status: 'modified',
  additions: 1,
  deletions: 1,
}

function turnEvent(seq: number, turnId: string, data: TurnEvent): ThreadEvent {
  return { seq, threadId: 't1', kind: 'turn', itemId: turnId, turnId, at: seq, data }
}

const PLUGIN = { plugin: 'storyboard', name: '分镜', summary: '分镜里的 A', items: ['A'] }

function play(turns: { id: string; files: TurnFile[]; plugins?: (typeof PLUGIN)[] }[], undone: string[] = []) {
  let state: ThreadState = EMPTY_THREAD
  let seq = 0
  for (const turn of turns) {
    state = applyEvent(state, turnEvent(++seq, turn.id, { type: 'started' }))
    state = applyEvent(state, turnEvent(++seq, turn.id, { type: 'completed' }))
    const changes = { type: 'changes' as const, files: turn.files, ownerEdits: [], plugins: turn.plugins }
    state = applyEvent(state, turnEvent(++seq, turn.id, changes))
  }
  for (const id of undone) state = applyEvent(state, turnEvent(++seq, id, { type: 'undone', paths: [] }))
  return state
}

describe('undoableTurn', () => {
  it('最近一轮改了文件就是它', () => {
    expect(
      undoableTurn(
        play([
          { id: 'a', files: [FILE] },
          { id: 'b', files: [FILE] },
        ]),
      ),
    ).toBe('b')
  })

  it('跳过后面没改文件的几轮，落到最近一轮改了文件的', () => {
    expect(
      undoableTurn(
        play([
          { id: 'a', files: [FILE] },
          { id: 'b', files: [] },
          { id: 'c', files: [] },
        ]),
      ),
    ).toBe('a')
  })

  it('撤销过的也跳过；一轮都没改文件时没有能撤的', () => {
    expect(
      undoableTurn(
        play(
          [
            { id: 'a', files: [FILE] },
            { id: 'b', files: [FILE] },
          ],
          ['b'],
        ),
      ),
    ).toBe('a')
    expect(undoableTurn(play([{ id: 'a', files: [] }]))).toBeNull()
  })

  it('只用插件的工具改了数据（没改文件）的一轮也能撤；老的事件没有 plugins 当成没改', () => {
    const state = play([
      { id: 'a', files: [FILE] },
      { id: 'b', files: [], plugins: [PLUGIN] },
    ])
    expect(undoableTurn(state)).toBe('b')
    expect(state.entries.find((entry) => entry.kind === 'changes' && entry.turnId === 'b')).toMatchObject({
      plugins: [PLUGIN],
    })
    expect(
      undoableTurn(
        play([
          { id: 'a', files: [FILE] },
          { id: 'b', files: [] },
        ]),
      ),
    ).toBe('a')
  })

  it('改动还没整理好的一轮挡住更早的', () => {
    let state = play([{ id: 'a', files: [FILE] }])
    state = applyEvent(state, turnEvent(10, 'b', { type: 'started' }))
    state = applyEvent(state, turnEvent(11, 'b', { type: 'completed' }))
    expect(undoableTurn(state)).toBeNull()
  })
})

describe('approvalOutcomes', () => {
  const approval = (
    seq: number,
    itemId: string,
    data: Extract<ThreadEvent, { kind: 'approval' }>['data'],
  ): ThreadEvent => ({
    seq,
    threadId: 't1',
    kind: 'approval',
    itemId,
    turnId: 'a',
    at: seq,
    data,
  })
  const request = {
    state: 'pending',
    turnId: 'a',
    itemId: null,
    kind: 'command',
    command: 'ls',
    cwd: null,
    reason: null,
  } as const

  it('记下每条处理过的批准是批准、拒绝还是作废；没处理的不算', () => {
    let state = applyEvent(EMPTY_THREAD, approval(1, 'p1', request))
    state = applyEvent(state, approval(2, 'p2', request))
    state = applyEvent(state, approval(3, 'p3', request))
    state = applyEvent(state, approval(4, 'p1', { state: 'resolved', decision: 'accept', feedback: null }))
    state = applyEvent(state, approval(5, 'p2', { state: 'resolved', decision: 'decline', feedback: '不要' }))
    expect(approvalOutcomes(state)).toEqual({ p1: 'accept', p2: 'decline' })
    expect(pendingApprovals(state).map((entry) => entry.key)).toEqual(['approval:p3'])
  })
})

describe('分不清是谁改的文件', () => {
  it('改动卡片带上分不清是谁改的文件，撤销后记下哪些留着没撤', () => {
    let state = play([{ id: 'a', files: [FILE] }])
    state = applyEvent(
      state,
      turnEvent(10, 'a', { type: 'changes', files: [FILE], ownerEdits: [], uncertain: [FILE.path] }),
    )
    expect(state.entries.find((entry) => entry.kind === 'changes')).toMatchObject({
      uncertain: [FILE.path],
      undone: false,
      kept: [],
    })
    state = applyEvent(state, turnEvent(11, 'a', { type: 'undone', paths: [], kept: [FILE.path] }))
    expect(state.entries.find((entry) => entry.kind === 'changes')).toMatchObject({ undone: true, kept: [FILE.path] })
    expect(state.entries.find((entry) => entry.kind === 'undone')).toMatchObject({ paths: [], kept: [FILE.path] })
    expect(undoableTurn(state)).toBeNull()
  })

  it('旧的改动记录没有这两项时当成空的', () => {
    const state = play([{ id: 'a', files: [FILE] }], ['a'])
    expect(state.entries.find((entry) => entry.kind === 'changes')).toMatchObject({ uncertain: [], kept: [] })
  })
})

describe('补发', () => {
  const item = (seq: number, itemId: string, data: ThreadItem): ThreadEvent => ({
    seq,
    threadId: 't1',
    kind: 'item',
    itemId,
    turnId: 'a',
    at: seq,
    data,
  })
  const say = (seq: number, itemId: string, text: string) =>
    item(seq, itemId, { type: 'assistant', text, streaming: false })
  const events: ThreadEvent[] = [
    turnEvent(1, 'a', { type: 'started' }),
    item(2, 'u', { type: 'user', text: '改字幕' }),
    say(3, 'm', '改'),
    item(4, 'c', { type: 'command', command: 'ls', output: '', exitCode: null, status: 'running' }),
    say(5, 'm', '改好'),
    {
      seq: 6,
      threadId: 't1',
      kind: 'approval',
      itemId: 'apr',
      turnId: 'a',
      at: 6,
      data: { state: 'pending', turnId: 'a', itemId: null, kind: 'command', command: 'rm', cwd: null, reason: null },
    },
    item(7, 'c', { type: 'command', command: 'ls', output: 'a.tsx', exitCode: 0, status: 'completed' }),
    say(8, 'm', '改好了'),
    turnEvent(9, 'a', { type: 'completed' }),
    turnEvent(10, 'a', { type: 'changes', files: [FILE], ownerEdits: [] }),
  ]
  const compacted = [0, 1, 7, 6, 5, 8, 9].map((i) => events[i])

  it('压过的补发一次套上，和一条条套的结果一样', () => {
    const oneByOne = events.reduce(applyEvent, EMPTY_THREAD)
    const backlog = applyMessages(EMPTY_THREAD, [{ kind: 'backlog', seq: 10, events: compacted }])
    expect(backlog).toEqual(oneByOne)
    expect(backlog.entries.map((entry) => entry.key)).toEqual([
      'item:u',
      'item:m',
      'item:c',
      'approval:apr',
      'changes:a',
    ])
  })

  it('重连的补发接在已有的后面：已经有的记录在原处换成新的，seq 以补发为准；之后的实时事件照常去重', () => {
    const before = events.slice(0, 4).reduce(applyEvent, EMPTY_THREAD)
    const resumed = applyMessages(before, [
      { kind: 'backlog', seq: 10, events: [events[7], events[6], events[5], events[8], events[9]] },
      say(8, 'm', '旧的'),
      say(11, 'n', '还有'),
    ])
    expect(resumed.lastSeq).toBe(11)
    expect(resumed.entries.map((entry) => entry.key)).toEqual([
      ...events.reduce(applyEvent, EMPTY_THREAD).entries.map((e) => e.key),
      'item:n',
    ])
    expect(resumed.entries[1]).toMatchObject({ item: { text: '改好了' } })
    expect(applyMessages(resumed, [{ kind: 'backlog', seq: 11, events: [] }])).toBe(resumed)
  })

  it('一批里套多条不改动传进来的状态', () => {
    const before = events.slice(0, 3).reduce(applyEvent, EMPTY_THREAD)
    const snapshot = structuredClone(before)
    applyMessages(before, events.slice(3))
    expect(before).toEqual(snapshot)
  })
})
