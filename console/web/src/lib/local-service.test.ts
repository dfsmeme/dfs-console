import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { LocalServiceView } from '../../../shared/api'
import { type LocalServiceState, useLocalService, WAITING_POLL_MS, watchLocalService } from './local-service'

let root: Root | undefined

function page() {
  vi.useFakeTimers()
  const tab = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('document', tab)
  return {
    focus: () => window.dispatchEvent(new Event('focus')),
    visible: (visible: boolean) => {
      tab.visibilityState = visible ? 'visible' : 'hidden'
      tab.dispatchEvent(new Event('visibilitychange'))
    },
  }
}

afterEach(async () => {
  if (root) {
    await act(() => root?.unmount())
    root = undefined
  }
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('进入本机服务、重新聚焦和恢复可见都重读，隐藏和离开时停止刷新', async () => {
  const tab = page()
  const refresh = vi.fn(async () => {})
  const close = watchLocalService(refresh, false)
  await vi.advanceTimersByTimeAsync(0)
  expect(refresh).toHaveBeenCalledTimes(1)
  tab.focus()
  await vi.advanceTimersByTimeAsync(0)
  expect(refresh).toHaveBeenCalledTimes(2)
  tab.visible(false)
  tab.focus()
  await vi.advanceTimersByTimeAsync(30_000)
  expect(refresh).toHaveBeenCalledTimes(2)
  tab.visible(true)
  tab.focus()
  await vi.advanceTimersByTimeAsync(0)
  expect(refresh).toHaveBeenCalledTimes(3)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(refresh).toHaveBeenCalledTimes(4)
  close()
  tab.focus()
  tab.visible(true)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(refresh).toHaveBeenCalledTimes(4)
})

it('慢查询不叠加定时请求，退出时仍在途的查询不能重开定时器', async () => {
  const tab = page()
  let finishFirst!: () => void
  let finishSecond!: () => void
  const first = new Promise<void>((resolve) => {
    finishFirst = resolve
  })
  const second = new Promise<void>((resolve) => {
    finishSecond = resolve
  })
  const refresh = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second)
  const close = watchLocalService(refresh, false)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(refresh).toHaveBeenCalledTimes(1)
  tab.focus()
  await vi.advanceTimersByTimeAsync(0)
  expect(refresh).toHaveBeenCalledTimes(2)
  finishFirst()
  await vi.advanceTimersByTimeAsync(30_000)
  expect(refresh).toHaveBeenCalledTimes(2)
  close()
  finishSecond()
  await vi.advanceTimersByTimeAsync(30_000)
  expect(vi.getTimerCount()).toBe(0)
})

it('等着停止期间只按原有间隔检查，切到后台也继续等', async () => {
  const tab = page()
  const refresh = vi.fn(async () => {})
  const close = watchLocalService(refresh, true)
  tab.focus()
  tab.visible(false)
  await vi.advanceTimersByTimeAsync(WAITING_POLL_MS - 1)
  expect(refresh).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(WAITING_POLL_MS + 1)
  expect(refresh).toHaveBeenCalledTimes(2)
  close()
  expect(vi.getTimerCount()).toBe(0)
})

const waiting: LocalServiceView = {
  platform: 'linux',
  version: '1',
  busy: ['turn'],
  waiting: ['turn'],
  autostart: true,
  problem: null,
}

const advance = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))

function ServiceProbe({ report }: { report: (service: LocalServiceState) => void }) {
  report(useLocalService(true, true))
  return null
}

async function waitingPage() {
  const tab = page()
  Object.assign(document, { nodeType: 9 })
  Object.assign(window, { HTMLIFrameElement: class {} })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(waiting))
  vi.stubGlobal('fetch', request)
  let service!: LocalServiceState
  const report = (current: LocalServiceState) => {
    service = current
  }
  root = createRoot(document)
  await act(() => root?.render(createElement(ServiceProbe, { report })))
  await advance()
  expect(service.view?.waiting).toEqual(['turn'])
  return { tab, request, state: () => service }
}

it('确认取消即退出等待，旧轮询和连续失联不能误报已停，恢复后仍能识别新等待', async () => {
  const { tab, request, state } = await waitingPage()
  let late!: (response: Response) => void
  request.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        late = resolve
      }),
  )
  await advance(WAITING_POLL_MS)
  request.mockResolvedValueOnce(Response.json({ ok: true })).mockRejectedValue(new TypeError('offline'))
  await act(() => state().cancel())
  expect(state().view).toEqual({ ...waiting, waiting: null })
  await advance()
  expect(request).toHaveBeenCalledTimes(4)
  await act(() => late(Response.json(waiting)))
  await advance(WAITING_POLL_MS)
  expect(request).toHaveBeenCalledTimes(4)
  tab.focus()
  await advance()
  expect(state().error).toContain('offline')
  expect(state().view?.waiting).toBeNull()
  expect(state().stopped).toBeNull()

  request.mockResolvedValueOnce(Response.json({ ...waiting, waiting: ['upload'] }))
  tab.focus()
  await advance()
  expect(state().error).toBeNull()
  expect(state().view?.waiting).toEqual(['upload'])
  await advance(WAITING_POLL_MS)
  expect(state().stopped).toEqual({ interrupted: [] })
})

it.each([false, 'true', null])('取消回执 ok 为 %j 不算确认，状态读失败仍保留等待', async (ok) => {
  const { request, state } = await waitingPage()
  request.mockResolvedValueOnce(Response.json({ ok })).mockRejectedValue(new TypeError('offline'))
  await act(() => state().cancel())
  expect(state().view?.waiting).toEqual(['turn'])
  expect(state().stopped).toBeNull()
})

it('确认取消时即将到期的等待检查不能在下次渲染前误报停服', async () => {
  const { request, state } = await waitingPage()
  await advance(WAITING_POLL_MS - 1)
  request.mockResolvedValueOnce(Response.json({ ok: true })).mockRejectedValue(new TypeError('offline'))
  await act(async () => {
    state().cancel()
    await vi.advanceTimersByTimeAsync(1)
  })
  await advance()
  expect(state().view?.waiting).toBeNull()
  expect(state().stopped).toBeNull()
  expect(request).toHaveBeenCalledTimes(3)
})

it('取消回执丢失后仍按等待检查，读到已取消才退出且不重复读取', async () => {
  const { request, state } = await waitingPage()
  request
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json({ ...waiting, waiting: null }))
  await act(() => state().cancel())
  expect(state().view?.waiting).toEqual(['turn'])
  await advance(WAITING_POLL_MS)
  await advance(10_000 - 1)
  expect(state().view?.waiting).toBeNull()
  expect(state().stopped).toBeNull()
  expect(request).toHaveBeenCalledTimes(3)
  request.mockResolvedValueOnce(Response.json(waiting))
  await advance(1)
  expect(state().view?.waiting).toEqual(['turn'])
})
