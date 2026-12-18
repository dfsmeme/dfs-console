import { DELEGATED_THREAD_PREFIX } from '@dfs/contracts/uploads'
import { afterEach, expect, it, vi } from 'vitest'
import { draftThreadKey, newAgentDraft } from './agent-draft'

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
