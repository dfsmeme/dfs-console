import { markStoppedByUser, setBackgroundAllowed, takeOnDemand } from '@dfs/contracts/codex-plugin'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tempDir } from '../testing.ts'
import { wakeOnDemand } from './background.ts'

let data: ReturnType<typeof tempDir>
beforeEach(() => {
  data = tempDir()
})
afterEach(() => data.remove())

describe('Codex 用到时启动服务', () => {
  it('同时要几次只启动一次，下次再要重新启动；失败说明原因', async () => {
    let finish = () => {}
    const start = vi.fn(() => new Promise<void>((done) => (finish = done)))
    const wake = wakeOnDemand({ dataDir: data.dir, start })
    const asked = [wake(), wake(), wake()]
    await vi.waitFor(() => expect(start).toHaveBeenCalled())
    finish()
    expect(await Promise.all(asked)).toEqual([null, null, null])
    expect(start).toHaveBeenCalledOnce()
    start.mockRejectedValueOnce(new Error('端口被占'))
    expect(await wake()).toEqual({ reason: 'failed', message: '端口被占' })
  })

  it('用户停过、关了自动启动、常驻服务被停着时都不启动；服务自己起来后恢复', async () => {
    const start = vi.fn(async () => {})
    let held = false
    const wake = wakeOnDemand({ dataDir: data.dir, start, held: async () => held })
    markStoppedByUser(data.dir)
    expect(await wake()).toEqual({ reason: 'by-user' })
    takeOnDemand(data.dir)
    setBackgroundAllowed(data.dir, false)
    expect(await wake()).toEqual({ reason: 'background-off' })
    setBackgroundAllowed(data.dir, true)
    held = true
    expect(await wake()).toEqual({ reason: 'by-user' })
    expect(start).not.toHaveBeenCalled()
    held = false
    expect(await wake()).toBeNull()
  })

  it('启动太久先回话，不打断启动', async () => {
    const wake = wakeOnDemand({ dataDir: data.dir, start: () => new Promise(() => {}), waitMs: 10 })
    expect(await wake()).toEqual({ reason: 'starting' })
  })
})
