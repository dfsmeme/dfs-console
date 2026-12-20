import { chmodSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sha256 } from './hash.ts'
import { IdleCheck, type PluginWorkAnswer, rendersOutside, rendersToResume } from './idle.ts'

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

  it('剪辑停着时只接管项目和目录匹配的出片，存疑的仍算忙', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dfs-idle-renders-'))
    try {
      expect(await rendersOutside(join(dir, 'missing'))).toBe(false)
      mkdirSync(join(dir, 'p1', 'renders'), { recursive: true })
      const repo = join(realpathSync(dir), 'p2')
      const key = sha256(repo).slice(0, 16)
      mkdirSync(join(repo, '.dfs'), { recursive: true })
      const id = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
      const other = 'prj_01BX5ZZKBKACTAV9WEVGEMMVRZ'
      const identify = (id: string) =>
        writeFileSync(join(repo, '.dfs', 'project.json'), JSON.stringify({ id, engine: 'hyperframes', engineDir: '.' }))
      identify(id)
      mkdirSync(join(dir, key, 'renders'), { recursive: true })
      expect(await rendersOutside(dir)).toBe(false)
      const file = join(dir, key, 'renders', 'active.json')
      const cache = join(dir, 'cache')
      mkdirSync(join(repo, 'out'))
      const active = {
        projectId: id,
        id: 'rnd_1',
        workDir: join(cache, key, 'renders', 'rnd_1'),
        engine: 'hyperframes',
        dir: '.',
        name: 'clip',
        out: join(repo, 'out', 'clip.mp4'),
      }
      const list = () => [
        { id: 'one', dir: 'p1', problem: null },
        { id, dir: repo, problem: null },
      ]
      writeFileSync(file, JSON.stringify(active))
      if (process.platform !== 'win32' && process.getuid?.() !== 0) {
        const blocked = join(dir, 'p1', 'renders')
        const searchable = join(dir, key, 'renders')
        try {
          chmodSync(searchable, 0o111)
          expect(await rendersOutside(dir)).toBe(true)
          chmodSync(blocked, 0)
          expect(await rendersToResume(dir, cache, list)).toEqual([id])
          chmodSync(searchable, 0o700)
          rmSync(file)
          expect(await rendersOutside(dir)).toBe(true)
        } finally {
          chmodSync(blocked, 0o700)
          chmodSync(searchable, 0o700)
        }
        writeFileSync(file, JSON.stringify(active))
      }
      expect(await rendersToResume(dir, cache, list)).toEqual([id])
      expect(await rendersToResume(dir, cache, () => [{ id, dir: repo, problem: 'ID 不符' }])).toEqual([])
      writeFileSync(file, JSON.stringify({ ...active, projectId: other }))
      expect(await rendersToResume(dir, cache, list)).toEqual([])
      writeFileSync(file, JSON.stringify({ ...active, out: join(dir, 'clip.mp4') }))
      expect(await rendersToResume(dir, cache, list)).toEqual([])
      expect(await rendersOutside(dir)).toBe(true)
      writeFileSync(file, JSON.stringify(active))
      identify(other)
      expect(await rendersToResume(dir, cache, list)).toEqual([])
      expect(await rendersOutside(dir)).toBe(true)
      mkdirSync(join(dir, key, 'renders', 'exit'))
      writeFileSync(join(dir, key, 'renders', 'exit', active.id), '1')
      expect(await rendersOutside(dir)).toBe(false)
      identify(id)
      writeFileSync(file, JSON.stringify({ ...active, projectId: undefined }))
      expect(await rendersToResume(dir, cache, list)).toEqual([])
      writeFileSync(
        join(dir, key, 'renders', 'records.json'),
        JSON.stringify({ version: 1, projectId: id, records: [] }),
      )
      renameSync(file, join(dir, key, 'renders', 'storing.json'))
      expect(await rendersOutside(dir)).toBe(true)
      expect(await rendersToResume(dir, cache, list)).toEqual([id])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
