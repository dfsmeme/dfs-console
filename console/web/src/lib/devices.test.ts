import { expect, it, vi } from 'vitest'
import { deviceState, refreshDevices, subscribeDevices } from './devices'

const api = vi.hoisted(() => vi.fn())
vi.mock('./api', () => ({ api }))

it('侧栏和设备面板共用一份：一起打开只读一次，撤销后的重读盖过旧的回应', async () => {
  const answers: ((ids: string[]) => void)[] = []
  api.mockImplementation(() => new Promise((ok) => answers.push((ids) => ok(ids.map((id) => ({ id }))))))
  const nav = vi.fn()
  const panel = vi.fn()
  const close = subscribeDevices(nav)
  subscribeDevices(panel)
  expect(api).toHaveBeenCalledTimes(1)

  refreshDevices()
  answers[1]?.(['a'])
  answers[0]?.(['a', 'b'])
  await vi.waitFor(() => expect(nav).toHaveBeenCalledTimes(1))
  expect(panel).toHaveBeenCalledTimes(1)
  expect(deviceState()).toEqual({ devices: [{ id: 'a' }], error: null })

  close()
  api.mockRejectedValueOnce(new Error('offline'))
  subscribeDevices(nav)
  await vi.waitFor(() => expect(deviceState().error).toBe('offline'))
  expect(deviceState().devices).toEqual([{ id: 'a' }])
})
