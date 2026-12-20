import { describe, expect, it } from 'vitest'
import {
  approvalChanged,
  canSubmit,
  composerMode,
  draftForGrant,
  heldOutcome,
  initialApprovalDraft,
  nextPrediction,
} from './composer-mode'
import { EMPTY_THREAD } from './thread-state'

describe('等批准时的发送', () => {
  it('批准出现以后才写的话，发送就是拒绝并附上理由', () => {
    const draft = approvalChanged(initialApprovalDraft(null), 'a1', false)
    expect(composerMode(draft, true)).toBe('decline')
    expect(canSubmit('decline', { ready: true, sending: false, hasText: false, hasCard: true })).toBe(false)
    expect(canSubmit('decline', { ready: false, sending: false, hasText: true, hasCard: false })).toBe(true)
  })

  it('等回答问题时发送就是不回答、把写的话交给助手，先写好的也一样，不用选', () => {
    expect(composerMode(approvalChanged(initialApprovalDraft(null), 'q1', false), true, 'question')).toBe('decline')
    expect(composerMode(approvalChanged(initialApprovalDraft(null), 'q1', true), true, 'question')).toBe('decline')
  })

  it('批准出现前就写好的话不会悄悄变成拒绝理由，要负责人选', () => {
    const draft = approvalChanged(initialApprovalDraft(null), 'a1', true)
    expect(composerMode(draft, true)).toBe('choose')
    expect(canSubmit('choose', { ready: true, sending: false, hasText: true, hasCard: false })).toBe(false)
    expect(composerMode(approvalChanged(draft, 'a1', false), true)).toBe('decline')
  })

  it('上一项的拒绝回执清空文字后，不能继续暂存空草稿', () => {
    const next = approvalChanged(initialApprovalDraft('a1', true), 'a2', true)
    expect(composerMode(next, true)).toBe('choose')
    expect(composerMode(approvalChanged(next, 'a2', false), true)).toBe('decline')
  })

  it('清单失效或重授只取消暂存，不把草稿当作拒绝理由，恢复也不补发', () => {
    const grant = { generation: 1 }
    const draft = { ...initialApprovalDraft('a1', true), held: grant }
    expect(draftForGrant(draft, grant)).toBe(draft)
    for (const interrupted of [null, { generation: 1 }, { generation: 2 }]) {
      const released = draftForGrant(draft, interrupted)
      expect(composerMode(released, true)).toBe('choose')
      expect(heldOutcome(released, null, EMPTY_THREAD, null)).toBeNull()
      expect(heldOutcome(draftForGrant(released, grant), null, EMPTY_THREAD, null)).toBeNull()
      expect(composerMode(approvalChanged(released, null, true), true)).toBe('steer')
    }
  })

  it('打开会话时已经在等批准的，输入框是空的，按拒绝理由处理', () => {
    expect(composerMode(initialApprovalDraft('a1'), true)).toBe('decline')
  })

  it('没有批准时照旧：进行中是插话，否则是发送；有卡片就能发', () => {
    const none = initialApprovalDraft(null)
    expect(composerMode(none, true)).toBe('steer')
    expect(composerMode(none, false)).toBe('send')
    expect(canSubmit('send', { ready: true, sending: false, hasText: false, hasCard: true })).toBe(true)
    expect(canSubmit('steer', { ready: false, sending: false, hasText: true, hasCard: false })).toBe(false)
  })
})

it('恢复的字先于批准或晚于批准挂载，都要求明确选择，不恢复暂存', () => {
  for (const initial of [null, 'a1']) {
    const restored = approvalChanged(initialApprovalDraft(initial, true), 'a1', true)
    expect(composerMode(restored, true)).toBe('choose')
    expect(heldOutcome(restored, null, EMPTY_THREAD, null)).toBeNull()
    expect(composerMode(approvalChanged(restored, 'a1', false), true)).toBe('decline')
  }
})

it('只为看过的原轮短时等到输入框可见，已请求、忽略、过期或换轮都不补取', () => {
  const running = { threadId: 't', id: 'a', endedAt: null, visible: true }
  const completed = { ...running, endedAt: 1000 }
  const watched = nextPrediction(null, running, 500)
  const away = nextPrediction(watched, { ...completed, visible: false }, 1100)
  expect(away).toBe(watched)
  const requested = nextPrediction(away, completed, 1200)
  expect(requested).toBe(completed)
  expect(nextPrediction(requested, { ...completed }, 1300)).toBe(requested)
  expect(nextPrediction(requested, { ...completed, visible: false }, 1400)).toBeNull()
  expect(nextPrediction(null, completed, 1500)).toBeNull()
  expect(nextPrediction(away, { ...completed, id: 'b' }, 1500)).toBeNull()
  expect(nextPrediction(away, completed, 16000)).toBeNull()
})
