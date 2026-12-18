import { describe, expect, it } from 'vitest'
import {
  approvalChanged,
  canSubmit,
  composerMode,
  draftForGrant,
  heldOutcome,
  initialApprovalDraft,
  textChanged,
} from './composer-mode'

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
    expect(composerMode(textChanged(draft, false), true)).toBe('decline')
  })

  it('选了留着：批准以后、这一轮还在做时作为插话发出；接着又来一条批准就接着等', () => {
    const held = { ...approvalChanged(initialApprovalDraft(null), 'a1', true), held: 'local' as const }
    expect(composerMode(held, true)).toBe('held')
    expect(heldOutcome(held, 'a1', true, null)).toBeNull()
    expect(heldOutcome(held, null, true, 'accept')).toBe('send')
    expect(heldOutcome(held, 'a2', true, 'accept')).toBe('wait')
    const next = approvalChanged(held, 'a2', true, 'accept')
    expect(composerMode(next, true)).toBe('held')
    expect(heldOutcome(next, null, true, 'accept')).toBe('send')
    expect(approvalChanged(held, null, true, 'accept')).toEqual(initialApprovalDraft(null))
  })

  it('选了留着，那一步却被拒绝、取消或作废：不发，字留在输入框里', () => {
    const held = { ...approvalChanged(initialApprovalDraft(null), 'a1', true), held: 'local' as const }
    for (const outcome of ['decline', 'cancel', 'expired', null] as const) {
      expect(heldOutcome(held, null, true, outcome)).toBe('declined')
    }
    expect(composerMode(approvalChanged(held, null, true, 'decline'), true)).toBe('steer')
    const again = approvalChanged(held, 'a2', true, 'decline')
    expect(composerMode(again, true)).toBe('choose')
  })

  it('清单失效或重授只取消暂存，不把草稿当作拒绝理由，恢复也不补发', () => {
    const grant = { generation: 1 }
    const draft = { ...initialApprovalDraft('a1', true), held: grant }
    expect(heldOutcome(draftForGrant(draft, grant), null, true, 'accept')).toBe('send')
    for (const interrupted of [null, { generation: 1 }, { generation: 2 }]) {
      const released = draftForGrant(draft, interrupted)
      expect(composerMode(released, true)).toBe('choose')
      expect(heldOutcome(released, null, true, 'accept')).toBeNull()
      expect(heldOutcome(draftForGrant(released, grant), null, true, 'accept')).toBeNull()
      expect(composerMode(approvalChanged(released, null, true, 'accept'), true)).toBe('steer')
    }
  })

  it('批准了但这一轮已经结束，也不发', () => {
    const held = { ...approvalChanged(initialApprovalDraft(null), 'a1', true), held: 'local' as const }
    expect(heldOutcome(held, null, false, 'accept')).toBe('ended')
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
    expect(heldOutcome(restored, null, true, 'accept')).toBeNull()
    expect(composerMode(textChanged(restored, false), true)).toBe('decline')
  }
})
