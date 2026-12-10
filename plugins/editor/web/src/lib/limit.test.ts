import { describe, expect, it } from 'vitest'
import { createLimiter } from './limit'

function deferred() {
  let resolve: (value: string) => void = () => {}
  const promise = new Promise<string>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

describe('同时只跑几个', () => {
  it('超过上限的排队，前面的做完再开始', async () => {
    const limit = createLimiter(2)
    const started: string[] = []
    const tasks = ['a', 'b', 'c'].map((name) => ({ name, gate: deferred() }))
    const results = tasks.map(({ name, gate }) =>
      limit(() => {
        started.push(name)
        return gate.promise
      }),
    )
    expect(started).toEqual(['a', 'b'])
    tasks[0]?.gate.resolve('A')
    await expect(results[0]).resolves.toBe('A')
    await Promise.resolve()
    expect(started).toEqual(['a', 'b', 'c'])
    tasks[1]?.gate.resolve('B')
    tasks[2]?.gate.resolve('C')
    await expect(Promise.all(results)).resolves.toEqual(['A', 'B', 'C'])
  })

  it('排队时取消了的不再开始，也不占位置', async () => {
    const limit = createLimiter(1)
    const gate = deferred()
    const started: string[] = []
    const first = limit(() => {
      started.push('first')
      return gate.promise
    })
    const controller = new AbortController()
    const cancelled = limit(async () => {
      started.push('cancelled')
      return 'x'
    }, controller.signal)
    const last = limit(async () => {
      started.push('last')
      return 'z'
    })
    controller.abort()
    gate.resolve('y')
    await expect(first).resolves.toBe('y')
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
    await expect(last).resolves.toBe('z')
    expect(started).toEqual(['first', 'last'])
  })
})
