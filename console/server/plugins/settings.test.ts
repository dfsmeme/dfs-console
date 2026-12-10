import { join } from 'node:path'
import { PLUGIN_SETTINGS_ENV, PLUGIN_TOKEN_HEADER, PluginManifest, type PluginSettingValues } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import type {
  ConsoleEvent,
  SettingInfo,
  SettingResponse,
  SettingRestartResponse,
  SettingsSnapshot,
} from '../../shared/api.ts'
import { issuePairingCode } from '../pairing-codes.ts'
import {
  ECHO_PLUGIN_DIR,
  echoPlugin,
  makeVideoRepo,
  startTestConsole,
  type TestConsole,
  tempDir,
  until,
  writeJson,
} from '../testing.ts'
import { PluginHost } from './host.ts'
import { type LoadedPlugin, loadPluginManifests } from './manifests.ts'
import { sidebarOrder } from './settings.ts'

const cleanups: (() => unknown)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function eventually(check: () => Promise<boolean>, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('等待超时')
}

function scratch() {
  const dir = tempDir('dfs-plugin-settings-')
  cleanups.push(dir.remove)
  return dir.dir
}

function brokenPlugin(): LoadedPlugin {
  const dir = scratch()
  writeJson(join(dir, 'broken', 'manifest.json'), {
    id: 'broken',
    name: '写错的',
    scope: 'project',
    command: [
      'node',
      join(ECHO_PLUGIN_DIR, 'server.ts'),
      '--repo',
      '{repoDir}',
      '--port',
      '{port}',
      '--base',
      '{base}',
    ],
    health: 'health',
    settings: [{ name: 'size', label: '大小', input: { type: 'number', min: 1, max: 10 }, default: 99 }],
    settingsPath: 'settings',
  })
  const { plugins, problems } = loadPluginManifests([dir])
  if (problems.length || !plugins[0]) throw new Error(JSON.stringify(problems))
  return plugins[0]
}

async function start(plugins: LoadedPlugin[] = [echoPlugin()]) {
  const c = await startTestConsole({ plugins })
  cleanups.push(c.close)
  const { code } = issuePairingCode(c.db)
  const res = await fetch(`${c.origin}/api/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/142.0' },
    body: JSON.stringify({ token: code }),
  })
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]
  const events: ConsoleEvent[] = []
  cleanups.push(c.hub.subscribe((event) => events.push(event)))
  const post = async <T>(path: string, body?: unknown) => {
    const response = await fetch(`${c.origin}${path}`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: (await response.json()) as T }
  }
  const snapshot = async () =>
    (await (await fetch(`${c.origin}/api/settings`, { headers: { cookie } })).json()) as SettingsSnapshot
  const set = async (key: string, value: unknown) =>
    (await post<SettingResponse>(`/api/settings/${key}`, { value })).body
  return { c, post, snapshot, set, events }
}

async function openProject(c: TestConsole) {
  const id = c.projects.add(makeVideoRepo(c.root, '001_demo')).id
  c.projects.open(id)
  await c.host.ensureStarted(id, 'echo')
  return id
}

async function pluginSettings(c: TestConsole, projectId: string, pluginId = 'echo') {
  const target = c.host.acquire(projectId, pluginId)
  if (!target) throw new Error('插件没在运行')
  const res = await fetch(`http://127.0.0.1:${target.port}/projects/${projectId}/plugins/${pluginId}/settings`, {
    headers: { [PLUGIN_TOKEN_HEADER]: target.token },
  })
  return (await res.json()) as { launched: PluginSettingValues | null; current: PluginSettingValues | null }
}

function find(snapshot: SettingsSnapshot, key: string) {
  const found = snapshot.settings.find((setting) => setting.key === key)
  if (!found) throw new Error(`没有 ${key}`)
  return found
}

describe('插件分区的顺序', () => {
  it('和侧栏一样：先跟着项目的插件，再全局插件，同一类按清单的顺序', () => {
    const plugin = (id: string, scope: 'project' | 'global') => ({ manifest: { id, scope } }) as LoadedPlugin
    const ordered = sidebarOrder([
      plugin('assets', 'global'),
      plugin('editor', 'project'),
      plugin('notes', 'global'),
      plugin('review', 'project'),
    ])
    expect(ordered.map((entry) => entry.manifest.id)).toEqual(['editor', 'review', 'assets', 'notes'])
  })
})

describe('插件的设置在设置页', () => {
  it('清单里声明的设置成为插件的分区，键是 plugins.<插件>.<名字>', async () => {
    const { snapshot } = await start()
    const current = await snapshot()
    expect(current.sections).toEqual([
      { id: 'general', title: { zh: '基础', en: 'General' }, problem: null },
      { id: 'providers', title: 'Provider', problem: null },
      { id: 'plugin:echo', title: '回声', problem: null, icon: null },
    ])
    expect(find(current, 'plugins.echo.greeting')).toMatchObject({
      section: 'plugin:echo',
      label: '问候语',
      input: { type: 'string', maxLength: 40 },
      value: '你好',
      source: 'default',
      applies: 'now',
      env: null,
      group: null,
      pendingRestarts: 0,
    })
    expect(find(current, 'plugins.echo.mode')).toMatchObject({ applies: 'restart', value: 'calm', group: '方式' })
  })

  it('设置写错的插件：分区写明读不出来，别的插件和工作台的设置照常', async () => {
    const { snapshot } = await start([brokenPlugin(), echoPlugin()])
    const current = await snapshot()
    const broken = current.sections.find((section) => section.id === 'plugin:broken')
    expect(broken?.title).toBe('写错的')
    expect(broken?.problem).toContain('settings.0.default')
    expect(current.settings.some((setting) => setting.section === 'plugin:broken')).toBe(false)
    expect(find(current, 'plugins.echo.greeting').value).toBe('你好')
    expect(find(current, 'console.newProjectsDir').key).toBe('console.newProjectsDir')
  })

  it('没有声明设置的插件没有分区', async () => {
    const plugin = echoPlugin()
    const { snapshot } = await start([{ ...plugin, manifest: { ...plugin.manifest, settings: [] } }])
    expect((await snapshot()).sections.map((section) => section.id)).toEqual(['general', 'providers'])
  })

  it('插件没启动时照样能改，值超出范围不存，能恢复默认', async () => {
    const { c, set, post } = await start()
    expect(await set('plugins.echo.greeting', '早')).toMatchObject({ ok: true, setting: { value: '早' } })
    expect(await set('plugins.echo.greeting', 'x'.repeat(41))).toEqual({ ok: false, error: '最多 40 个字符' })
    expect(await set('plugins.echo.mode', 'quiet')).toEqual({ ok: false, error: '只能选 平静、大声' })
    expect(c.settings.get('plugins.echo.greeting')).toBe('早')
    const reset = await post<SettingResponse>('/api/settings/plugins.echo.greeting/reset')
    expect(reset.body).toMatchObject({ ok: true, setting: { value: '你好', source: 'default' } })
  })
})

describe('把值交给插件', () => {
  it('启动时经 DFS_PLUGIN_SETTINGS 带上当前值', async () => {
    const { c, set } = await start()
    await set('plugins.echo.greeting', '早')
    await set('plugins.echo.mode', 'loud')
    const id = await openProject(c)
    expect(await pluginSettings(c, id)).toEqual({
      launched: { greeting: '早', mode: 'loud' },
      current: { greeting: '早', mode: 'loud' },
    })
  })

  it('运行中改了马上推给插件，恢复默认也推', async () => {
    const { c, set, post } = await start()
    const id = await openProject(c)
    await set('plugins.echo.greeting', '晚上好')
    await eventually(async () => (await pluginSettings(c, id)).current?.greeting === '晚上好')
    expect((await pluginSettings(c, id)).launched).toEqual({ greeting: '你好', mode: 'calm' })
    await post('/api/settings/plugins.echo.greeting/reset')
    await eventually(async () => (await pluginSettings(c, id)).current?.greeting === '你好')
  })

  it('要重启的项不推，写明有几个还在用旧值；重启后用上', async () => {
    const { c, set, post, events } = await start()
    const id = await openProject(c)
    const changed = await set('plugins.echo.mode', 'loud')
    expect(changed).toMatchObject({ ok: true, setting: { value: 'loud', pendingRestarts: 1 } })
    await set('plugins.echo.greeting', '嗨')
    await eventually(async () => (await pluginSettings(c, id)).current?.greeting === '嗨')
    expect((await pluginSettings(c, id)).current).toEqual({ greeting: '嗨', mode: 'calm' })

    expect((await post<SettingRestartResponse>('/api/settings/plugins.echo.mode/restart')).body).toEqual({
      restarted: 1,
    })
    await eventually(async () => {
      try {
        return (await pluginSettings(c, id)).launched?.mode === 'loud'
      } catch {
        return false
      }
    })
    expect(await pluginSettings(c, id)).toEqual({
      launched: { greeting: '嗨', mode: 'loud' },
      current: { greeting: '嗨', mode: 'loud' },
    })
    expect(c.settings.info('plugins.echo.mode').pendingRestarts).toBe(0)
    const modeEvents = events.flatMap((event) =>
      event.type === 'settings' ? event.settings.filter((setting) => setting.key === 'plugins.echo.mode') : [],
    ) as SettingInfo[]
    expect(modeEvents.at(-1)?.pendingRestarts).toBe(0)
    expect(modeEvents.some((setting) => setting.pendingRestarts === 1)).toBe(true)
  })

  it('改回启动时的值就不用重启；没在运行时不算', async () => {
    const { c, set, post } = await start()
    const id = await openProject(c)
    await set('plugins.echo.mode', 'loud')
    expect(c.settings.info('plugins.echo.mode').pendingRestarts).toBe(1)
    await set('plugins.echo.mode', 'calm')
    expect(c.settings.info('plugins.echo.mode').pendingRestarts).toBe(0)
    await set('plugins.echo.mode', 'loud')
    await c.host.stop(id, 'echo')
    expect(c.settings.info('plugins.echo.mode').pendingRestarts).toBe(0)
    expect((await post<SettingRestartResponse>('/api/settings/plugins.echo.mode/restart')).body).toEqual({
      restarted: 0,
    })
  })

  it('不用重启的项没有重启接口', async () => {
    const { post } = await start()
    expect((await post('/api/settings/plugins.echo.greeting/restart')).status).toBe(404)
    expect((await post('/api/settings/console.newProjectsDir/restart')).status).toBe(404)
  })

  it('设置写错的插件照常启动，不传值', async () => {
    const { c } = await start([brokenPlugin()])
    const id = c.projects.add(makeVideoRepo(c.root, '001_demo')).id
    expect((await c.host.ensureStarted(id, 'broken'))?.state).toBe('running')
    expect(await pluginSettings(c, id, 'broken')).toEqual({ launched: null, current: null })
  })
})

const SETTINGS_PLUGIN = `
const http = require('node:http')
const [, port, base] = process.argv.slice(1)
const launched = JSON.parse(process.env.${PLUGIN_SETTINGS_ENV} ?? 'null')
let current = launched
let ready = false
setTimeout(() => { ready = true }, Number(process.env.READY_AFTER_MS ?? 0))
http.createServer((req, res) => {
  if (req.url === base + 'health') { res.writeHead(ready ? 200 : 503); return res.end() }
  if (req.url === base + 'settings' && req.method === 'PUT') {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      if (process.env.FAIL_SETTINGS) { res.writeHead(500); return res.end() }
      current = JSON.parse(body)
      res.writeHead(200)
      res.end('{}')
    })
    return
  }
  if (req.url === base + 'settings') { res.writeHead(200); return res.end(JSON.stringify({ launched, current })) }
  res.writeHead(404)
  res.end()
}).listen(Number(port), '127.0.0.1')
`

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'

function settingsPlugin(dir: string): LoadedPlugin {
  const manifest = PluginManifest.parse({
    id: 'tuned',
    name: '调过的',
    scope: 'project',
    command: [process.execPath, '-e', SETTINGS_PLUGIN, '{repoDir}', '{port}', '{base}'],
    health: 'health',
    settings: [{ name: 'size', label: '大小', input: { type: 'number', min: 1, max: 10 }, default: 1 }],
    settingsPath: 'settings',
  })
  return { manifest, dir, settingsProblem: null }
}

function withEnv(name: string, value: string) {
  const previous = process.env[name]
  process.env[name] = value
  cleanups.push(() => {
    if (previous === undefined) delete process.env[name]
    else process.env[name] = previous
  })
}

describe('PluginHost 交值', () => {
  it('启动中改了的，启动好后补发一次', async () => {
    withEnv('READY_AFTER_MS', '600')
    const values = { size: 2 }
    const host = new PluginHost({
      plugins: [settingsPlugin(scratch())],
      resolveRepoDir: scratch,
      healthIntervalMs: 50,
      settingValues: () => ({ ...values }),
    })
    cleanups.push(() => host.stopAll())
    const started = host.ensureStarted(PROJECT, 'tuned')
    await until(() => host.status(PROJECT, 'tuned')?.state === 'starting')
    values.size = 7
    host.applySettings('tuned')
    expect((await started)?.state).toBe('running')
    const target = host.acquire(PROJECT, 'tuned')
    const read = async () =>
      (await (await fetch(`http://127.0.0.1:${target?.port}/projects/${PROJECT}/plugins/tuned/settings`)).json()) as {
        launched: PluginSettingValues
        current: PluginSettingValues
      }
    await eventually(async () => (await read()).current.size === 7)
    expect((await read()).launched).toEqual({ size: 2 })
  })

  it('插件没收下时记进日志，插件照常运行，下次改时整份重发', async () => {
    withEnv('FAIL_SETTINGS', '1')
    const values = { size: 2 }
    const warnings: string[] = []
    const warn = console.warn
    console.warn = (message: string) => warnings.push(message)
    cleanups.push(() => {
      console.warn = warn
    })
    const host = new PluginHost({
      plugins: [settingsPlugin(scratch())],
      resolveRepoDir: scratch,
      healthIntervalMs: 50,
      settingValues: () => ({ ...values }),
    })
    cleanups.push(() => host.stopAll())
    await host.ensureStarted(PROJECT, 'tuned')
    values.size = 3
    host.applySettings('tuned')
    await until(() => warnings.length === 1)
    values.size = 4
    host.applySettings('tuned')
    await until(() => warnings.length === 2)
    expect(warnings[0]).toMatch(/^Settings didn't reach plugin tuned \(prj_\w+\): 插件返回 500$/)
    expect(host.status(PROJECT, 'tuned')?.state).toBe('running')
  })
})
