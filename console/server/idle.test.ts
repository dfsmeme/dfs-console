import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { IdleCheck, type PluginWorkAnswer, rendersOutside } from './idle.ts'

function check(options: {
  threads?: { running: number; waiting: number; queued: number }
  plugins?: PluginWorkAnswer
}) {
  let now = 1_000_000
  const idle = new IdleCheck({
    conversations: () => options.threads ?? { running: 0, waiting: 0, queued: 0 },
    plugins: async () => options.plugins ?? { kinds: [], unanswered: 0 },
    now: () => now,
    quietMs: 30 * 60_000,
  })
  return { idle, advance: (ms: number) => (now += ms) }
}

describe('主机空不空', () => {
  it('问插件期间开始的对话、跨电脑传输和写入也拦停', async () => {
    let running = 0
    const idle = new IdleCheck({
      conversations: () => ({ running, waiting: 0, queued: 0 }),
      transfers: () => running > 0,
      plugins: async () => {
        running++
        idle.beginWrite()
        return { kinds: [], unanswered: 0 }
      },
    })
    expect(await idle.reasons()).toEqual(['turn', 'upload', 'write', 'activity'])
  })

  it('刚起来、什么都没有时是空的', async () => {
    expect(await check({}).idle.reasons()).toEqual([])
  })

  it('有对话在跑、在等批准或排着队都不空', async () => {
    expect(await check({ threads: { running: 1, waiting: 0, queued: 0 } }).idle.reasons()).toEqual(['turn'])
    expect(await check({ threads: { running: 0, waiting: 1, queued: 0 } }).idle.reasons()).toEqual(['turn'])
    expect(await check({ threads: { running: 0, waiting: 0, queued: 2 } }).idle.reasons()).toEqual(['turn'])
  })

  it('插件报的活都列出来，没回话的插件单列', async () => {
    const { idle } = check({ plugins: { kinds: ['upload', 'render'], unanswered: 1 } })
    expect(await idle.reasons()).toEqual(['upload', 'render', 'plugin'])
  })

  it('最近 30 分钟有人操作就不空，满 30 分钟才算没人', async () => {
    const { idle, advance } = check({})
    idle.touch()
    advance(29 * 60_000)
    expect(await idle.reasons()).toEqual(['activity'])
    advance(60_000)
    expect(await idle.reasons()).toEqual([])
  })

  it('写请求处理时算在写，结束时重新算 30 分钟', async () => {
    const { idle, advance } = check({})
    const done = idle.beginWrite()
    advance(40 * 60_000)
    expect(await idle.reasons()).toEqual(['write'])
    done()
    done()
    expect(await idle.reasons()).toEqual(['activity'])
    advance(30 * 60_000)
    expect(await idle.reasons()).toEqual([])
  })

  it('爬坡、搬存储、插件外的出片、页面没保存或没回话都不空；查不出的算忙', async () => {
    const make = (sources: Partial<ConstructorParameters<typeof IdleCheck>[0]>) =>
      new IdleCheck({
        conversations: () => ({ running: 0, waiting: 0, queued: 0 }),
        plugins: async () => ({ kinds: [], unanswered: 0 }),
        ...sources,
      })
    expect(await make({ climbs: () => true }).reasons()).toEqual(['climb'])
    expect(await make({ storage: () => true }).reasons()).toEqual(['storage'])
    expect(await make({ renders: async () => true }).reasons()).toEqual(['render'])
    expect(await make({ unsaved: async () => true }).reasons()).toEqual(['unsaved'])
    expect(await make({ renders: () => Promise.reject(new Error('x')) }).reasons()).toEqual(['render'])
    expect(await make({ unsaved: () => Promise.reject(new Error('x')) }).reasons()).toEqual(['unsaved'])
    expect(
      await make({
        climbs: () => false,
        storage: () => false,
        renders: async () => false,
        unsaved: async () => false,
      }).reasons(),
    ).toEqual([])
  })

  it('剪辑插件的数据目录里有 renders/active.json 就算有出片，插件停着也一样', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dfs-idle-renders-'))
    try {
      expect(await rendersOutside(join(dir, 'missing'))).toBe(false)
      mkdirSync(join(dir, 'p1', 'renders'), { recursive: true })
      mkdirSync(join(dir, 'p2', 'renders'), { recursive: true })
      expect(await rendersOutside(dir)).toBe(false)
      writeFileSync(join(dir, 'p2', 'renders', 'active.json'), '{}')
      expect(await rendersOutside(dir)).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
