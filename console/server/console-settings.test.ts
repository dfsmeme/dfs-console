import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ConsoleEvent, SettingInfo, SettingResponse, SettingsSnapshot } from '../shared/api.ts'
import {
  checkNewProjectsDir,
  defineConsoleSettings,
  prepareDefaultProjectsDir,
  settleProjectsDirDefault,
  startConsoleListener,
} from './console-settings.ts'
import { openDataDir } from './db.ts'
import { ConsoleListener, LAN_HOST, LOCAL_HOST } from './listener.ts'
import { expandHome } from './paths.ts'
import { type Env, Settings } from './settings.ts'
import { TailscaleCommandError } from './tailscale.ts'
import { startTestConsole, type TestConsole } from './test-console.ts'
import { openEventClient, pairCookie, tempDir, until } from './testing.ts'

const cleanups: (() => unknown)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

function scratch() {
  const dir = tempDir('dfs-console-settings-')
  cleanups.push(dir.remove)
  return dir.dir
}

describe('目录的检查', () => {
  it('~ 展开成家目录', () => {
    expect(expandHome('~', '/home/me')).toBe('/home/me')
    expect(expandHome('~/Projects/dfs', '/home/me')).toBe('/home/me/Projects/dfs')
    expect(expandHome('/srv/~x', '/home/me')).toBe('/srv/~x')
  })

  it('存的是展开、规整后的绝对路径', () => {
    const home = scratch()
    mkdirSync(join(home, 'videos'))
    expect(checkNewProjectsDir('~/videos/', home)).toEqual({ ok: true, value: join(home, 'videos') })
    expect(checkNewProjectsDir(`${home}/videos/../videos`, home)).toEqual({ ok: true, value: join(home, 'videos') })
  })

  it('相对路径、不存在、不是目录都不行，写明是哪一种', () => {
    const home = scratch()
    writeFileSync(join(home, 'file.txt'), 'x')
    expect(checkNewProjectsDir('videos', home)).toEqual({ ok: false, error: '需填写绝对路径（以 / 或 ~ 开头）' })
    expect(checkNewProjectsDir('~/missing', home)).toEqual({ ok: false, error: '目录不存在：~/missing' })
    expect(checkNewProjectsDir('~/file.txt', home)).toEqual({ ok: false, error: '不是目录：~/file.txt' })
    expect(checkNewProjectsDir('/nowhere/at/all', home)).toEqual({ ok: false, error: '目录不存在：/nowhere/at/all' })
  })

  it.skipIf(process.getuid?.() === 0)('读不了、写不进的目录不行', () => {
    const home = scratch()
    const locked = join(home, 'locked')
    const readOnly = join(home, 'read-only')
    mkdirSync(locked)
    mkdirSync(readOnly)
    chmodSync(locked, 0o000)
    chmodSync(readOnly, 0o500)
    cleanups.push(() => chmodSync(locked, 0o700))
    cleanups.push(() => chmodSync(readOnly, 0o700))
    expect(checkNewProjectsDir(locked, home)).toEqual({ ok: false, error: '无法读取目录（没有权限）：~/locked' })
    expect(checkNewProjectsDir(readOnly, home)).toEqual({ ok: false, error: '无法写入目录（没有权限）：~/read-only' })
  })
})

async function start(options: { env?: Env } = {}) {
  const c = await startTestConsole({ env: { DFS_CONSOLE_PROJECTS_DIR: undefined, ...options.env } })
  cleanups.push(c.close)
  const cookie = await pairCookie(c)
  return { c, cookie }
}

function client(c: TestConsole, cookie: string) {
  const get = async <T>(path: string) => (await fetch(`${c.origin}${path}`, { headers: { cookie } })).json() as T
  const post = (path: string, body?: unknown) =>
    fetch(`${c.origin}${path}`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  const setting = async (key: string, value: unknown) => {
    const res = await post(`/api/settings/${key}`, { value })
    return { status: res.status, body: (await res.json()) as SettingResponse | { error: string } }
  }
  return { get, post, setting }
}

function info(snapshot: SettingsSnapshot, key: string) {
  const found = snapshot.settings.find((setting) => setting.key === key)
  if (!found) throw new Error(`没有 ${key}`)
  return found
}

describe('设置的接口', () => {
  it('只有已配对设备可以确认 HTTPS 端口，非整数、越界和字符串均拒绝', async () => {
    const { c, cookie } = await start()
    const url = '/api/reachability/https'
    expect((await fetch(c.origin + url, { method: 'PUT' })).status).toBe(401)
    for (const port of [0, -1, 1.5, 65536, '443', null, true, {}, []])
      expect(
        (
          await fetch(c.origin + url, {
            method: 'PUT',
            headers: { cookie, 'content-type': 'application/json' },
            body: JSON.stringify({ port, expected: 443 }),
          })
        ).status,
      ).toBe(400)
    expect(c.tailnet.portInfo.port).toBe(443)
  })

  it('要配对才能看和改', async () => {
    const { c } = await start()
    expect((await fetch(`${c.origin}/api/settings`)).status).toBe(401)
    const res = await fetch(`${c.origin}/api/settings/console.theme`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ value: 'dark' }),
    })
    expect(res.status).toBe(401)
  })

  it('列出基础分区的各项、当前值和来源；主题、模板不在设置里', async () => {
    const { c, cookie } = await start()
    const snapshot = await client(c, cookie).get<SettingsSnapshot>('/api/settings')
    expect(snapshot.sections[0]).toEqual({ id: 'general', title: { zh: '基础', en: 'General' }, problem: null })
    expect(snapshot.settings.filter((setting) => setting.section === 'general').map((setting) => setting.key)).toEqual([
      'console.newProjectsDir',
      'console.tailnet',
      'console.lanDirect',
      'console.language',
      'console.autoTitles',
      'console.composerPredictions',
      'console.machineName',
    ])
    expect(info(snapshot, 'console.composerPredictions').value).toBe(false)
    expect(info(snapshot, 'console.autoTitles')).toMatchObject({ value: true, source: 'default', note: null })
    expect(info(snapshot, 'console.lanDirect')).toMatchObject({ value: true, source: 'default', note: null })
    expect(info(snapshot, 'console.newProjectsDir')).toMatchObject({
      source: 'default',
      env: 'DFS_CONSOLE_PROJECTS_DIR',
      path: true,
    })
    expect(info(snapshot, 'console.tailnet').path).toBe(false)
    expect(info(snapshot, 'console.newProjectsDir').note?.text).toContain('目录不存在')
    expect(info(snapshot, 'console.newProjectsDir').note?.text).toContain('无法新建项目')
    expect(info(snapshot, 'console.tailnet')).toMatchObject({
      value: false,
      source: 'env',
      env: 'DFS_CONSOLE_TAILSCALE',
    })
  })

  it('改了推给所有打开着的页面，恢复默认也推', async () => {
    const dir = scratch()
    const { c, cookie } = await start()
    const api = client(c, cookie)
    const events = await openEventClient<ConsoleEvent>(`${c.origin}/api/events`, { cookie })
    cleanups.push(events.close)
    const changed = await api.setting('console.newProjectsDir', dir)
    expect(changed).toMatchObject({ status: 200, body: { ok: true, setting: { value: dir, source: 'stored' } } })
    const reset = await api.post('/api/settings/console.newProjectsDir/reset')
    expect(await reset.json()).toMatchObject({ ok: true, setting: { source: 'default' } })
    const sources = () =>
      events.messages.flatMap((event) =>
        event.type === 'settings' ? event.settings.map((setting: SettingInfo) => setting.source) : [],
      )
    await until(() => sources().length === 2)
    expect(sources()).toEqual(['stored', 'default'])
  })

  it('语言没设过时第一个打开的页面说了算，之后再报不改', async () => {
    const { c, cookie } = await start()
    const api = client(c, cookie)
    const before = await api.get<SettingsSnapshot>('/api/settings')
    expect(info(before, 'console.language').source).toBe('default')
    const first = await api.post('/api/language/claim', { language: 'en' })
    expect(await first.json()).toMatchObject({ ok: true, setting: { value: 'en', source: 'stored' } })
    const second = await api.post('/api/language/claim', { language: 'zh' })
    expect(await second.json()).toMatchObject({ ok: true, setting: { value: 'en', source: 'stored' } })
    expect((await api.post('/api/language/claim', { language: 'fr' })).status).toBe(400)
    expect(await api.setting('console.language', 'zh')).toMatchObject({ body: { ok: true, setting: { value: 'zh' } } })
  })

  it('值不合格时回 ok: false 和原因（不算请求出错），存下的值不变', async () => {
    const { c, cookie } = await start()
    const api = client(c, cookie)
    const missing = join(scratch(), 'missing')
    expect(await api.setting('console.newProjectsDir', missing)).toEqual({
      status: 200,
      body: { ok: false, error: `目录不存在：${missing}` },
    })
    expect((await api.post('/api/settings/console.newProjectsDir', {})).status).toBe(400)
    expect((await api.post('/api/settings/console.templateDir', { value: scratch() })).status).toBe(404)
    expect((await api.post('/api/settings/console.theme', { value: 'dark' })).status).toBe(404)
    const snapshot = await api.get<SettingsSnapshot>('/api/settings')
    expect(info(snapshot, 'console.newProjectsDir').source).toBe('default')
  })

  it('环境变量指定的项页上改不了', async () => {
    const dir = scratch()
    const { c, cookie } = await start({ env: { DFS_CONSOLE_PROJECTS_DIR: dir } })
    const api = client(c, cookie)
    expect(c.settings.info('console.newProjectsDir')).toMatchObject({ value: dir, source: 'env' })
    expect(await api.setting('console.newProjectsDir', scratch())).toEqual({
      status: 409,
      body: { error: '由环境变量 DFS_CONSOLE_PROJECTS_DIR 指定，无法在此修改' },
    })
    expect(await api.setting('console.tailnet', true)).toEqual({
      status: 409,
      body: { error: '由环境变量 DFS_CONSOLE_TAILSCALE 指定，无法在此修改' },
    })
    expect((await api.post('/api/settings/console.tailnet/reset')).status).toBe(409)
  })
})

describe('原来的根目录', () => {
  it('存过的根目录搬成新建的项目放在哪，只搬一次', () => {
    const data = tempDir()
    cleanups.push(data.remove)
    const db = openDataDir(data.dir)
    cleanups.push(() => db.close())
    db.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('console.projectsRoot', ?, 1)").run(
      JSON.stringify('/srv/videos'),
    )
    const settings = new Settings({ db, env: {} })
    defineConsoleSettings(settings, { home: data.dir })
    expect(settings.info('console.newProjectsDir')).toMatchObject({ value: '/srv/videos', source: 'stored' })
    expect(db.prepare("SELECT key FROM settings WHERE key = 'console.projectsRoot'").get()).toBeUndefined()
    settings.reset('console.newProjectsDir')
    const again = new Settings({ db, env: {} })
    defineConsoleSettings(again, { home: data.dir })
    expect(again.info('console.newProjectsDir').source).toBe('default')
  })
})

describe('内网直连的开关', () => {
  const key = 'console.lanDirect'

  it.each([undefined, false, true])('旧工作台升级，保留存过的值（%s），没存过才默认开', (stored) => {
    const home = scratch()
    const db = openDataDir(home)
    cleanups.push(() => db.close())
    if (stored !== undefined)
      db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, 1)').run(key, JSON.stringify(stored))
    const settings = new Settings({ db, env: {} })
    defineConsoleSettings(settings, { existingInstall: true, home })
    expect(settings.info(key)).toMatchObject({
      defaultValue: true,
      value: stored ?? true,
      source: stored === undefined ? 'default' : 'stored',
    })
  })

  it('新装默认直连，手动关闭立即改为只监听本机，重启仍关着，恢复默认后重新直连', async () => {
    const home = scratch()
    async function boot() {
      const db = openDataDir(home)
      const settings = new Settings({ db, env: {} })
      defineConsoleSettings(settings, { home })
      const server = createServer()
      const listener = new ConsoleListener({ server, port: 0 })
      const close = async () => {
        if (server.listening) await new Promise((done) => server.close(done))
        if (db.isOpen) db.close()
      }
      cleanups.push(close)
      await startConsoleListener(settings, listener)
      return { settings, server, listener, close }
    }

    const first = await boot()
    expect(first.server.address()).toMatchObject({ address: LAN_HOST })
    first.settings.set(key, false)
    await until(() => first.listener.state.kind === 'off')
    expect(first.server.address()).toMatchObject({ address: LOCAL_HOST })
    await first.close()

    const again = await boot()
    expect(again.settings.info(key)).toMatchObject({ value: false, source: 'stored' })
    expect(again.server.address()).toMatchObject({ address: LOCAL_HOST })
    expect(again.settings.reset(key)).toMatchObject({ value: true, source: 'default' })
    await until(() => again.listener.state.kind === 'on')
    expect(again.server.address()).toMatchObject({ address: LAN_HOST })
  })

  it('隔离联调始终关着，已存的开启值不生效，也不能从页面改', () => {
    const home = scratch()
    const db = openDataDir(home)
    cleanups.push(() => db.close())
    db.prepare("INSERT INTO settings (key, value, updated_at) VALUES (?, 'true', 1)").run(key)
    const settings = new Settings({ db, env: { DFS_CONSOLE_ISOLATED_HOST: '127.2.3.4' } })
    defineConsoleSettings(settings, { isolated: true, home })
    expect(settings.info(key)).toMatchObject({ value: false, source: 'env' })
    expect(() => settings.set(key, true)).toThrow('DFS_CONSOLE_ISOLATED_HOST')
  })
})

describe('远程访问的开关', () => {
  it('没有环境变量时能在页上开关，状态跟着变', async () => {
    const calls: string[] = []
    const c = await startTestConsole({
      env: { DFS_CONSOLE_TAILSCALE: undefined },
      tailscale: async (args) => {
        calls.push(args.join(' '))
        throw new TailscaleCommandError('missing', 'spawn tailscale ENOENT')
      },
    })
    cleanups.push(c.close)
    const states: string[] = []
    c.tailnet.onChange((state) => states.push(state.kind === 'problem' ? state.message : state.kind))
    expect(c.settings.info('console.tailnet')).toMatchObject({ value: true, source: 'default' })
    c.settings.set('console.tailnet', false)
    c.settings.set('console.tailnet', true)
    await until(() => states.some((text) => text.startsWith('未安装 tailscale')))
    expect(states[0]).toBe('busy')
    expect(calls[0]).toBe('status --json')
  })
})

describe('新建项目的目录的默认值', () => {
  function fresh(hadDatabase: boolean, stored?: string) {
    const data = tempDir()
    cleanups.push(data.remove)
    const db = openDataDir(data.dir)
    cleanups.push(() => db.close())
    if (stored)
      db.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('console.newProjectsDir', ?, 1)").run(
        JSON.stringify(stored),
      )
    const settings = new Settings({ db, env: {} })
    defineConsoleSettings(settings, { home: data.dir, existingInstall: settleProjectsDirDefault(db, hadDatabase) })
    return { settings, home: data.dir, db }
  }

  it('新装的默认放在 ~/Documents/DFS Console，第一次启动时建好，能改', () => {
    const { settings, home } = fresh(false)
    const dir = join(home, 'Documents', 'DFS Console')
    expect(settings.info('console.newProjectsDir')).toMatchObject({ value: dir, source: 'default' })
    expect(existsSync(dir)).toBe(false)
    expect(prepareDefaultProjectsDir(settings, home)).toBe(dir)
    expect(existsSync(dir)).toBe(true)
    expect(prepareDefaultProjectsDir(settings, home)).toBeNull()
    const other = join(home, 'videos')
    mkdirSync(other)
    expect(settings.set('console.newProjectsDir', other)).toMatchObject({ value: other, source: 'stored' })
  })

  it('装过的（库已经在）没存过时留在原来的 ~/Projects/dfs，不建新目录', () => {
    const { settings, home } = fresh(true)
    expect(settings.info('console.newProjectsDir')).toMatchObject({
      value: join(home, 'Projects', 'dfs'),
      source: 'stored',
    })
    expect(prepareDefaultProjectsDir(settings, home)).toBeNull()
    expect(existsSync(join(home, 'Documents'))).toBe(false)
  })

  it('新装的重启以后还是新的默认，不当成装过的', () => {
    const { db, home } = fresh(false)
    expect(settleProjectsDirDefault(db, true)).toBe(false)
    const again = new Settings({ db, env: {} })
    defineConsoleSettings(again, { home, existingInstall: false })
    expect(again.info('console.newProjectsDir')).toMatchObject({
      value: join(home, 'Documents', 'DFS Console'),
      source: 'default',
    })
  })

  it('存过的不动', () => {
    const { settings } = fresh(true, '/srv/videos')
    expect(settings.info('console.newProjectsDir')).toMatchObject({ value: '/srv/videos', source: 'stored' })
  })
})
