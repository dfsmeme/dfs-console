import { describe, expect, it } from 'vitest'
import { recentlyActive, WorkTracker } from './work.ts'

describe('插件报手上的活', () => {
  it('开始和结束成对，同一种活有几件都算到最后一件做完', () => {
    const work = new WorkTracker()
    const a = work.begin('render')
    const b = work.begin('render')
    expect(work.kinds()).toEqual(['render'])
    a()
    a()
    expect(work.kinds()).toEqual(['render'])
    b()
    expect(work.kinds()).toEqual([])
  })

  it('run 出错也会结束这件活', async () => {
    const work = new WorkTracker()
    await expect(
      work.run('transcribe', async () => {
        expect(work.kinds()).toEqual(['transcribe'])
        throw new Error('坏了')
      }),
    ).rejects.toThrow('坏了')
    expect(work.kinds()).toEqual([])
  })

  it('另外登记的来源一起算，按固定顺序列出；来源出错当作在写', () => {
    const work = new WorkTracker()
    work.add(() => ['upload'])
    work.begin('model')
    expect(work.kinds()).toEqual(['upload', 'model'])
    const remove = work.add(() => {
      throw new Error('读不了')
    })
    expect(work.kinds()).toEqual(['upload', 'model', 'write'])
    remove()
    expect(work.kinds()).toEqual(['upload', 'model'])
  })

  it('写请求在处理时算在写，读请求和查活的请求不算', async () => {
    const work = new WorkTracker()
    const middleware = work.writes('/api/work')
    let during: string[] = []
    await middleware({ req: { method: 'POST', path: '/p/api/items' } }, async () => {
      during = work.kinds()
    })
    expect(during).toEqual(['write'])
    expect(work.kinds()).toEqual([])
    await middleware({ req: { method: 'GET', path: '/p/api/items' } }, async () => {
      during = work.kinds()
    })
    expect(during).toEqual([])
    await middleware({ req: { method: 'POST', path: '/p/api/work' } }, async () => {
      during = work.kinds()
    })
    expect(during).toEqual([])
  })

  it('回答查活的请求', async () => {
    const work = new WorkTracker()
    work.begin('engine')
    const res = work.route()()
    expect(await res.json()).toEqual({ kinds: ['engine'] })
  })

  it('最近一段时间里有没有动静', () => {
    expect(recentlyActive([1000, 5000], 9000, 5000)).toBe(true)
    expect(recentlyActive([1000, 4000], 9000, 5000)).toBe(false)
    expect(recentlyActive([], 9000, 5000)).toBe(false)
  })
})
