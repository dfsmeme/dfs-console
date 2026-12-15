import { HOST_ITEMS_CHANGED_PATH } from '@dfs/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ITEMS_NOTICE_MS, itemsNotice } from './items.ts'

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

it('一阵改动只通知工作台一次，单独运行时不通知', () => {
  const call = vi.fn(async () => new Response('{}'))
  const notice = itemsNotice({ hostUrl: 'http://host', token: 't', projectId: 'prj_1', fetch: call })
  notice()
  notice()
  expect(call).not.toHaveBeenCalled()
  vi.advanceTimersByTime(ITEMS_NOTICE_MS)
  expect(call).toHaveBeenCalledTimes(1)
  expect(call).toHaveBeenCalledWith(
    `http://host${HOST_ITEMS_CHANGED_PATH}`,
    expect.objectContaining({ body: '{"projectId":"prj_1"}' }),
  )
  notice()
  vi.advanceTimersByTime(ITEMS_NOTICE_MS)
  expect(call).toHaveBeenCalledTimes(2)
  itemsNotice({ hostUrl: null, token: null, projectId: null, fetch: call })()
  vi.advanceTimersByTime(ITEMS_NOTICE_MS)
  expect(call).toHaveBeenCalledTimes(2)
})
