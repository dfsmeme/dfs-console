import { DELEGATED_THREAD_PREFIX } from '@dfs/contracts/uploads'
import { afterEach, expect, it, vi } from 'vitest'
import {
  agentSubmissionState,
  draftThreadKey,
  newAgentDraft,
  parseAgentSubmission,
  removeSubmittedDraft,
} from './agent-draft'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('没有 randomUUID 时保留委托会话前缀，续聊只换草稿标识', () => {
  let value = 0
  vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(value++) })
  const first = newAgentDraft()
  expect(first.session).toBe(`${DELEGATED_THREAD_PREFIX}00000000-0000-4000-8000-000000000000`)
  expect(first.uploadId).toBe('01010101-0101-4101-8101-010101010101')
  const next = newAgentDraft(first.session)
  expect(next.session).toBe(first.session)
  expect(next.uploadId).not.toBe(first.uploadId)
  expect(draftThreadKey(next, 'stamp')).toBe(`${first.session}:stamp:${next.uploadId}`)
})

it('重开后只认原会话，迟到的回执不清后写的字、相同文案的新草稿或别的项目', () => {
  const draft = { ...newAgentDraft(), text: '同一条' }
  const { session, uploadId, text } = draft
  const sent = { id: crypto.randomUUID(), session, uploadId, text }
  const stored = JSON.stringify(sent)
  expect(parseAgentSubmission(stored)).toEqual(sent)
  expect(parseAgentSubmission(stored, newAgentDraft().session)).toBeNull()
  const other = newAgentDraft()
  const bound = { ...draft, submission: sent }
  expect(removeSubmittedDraft({ draft: bound, other }, 'draft', sent)).toEqual({ other })
  const edited = { ...bound, text: '后写的字' }
  expect(removeSubmittedDraft({ draft: edited }, 'draft', sent).draft).toEqual({ ...draft, text: edited.text })
  for (const current of [
    draft,
    { ...draft, submission: { ...sent, id: crypto.randomUUID() } },
    { ...newAgentDraft(session), text, submission: sent },
  ]) {
    const all = { draft: current }
    expect(removeSubmittedDraft(all, 'draft', sent)).toBe(all)
  }
})

it('核对委托回答只清同一问题的已发回答，原消息和附件草稿留在原会话', () => {
  const draft = { ...newAgentDraft(), text: 'Blue', answer: { task: 'first', text: 'Blue' } }
  const sent = {
    id: crypto.randomUUID(),
    session: draft.session,
    uploadId: draft.uploadId,
    text: 'Blue',
    answerTo: 'first',
  }
  expect(parseAgentSubmission(JSON.stringify(sent))).toEqual(sent)
  const clear = (answer: typeof draft.answer) =>
    removeSubmittedDraft({ draft: { ...draft, answer, submission: sent } }, 'draft', sent).draft
  const cleared = clear(draft.answer)
  expect(cleared.answer).toBeUndefined()
  expect(cleared.text).toBe(draft.text)
  expect(cleared.files).toBe(draft.files)
  expect(cleared.uploadId).toBe(draft.uploadId)
  for (const next of [
    { task: 'second', text: 'Blue' },
    { task: 'first', text: 'Gold' },
  ])
    expect(clear(next).answer).toEqual(next)
})

it('另一页清掉或替换记录仍锁住发送页的原任务，等待按原号核对', () => {
  const draft = newAgentDraft()
  const { session, uploadId, text } = draft
  const sent = { id: crypto.randomUUID(), session, uploadId, text }
  const bound = { ...draft, submission: sent }
  expect(agentSubmissionState(bound, sent, sent.id)).toEqual({ submission: sent, detached: null, busy: true })
  for (const shared of [null, { ...sent, id: crypto.randomUUID() }]) {
    expect(agentSubmissionState(bound, shared, sent.id)).toEqual({ submission: sent, detached: sent, busy: false })
    expect(agentSubmissionState(draft, shared, null)).toEqual({ submission: shared, detached: null, busy: false })
  }
})
