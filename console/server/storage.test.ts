import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { PluginStorage } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ConsoleEvent, StorageChangeResponse, StorageStatus } from '../shared/api.ts'
import { tildePath } from '../shared/home-path.ts'
import { openDatabase } from './db.ts'
import { NOT_ABSOLUTE } from './paths.ts'
import { MOVE_BUSY, STORAGE_MOVE_KEY, Storage } from './storage.ts'
import {
  CONSOLE_REPO,
  echoGlobalPlugin,
  makeVideoRepo,
  pairCookie,
  startTestConsole,
  type TestConsole,
  tempDir,
  until,
  writeText,
} from './testing.ts'

let scratch: ReturnType<typeof tempDir>

beforeEach(() => {
  scratch = tempDir('dfs-storage-')
})

afterEach(() => {
  chmodSync(scratch.dir, 0o755)
  scratch.remove()
})

function bareStorage(options: { projectDirs?: string[]; fixedStorage?: boolean } = {}) {
  const db = openDatabase(':memory:')
  return new Storage({
    db,
    home: join(scratch.dir, 'home'),
    fixedStorage: options.fixedStorage,
    userHome: scratch.dir,
    consoleRepo: CONSOLE_REPO,
    plugins: () => [echoGlobalPlugin()],
    projectDirs: () => options.projectDirs ?? [],
    sync: async () => [],
  })
}

describe('存储目录的检查', () => {
  it('联调实例只用自己的存储目录，不创建或迁移到指定的其他目录', async () => {
    const storage = bareStorage({ fixedStorage: true })
    const other = join(scratch.dir, 'outside')
    expect(await storage.change(other)).toMatchObject({ ok: false })
    expect(storage.checkDir(other).ok).toBe(false)
    expect(storage.dir()).toBe(storage.defaultDir)
    expect(existsSync(other)).toBe(false)
  })

  it('默认在家目录的 storage/，启动时建好', () => {
    const storage = bareStorage()
    expect(storage.dir()).toBe(join(scratch.dir, 'home', 'storage'))
    expect(existsSync(storage.defaultDir)).toBe(true)
    expect(storage.status()).toMatchObject({ kind: 'local', problem: null, users: [{ id: 'echo-global' }] })
    expect(storage.status().free).toBeGreaterThan(0)
  })

  it('~ 展开，不存在就建', () => {
    const result = bareStorage().checkDir('~/big/disk/storage')
    expect(result).toEqual({ ok: true, dir: join(scratch.dir, 'big', 'disk', 'storage'), creates: true })
    expect(existsSync(join(scratch.dir, 'big', 'disk', 'storage'))).toBe(true)
  })

  it('要绝对路径', () => {
    expect(bareStorage().checkDir('storage')).toEqual({ ok: false, error: NOT_ABSOLUTE() })
  })

  it('在工作台仓库里面的不收', () => {
    expect(bareStorage().checkDir(join(CONSOLE_REPO, 'tmp-storage'))).toMatchObject({
      ok: false,
      error: expect.stringContaining('位于工作台仓库内'),
    })
    expect(existsSync(join(CONSOLE_REPO, 'tmp-storage'))).toBe(false)
  })

  it('在视频项目里面的不收，经软链接进去的也一样', () => {
    const repo = makeVideoRepo(scratch.dir, '003_demo')
    expect(bareStorage().checkDir(join(repo, 'resources', 'storage'))).toEqual({
      ok: false,
      error: '位于视频项目 ~/003_demo 内，请选择它以外的目录',
    })
    symlinkSync(repo, join(scratch.dir, 'link'))
    expect(bareStorage().checkDir(join(scratch.dir, 'link', 'x'))).toMatchObject({ ok: false })
  })

  it('在项目列表里的项目目录里面也不收（哪怕 remotion/package.json 不在了）', () => {
    const projectDir = join(scratch.dir, 'old-project')
    mkdirSync(projectDir)
    expect(bareStorage({ projectDirs: [projectDir] }).checkDir(join(projectDir, 'storage'))).toMatchObject({
      ok: false,
      error: expect.stringContaining('位于视频项目'),
    })
  })

  it('写不进去的不收，建出来的空目录收回', () => {
    const locked = join(scratch.dir, 'locked')
    mkdirSync(locked)
    chmodSync(locked, 0o555)
    let result: ReturnType<Storage['checkDir']>
    try {
      result = bareStorage().checkDir(join(locked, 'storage'))
    } finally {
      chmodSync(locked, 0o755)
    }
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('没有权限') })
    const readOnly = join(scratch.dir, 'ro')
    mkdirSync(readOnly)
    chmodSync(readOnly, 0o555)
    let second: ReturnType<Storage['checkDir']>
    try {
      second = bareStorage().checkDir(readOnly)
    } finally {
      chmodSync(readOnly, 0o755)
    }
    expect(second).toEqual({ ok: false, error: '无法写入目录（没有权限）：~/ro' })
  })

  it('/proc 这类建不了目录的地方马上回原因，不会卡住', () => {
    expect(bareStorage().checkDir('/proc/dfs-storage-test/x')).toMatchObject({
      ok: false,
      error: expect.stringContaining('无法创建目录'),
    })
  })

  it('和现在的存储目录互相包含的不收', () => {
    const storage = bareStorage()
    expect(storage.checkDir(join(storage.defaultDir, 'inner'))).toMatchObject({
      ok: false,
      error: expect.stringContaining('位于当前存储目录'),
    })
    expect(storage.checkDir(join(scratch.dir, 'home'))).toMatchObject({
      ok: false,
      error: expect.stringContaining('包含当前存储目录'),
    })
    expect(storage.checkDir(storage.defaultDir)).toEqual({ ok: true, dir: storage.defaultDir, creates: false })
  })
})

describe('换存储目录', () => {
  let c: TestConsole
  let events: StorageStatus[]

  beforeEach(async () => {
    c = await startTestConsole({ plugins: [echoGlobalPlugin()] })
    events = []
    c.hub.subscribe((event: ConsoleEvent) => {
      if (event.type === 'storage') events.push(event.storage)
    })
  })

  afterEach(async () => {
    await c.close()
  })

  async function pluginStorage() {
    const target = c.host.acquire(null, 'echo-global')
    if (!target) throw new Error('插件没在跑')
    const res = await fetch(`http://127.0.0.1:${target.port}/plugins/echo-global/storage`, {
      headers: { 'x-dfs-plugin-token': target.token },
    })
    return (await res.json()) as { launched: PluginStorage; received: PluginStorage[] }
  }

  it('启动插件时把存储配置和它的前缀传进去', async () => {
    await c.host.ensureStarted(null, 'echo-global')
    expect((await pluginStorage()).launched).toEqual({
      config: { kind: 'local', dir: c.storage.defaultDir, prefix: 'echo-global/' },
      moving: false,
    })
  })

  it('没有文件时直接换，正在跑的插件换成新配置', async () => {
    await c.host.ensureStarted(null, 'echo-global')
    const next = join(scratch.dir, 'next')
    const result = await c.storage.change(next)
    expect(result).toMatchObject({ ok: true, status: { dir: next, move: null } })
    expect((await pluginStorage()).received).toEqual([
      { config: { kind: 'local', dir: next, prefix: 'echo-global/' }, moving: false },
    ])
  })

  it('有文件时先让插件停下写入，搬完再换成新配置；进度经事件推出去', async () => {
    const old = c.storage.defaultDir
    writeText(join(old, 'echo-global', 'files', 'a.bin'), Buffer.alloc(50_000, 1))
    writeText(join(old, 'unrelated', 'keep.txt'), 'keep')
    await c.host.ensureStarted(null, 'echo-global')
    const next = join(scratch.dir, 'next')
    const started = await c.storage.change(next)
    expect(started).toMatchObject({ ok: true })
    expect(await c.storage.change(join(scratch.dir, 'other'))).toEqual({ ok: false, error: MOVE_BUSY() })
    await c.storage.whenIdle()
    expect(c.storage.dir()).toBe(next)
    expect(readFileSync(join(next, 'echo-global', 'files', 'a.bin')).length).toBe(50_000)
    expect(existsSync(join(old, 'echo-global'))).toBe(false)
    expect(readFileSync(join(old, 'unrelated', 'keep.txt'), 'utf8')).toBe('keep')
    expect((await pluginStorage()).received).toEqual([
      { config: { kind: 'local', dir: old, prefix: 'echo-global/' }, moving: true },
      { config: { kind: 'local', dir: next, prefix: 'echo-global/' }, moving: false },
    ])
    const states = events.map((event) => event.move?.state)
    expect(states[0]).toBe('pausing')
    expect(states).toContain('moving')
    expect(states.at(-1)).toBe('done')
    expect(events.at(-1)?.move).toMatchObject({ from: old, to: next, error: null })
    expect(c.db.prepare('SELECT 1 FROM settings WHERE key = ?').get(STORAGE_MOVE_KEY)).toBeUndefined()
    expect(c.storage.status().old).toEqual([])
  })

  it('跨盘时拷过去核对，旧文件留到确认再删', async () => {
    await c.close()
    c = await startTestConsole({
      plugins: [echoGlobalPlugin()],
      storage: { moveOptions: { sameDevice: async () => false } },
    })
    const old = c.storage.defaultDir
    writeText(join(old, 'echo-global', 'a', 'b.txt'), 'b')
    const next = join(scratch.dir, 'other-disk')
    await c.storage.change(next)
    await c.storage.whenIdle()
    expect(c.storage.status().move).toMatchObject({ state: 'done', mode: 'copy', doneFiles: 1, totalFiles: 1 })
    expect(readFileSync(join(next, 'echo-global', 'a', 'b.txt'), 'utf8')).toBe('b')
    expect(readFileSync(join(old, 'echo-global', 'a', 'b.txt'), 'utf8')).toBe('b')
    expect(c.storage.status().old).toMatchObject([{ dir: old, prefixes: ['echo-global/'], bytes: 1 }])
    expect(await c.storage.removeOld(old)).toMatchObject({ ok: true, leftovers: [], status: { old: [] } })
    expect(existsSync(join(old, 'echo-global'))).toBe(false)
    expect(readFileSync(join(next, 'echo-global', 'a', 'b.txt'), 'utf8')).toBe('b')
  })

  it('同一块盘挪不动（文件被占用）就改成拷，旧文件留着', async () => {
    await c.close()
    c = await startTestConsole({
      plugins: [echoGlobalPlugin()],
      storage: {
        moveOptions: {
          renameDir: async () => {
            throw Object.assign(new Error('busy'), { code: 'EBUSY' })
          },
        },
      },
    })
    const old = c.storage.defaultDir
    writeText(join(old, 'echo-global', 'a.txt'), 'a')
    const next = join(scratch.dir, 'next')
    await c.storage.change(next)
    await c.storage.whenIdle()
    expect(c.storage.status()).toMatchObject({ dir: next, move: { state: 'done', mode: 'copy' } })
    expect(c.storage.status().old).toMatchObject([{ dir: old }])
  })

  it('预检只读：列出要搬的、同盘与否、剩余空间、冲突和在跑的任务，不建目录', async () => {
    writeText(join(c.storage.defaultDir, 'echo-global', 'a.txt'), 'abc')
    writeText(join(c.storage.defaultDir, 'echo-global', 'sub', 'b.txt'), 'de')
    const next = join(scratch.dir, 'plan', 'next')
    const planned = await c.storage.plan(next)
    expect(planned).toMatchObject({
      ok: true,
      plan: {
        to: next,
        same: false,
        creates: true,
        files: 2,
        bytes: 5,
        sameDisk: true,
        writable: true,
        prefixes: [{ prefix: 'echo-global/', files: 2, bytes: 5, conflict: false }],
        blockers: [],
      },
    })
    expect(existsSync(join(scratch.dir, 'plan'))).toBe(false)
    writeText(join(next, 'echo-global', 'x.txt'), 'x')
    const conflict = await c.storage.plan(next)
    expect(conflict.ok && conflict.plan.prefixes[0]?.conflict).toBe(true)
    expect(conflict.ok && conflict.plan.blockers).toEqual([
      '新目录中已有非空的 echo-global/，请选择空目录或先移走这些文件',
    ])
  })

  it('预检：写不进去的目录挡住', async () => {
    const locked = join(scratch.dir, 'locked')
    mkdirSync(locked)
    chmodSync(locked, 0o500)
    try {
      const planned = await c.storage.plan(join(locked, 'x'))
      expect(planned.ok && planned.plan.writable).toBe(false)
      expect(planned.ok && planned.plan.blockers[0]).toContain('无法写入目录')
    } finally {
      chmodSync(locked, 0o755)
    }
  })

  it('不能打断的任务超时：写明是哪个，选不搬时设置不变、插件恢复', async () => {
    await c.close()
    c = await startTestConsole({ plugins: [echoGlobalPlugin()], storage: { pauseTimeoutMs: 300 } })
    process.env.ECHO_SLOW_PAUSE = '60000'
    try {
      await c.host.ensureStarted(null, 'echo-global')
    } finally {
      delete process.env.ECHO_SLOW_PAUSE
    }
    const old = c.storage.defaultDir
    writeText(join(old, 'echo-global', 'a.txt'), 'a')
    await c.storage.change(join(scratch.dir, 'made', 'next'))
    await until(() => c.storage.status().move?.state === 'waiting')
    expect(c.storage.status().move?.waitingFor).toEqual(['全局回声：slow write'])
    expect(c.storage.decide(false)).toBe(true)
    await c.storage.whenIdle()
    expect(c.storage.status()).toMatchObject({ dir: old, move: { state: 'cancelled' } })
    expect(existsSync(join(scratch.dir, 'made'))).toBe(false)
    expect((await pluginStorage()).received.at(-1)).toMatchObject({ moving: false })
  })

  it('不能打断的任务超时后选接着等，做完就搬', async () => {
    await c.close()
    c = await startTestConsole({ plugins: [echoGlobalPlugin()], storage: { pauseTimeoutMs: 300 } })
    process.env.ECHO_SLOW_PAUSE = '700'
    try {
      await c.host.ensureStarted(null, 'echo-global')
    } finally {
      delete process.env.ECHO_SLOW_PAUSE
    }
    writeText(join(c.storage.defaultDir, 'echo-global', 'a.txt'), 'a')
    const next = join(scratch.dir, 'next')
    await c.storage.change(next)
    await until(() => c.storage.status().move?.state === 'waiting')
    let running = true
    void c.storage.whenIdle().then(() => {
      running = false
    })
    while (running) {
      c.storage.decide(true)
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    expect(c.storage.status()).toMatchObject({ dir: next, move: { state: 'done' } })
  })

  it('存的目录读不出来：报出来，不退回默认目录，不启动用存储的插件；换个能用的目录后恢复', async () => {
    c.db
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 0)')
      .run('console.storageDir', JSON.stringify('D:\\DFS\\storage'))
    const status = c.storage.status()
    expect(status.dir).toBeNull()
    expect(status.unreadable).toBe('无法读取已保存的存储目录：D:\\DFS\\storage（不是这台电脑上的完整路径）')
    expect(c.storage.pluginStorage(echoGlobalPlugin())).toBeNull()
    await c.host.ensureStarted(null, 'echo-global').catch(() => {})
    expect(c.host.status(null, 'echo-global')).toMatchObject({ state: 'failed' })
    const next = join(scratch.dir, 'fixed')
    expect(await c.storage.change(next)).toMatchObject({ ok: true, status: { dir: next, unreadable: null } })
    await until(() => c.host.status(null, 'echo-global')?.state === 'running')
    expect((await pluginStorage()).launched).toMatchObject({ config: { dir: next } })
  })

  it('存的目录不在了（如拔掉的盘）也一样报出来', async () => {
    c.db
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 0)')
      .run('console.storageDir', JSON.stringify(join(scratch.dir, 'gone')))
    expect(c.storage.status()).toMatchObject({ dir: null, unreadable: expect.stringContaining('gone') })
    expect(existsSync(join(scratch.dir, 'gone'))).toBe(false)
  })

  it('插件停不下写入就不搬，写明是哪个插件', async () => {
    process.env.ECHO_REFUSE_PAUSE = '1'
    try {
      await c.host.ensureStarted(null, 'echo-global')
    } finally {
      delete process.env.ECHO_REFUSE_PAUSE
    }
    const old = c.storage.defaultDir
    writeText(join(old, 'echo-global', 'a.txt'), 'a')
    await c.storage.change(join(scratch.dir, 'next'))
    await c.storage.whenIdle()
    expect(c.storage.dir()).toBe(old)
    expect(c.storage.status().move).toMatchObject({
      state: 'failed',
      error: '迁移失败：全局回声未停止写入（停不下来）',
    })
    expect(readFileSync(join(old, 'echo-global', 'a.txt'), 'utf8')).toBe('a')
    expect((await pluginStorage()).received.at(-1)).toEqual({
      config: { kind: 'local', dir: old, prefix: 'echo-global/' },
      moving: false,
    })
  })

  it('新目录里已经有这个插件的文件就不搬', async () => {
    writeText(join(c.storage.defaultDir, 'echo-global', 'a.txt'), 'a')
    const next = join(scratch.dir, 'next')
    writeText(join(next, 'echo-global', 'b.txt'), 'b')
    expect(await c.storage.change(next)).toEqual({
      ok: false,
      error: '新目录中已有非空的 echo-global/，请选择空目录或先移走这些文件',
    })
  })

  it('搬到一半失败：原来的文件不动，写明哪里错了', async () => {
    await c.close()
    c = await startTestConsole({
      plugins: [echoGlobalPlugin()],
      storage: { moveOptions: { sameDevice: async () => false, hashFile: async () => 'x' } },
    })
    const old = c.storage.defaultDir
    writeText(join(old, 'echo-global', 'a.txt'), 'a')
    await c.storage.change(join(scratch.dir, 'next'))
    await c.storage.whenIdle()
    expect(c.storage.dir()).toBe(old)
    expect(c.storage.status().move?.error).toBe(
      `核对 echo-global/a.txt 失败：复制后的内容与原文件不一致，原文件未改动，仍在 ${tildePath(old, homedir())}`,
    )
    expect(existsSync(join(scratch.dir, 'next', 'echo-global'))).toBe(false)
  })

  it('上次搬到一半工作台退出了：启动时收拾新目录里没搬完的', async () => {
    const old = c.storage.defaultDir
    writeText(join(old, 'echo-global', 'a.txt'), 'a')
    const next = join(scratch.dir, 'next')
    writeText(join(next, 'echo-global', 'partial.txt'), 'p')
    c.db
      .prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 0)')
      .run(STORAGE_MOVE_KEY, JSON.stringify({ from: old, to: next, prefixes: ['echo-global/'] }))
    expect(await c.storage.recover()).toEqual([`已删除未迁移完成的 ${join(next, 'echo-global/')}`])
    expect(existsSync(join(next, 'echo-global'))).toBe(false)
    expect(readFileSync(join(old, 'echo-global', 'a.txt'), 'utf8')).toBe('a')
    expect(await c.storage.recover()).toEqual([])
  })

  it('接口：GET 看状态，POST 换目录，不能用的目录回 ok: false', async () => {
    const cookie = await pairCookie(c)
    const status = (await (await fetch(`${c.origin}/api/storage`, { headers: { cookie } })).json()) as StorageStatus
    expect(status).toMatchObject({ kind: 'local', dir: c.storage.defaultDir, defaultDir: c.storage.defaultDir })
    const post = (dir: string) =>
      fetch(`${c.origin}/api/storage`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ dir }),
      }).then((res) => res.json() as Promise<StorageChangeResponse>)
    expect(await post('relative')).toEqual({ ok: false, error: NOT_ABSOLUTE() })
    const next = join(scratch.dir, 'api')
    const plan = await fetch(`${c.origin}/api/storage/plan`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ dir: next }),
    }).then((res) => res.json())
    expect(plan).toMatchObject({ ok: true, plan: { to: next, blockers: [] } })
    expect(existsSync(next)).toBe(false)
    expect(await post(next)).toMatchObject({ ok: true, status: { dir: next } })
    await until(() => c.storage.dir() === next)
  })
})
