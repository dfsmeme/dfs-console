import { describe, expect, it } from 'vitest'
import type { LastTurn } from '../../../shared/api'
import {
  type AttentionInput,
  canMarkUnseen,
  mostUrgent,
  nextGraceEnd,
  threadAttention,
  WORKING_EXIT_GRACE_MS,
} from '../../../shared/thread-attention'

const END = 1_000_000

function input(extra: Partial<AttentionInput> = {}, last: Partial<LastTurn> | null = {}): AttentionInput {
  return {
    state: 'idle',
    parentId: null,
    lastTurn: last === null ? null : { outcome: 'completed', endedAt: END, ...last },
    seenAt: null,
    attentionDismissedAt: null,
    ...extra,
  }
}

describe('会话的状态', () => {
  it('等你 > 出错 > 在跑 > 做完未看', () => {
    expect(threadAttention(input({ state: 'waiting' }, { outcome: 'failed' }), END + 9e3)).toBe('waiting')
    expect(threadAttention(input({}, { outcome: 'failed' }), END)).toBe('failed')
    expect(threadAttention(input({ state: 'running' }), END + 9e3)).toBe('running')
    expect(threadAttention(input(), END + WORKING_EXIT_GRACE_MS)).toBe('unseen')
    expect(mostUrgent(['unseen', null, 'failed', 'running'])).toBe('failed')
    expect(mostUrgent([null])).toBeNull()
  })

  it('刚做完 2 秒内不算做完未看；看过、子会话、停下的不算', () => {
    expect(threadAttention(input(), END + WORKING_EXIT_GRACE_MS - 1)).toBeNull()
    expect(nextGraceEnd([input()], END + 10)).toBe(END + WORKING_EXIT_GRACE_MS)
    expect(threadAttention(input({ seenAt: END }), END + 9e3)).toBeNull()
    expect(threadAttention(input({ parentId: 'p' }), END + 9e3)).toBeNull()
    expect(threadAttention(input({}, { outcome: 'stopped' }), END + 9e3)).toBeNull()
  })

  it('出错只在点过知道了以后消失，看过不算；子会话出错也算', () => {
    expect(threadAttention(input({ seenAt: END + 5 }, { outcome: 'failed' }), END + 9e3)).toBe('failed')
    expect(threadAttention(input({ attentionDismissedAt: END + 5 }, { outcome: 'failed' }), END + 9e3)).toBeNull()
    expect(threadAttention(input({ parentId: 'p' }, { outcome: 'failed' }), END + 9e3)).toBe('failed')
  })

  it('看过的做完的会话能标为未看', () => {
    expect(canMarkUnseen(input({ seenAt: END }))).toBe(true)
    expect(canMarkUnseen(input())).toBe(false)
    expect(canMarkUnseen(input({ seenAt: END }, { outcome: 'failed' }))).toBe(false)
  })
})
