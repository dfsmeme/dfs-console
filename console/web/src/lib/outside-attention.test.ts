import { afterEach, expect, it, vi } from 'vitest'

const navigate = vi.hoisted(() => vi.fn())
vi.mock('./router', () => ({ navigate }))

import { showFromPage } from './outside-attention'

class FakeNotice {
  static all: FakeNotice[] = []
  closed = false
  onshow: (() => void) | null = null
  onclick: (() => void) | null = null
  onclose: (() => void) | null = null
  readonly options: NotificationOptions
  constructor(_title: string, options: NotificationOptions) {
    this.options = options
    FakeNotice.all.push(this)
  }
  close() {
    this.closed = true
    this.onclose?.()
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('桌面程序里同一个会话只留最新一条，点它进会话；系统没确认显示时报失败', async () => {
  vi.useFakeTimers()
  const focus = vi.fn()
  vi.stubGlobal('Notification', FakeNotice)
  vi.stubGlobal('window', { setTimeout, clearTimeout, focus })
  vi.stubGlobal('location', { pathname: '/' })
  const first = showFromPage('会话', '等待回应', 'a')
  const second = showFromPage('会话', '这一轮已完成', 'a')
  const other = showFromPage('另一个', '等待回应', 'b')
  const [waiting, finished, another] = FakeNotice.all
  expect([waiting?.closed, finished?.closed, another?.closed]).toEqual([true, false, false])
  expect(finished?.options.tag).toBeUndefined()
  for (const notice of FakeNotice.all.slice(0, 2)) notice.onshow?.()
  await Promise.all([first, second])
  finished?.onclick?.()
  expect(finished?.closed).toBe(true)
  expect(focus).toHaveBeenCalledTimes(1)
  expect(navigate).toHaveBeenCalledWith('/t/a')
  const failed = expect(other).rejects.toThrow()
  await vi.advanceTimersByTimeAsync(5000)
  await failed
})
