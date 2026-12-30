import type { ViewParams } from '@dfs/contracts'
import { beforeEach, expect, it, vi } from 'vitest'

const shared = vi.hoisted(() => ({ send: (_: ViewParams) => {} }))
vi.mock('@dfs/ui/lib/host', () => ({
  embedded: true,
  onViewParams: (listener: (params: ViewParams) => void) => {
    shared.send = listener
  },
}))

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
})

it('订阅前到的参数，同一轮里订阅的都收到，之后订阅的不再收到', async () => {
  const { onViewParams } = await import('./host')
  shared.send({ file: 'a.mp4' })
  const together = [vi.fn(), vi.fn()]
  for (const listener of together) onViewParams(listener)
  vi.runAllTimers()
  const later = vi.fn()
  onViewParams(later)
  for (const listener of together) expect(listener.mock.calls).toEqual([[{ file: 'a.mp4' }]])
  expect(later).not.toHaveBeenCalled()
})

it('旁听的先于订阅的收到，旁听不算领走', async () => {
  const { observeViewParams, onViewParams } = await import('./host')
  const order: string[] = []
  observeViewParams(() => order.push('旁听'))
  shared.send({ file: 'a.mp4' })
  onViewParams(() => order.push('订阅'))
  shared.send({ file: 'b.mp4' })
  expect(order).toEqual(['旁听', '订阅', '旁听', '订阅'])
})
