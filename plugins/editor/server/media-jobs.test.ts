import { describe, expect, it } from 'vitest'
import { JobQueue } from './media-jobs.ts'

function deferred() {
  let resolve: () => void = () => {}
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('派生文件的任务队列', () => {
  it('同时最多跑 n 个，其余排队', async () => {
    const queue = new JobQueue(2)
    let running = 0
    let peak = 0
    const gates = [deferred(), deferred(), deferred()]
    const jobs = gates.map((gate, index) =>
      queue.run(`job${index}`, async () => {
        running += 1
        peak = Math.max(peak, running)
        await gate.promise
        running -= 1
        return index
      }),
    )
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(running).toBe(2)
    for (const gate of gates) gate.resolve()
    expect(await Promise.all(jobs)).toEqual([0, 1, 2])
    expect(peak).toBe(2)
  })

  it('同一个 key 正在跑时共用一个结果', async () => {
    const queue = new JobQueue(1)
    let calls = 0
    const job = async () => {
      calls += 1
      return calls
    }
    const [a, b] = await Promise.all([queue.run('same', job), queue.run('same', job)])
    expect([a, b, calls]).toEqual([1, 1, 1])
    expect(await queue.run('same', job)).toBe(2)
  })

  it('任务出错不卡住队列', async () => {
    const queue = new JobQueue(1)
    await expect(
      queue.run('bad', async () => {
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    expect(await queue.run('good', async () => 'ok')).toBe('ok')
  })
})
