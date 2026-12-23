import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:net'
import { Duplex } from 'node:stream'
import {
  PLUGIN_CACHE_DIR_ENV,
  PLUGIN_DATA_DIR_ENV,
  PLUGIN_HOST_URL_ENV,
  PLUGIN_SETTINGS_ENV,
  PLUGIN_STORAGE_ENV,
  PLUGIN_TOKEN_ENV,
  PLUGIN_TOKEN_HEADER,
  PluginManifest,
  StoragePrefix,
  setAmbientLanguage,
} from '@dfs/contracts'
import { PLUGIN_DEV_ENV } from '@dfs/contracts/plugin-page'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PluginStatus } from '../../shared/api.ts'
import { echoGlobalPlugin, echoPlugin, startHttpServer, tempDir, until } from '../testing.ts'
import { cleanLogLine, describeExit, exitLogLine, PluginHost, type PluginHostOptions, pluginEnv } from './host.ts'
import type { LoadedPlugin } from './manifests.ts'
import { freePort, waitForHealth } from './ports.ts'

const PROJECT_A = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const PROJECT_B = 'prj_01BX5ZZKBKACTAV9WEVGEMMVRZ'

let repo: ReturnType<typeof tempDir>
let host: PluginHost | undefined

beforeEach(() => {
  repo = tempDir()
})

afterEach(async () => {
  await host?.stopAll()
  host = undefined
  setAmbientLanguage('zh')
  repo.remove()
})

function inlinePlugin(id: string, script: string): LoadedPlugin {
  const manifest = PluginManifest.parse({
    id,
    name: id,
    scope: 'project',
    command: [process.execPath, '-e', script, '{repoDir}', '{port}', '{base}'],
    health: 'health',
  })
  return { manifest, dir: repo.dir }
}

function makeHost(plugins: LoadedPlugin[], options: Partial<PluginHostOptions> = {}) {
  host = new PluginHost({
    plugins,
    resolveRepoDir: () => repo.dir,
    startTimeoutMs: 15_000,
    healthIntervalMs: 50,
    stopGraceMs: 2000,
    ...options,
  })
  return host
}

function runningWith(marker: string) {
  return execFileSync('ps', ['-eo', 'args=', '-ww'], { encoding: 'utf8' }).includes(marker)
}

describe('freePort', () => {
  it('给出一个能监听的空闲端口', async () => {
    const port = await freePort()
    const server = createServer()
    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
    server.close()
    expect(port).toBeGreaterThan(0)
  })
})

describe('waitForHealth', () => {
  it('健康检查通过前一直重试，带上请求头', async () => {
    let calls = 0
    const seen: (string | undefined)[] = []
    const server = await startHttpServer((req, res) => {
      calls++
      seen.push(req.headers[PLUGIN_TOKEN_HEADER] as string | undefined)
      res.writeHead(calls < 3 ? 503 : 200)
      res.end()
    })
    try {
      const result = await waitForHealth({
        url: `${server.origin}/health`,
        headers: { [PLUGIN_TOKEN_HEADER]: 'secret' },
        timeoutMs: 5000,
        intervalMs: 10,
        aborted: () => undefined,
      })
      expect(result).toEqual({ ok: true })
      expect(calls).toBe(3)
      expect(seen.every((value) => value === 'secret')).toBe(true)
    } finally {
      await server.close()
    }
  })

  it('超时', async () => {
    const port = await freePort()
    const result = await waitForHealth({
      url: `http://127.0.0.1:${port}/health`,
      headers: {},
      timeoutMs: 300,
      intervalMs: 20,
      aborted: () => undefined,
    })
    expect(!result.ok && result.reason()).toBe('0 秒内未通过健康检查')
  })

  it('进程退出时提前结束', async () => {
    const port = await freePort()
    const result = await waitForHealth({
      url: `http://127.0.0.1:${port}/health`,
      headers: {},
      timeoutMs: 5000,
      intervalMs: 20,
      aborted: () => () => '退出码 1',
    })
    expect(!result.ok && result.reason()).toBe('退出码 1')
  })
})

describe('pluginEnv', () => {
  const parent = {
    PATH: '/usr/bin',
    HOME: '/home/someone',
    PORT: '9010',
    DFS_CONSOLE_HOME: '/data/home',
    DFS_PLUGIN_TOKEN: 'outer',
  }

  it('缓存目录和数据目录各按插件分开，去掉 PORT、DFS_CONSOLE_* 和外层的 DFS_PLUGIN_*', () => {
    const env = pluginEnv(
      echoPlugin(),
      'inner',
      { cacheDir: '/data/home/cache', dataDir: '/data/home/data' },
      { a: 1 },
      parent,
    )
    expect(env[PLUGIN_TOKEN_ENV]).toBe('inner')
    expect(env[PLUGIN_CACHE_DIR_ENV]).toBe('/data/home/cache/echo')
    expect(env[PLUGIN_DATA_DIR_ENV]).toBe('/data/home/data/echo')
    expect(env.HOME).toBe('/home/someone')
    expect(env.PORT).toBeUndefined()
    expect(env.DFS_CONSOLE_HOME).toBeUndefined()
    expect(env.PATH?.endsWith(':/usr/bin')).toBe(true)
    expect(env[PLUGIN_SETTINGS_ENV]).toBe(JSON.stringify({ a: 1 }))
  })

  it('声明了存储的插件拿到存储配置，都拿到工作台的本机地址', () => {
    const storage = {
      config: { kind: 'local' as const, dir: '/s', prefix: StoragePrefix.parse('echo-global/') },
      moving: false,
    }
    const global = pluginEnv(echoGlobalPlugin(), 't', { hostUrl: 'http://127.0.0.1:9010' }, {}, parent, storage)
    expect(JSON.parse(global[PLUGIN_STORAGE_ENV] ?? '')).toEqual(storage)
    expect(global[PLUGIN_HOST_URL_ENV]).toBe('http://127.0.0.1:9010')
    expect(pluginEnv(echoPlugin(), 't', {}, {}, parent, storage)[PLUGIN_STORAGE_ENV]).toBeUndefined()
  })

  it('开发模式开关打开时插件也走开发模式，旧的开关名照样认', () => {
    const dev = (extra: Record<string, string>) => pluginEnv(echoPlugin(), 't', {}, {}, { ...parent, ...extra })
    expect(dev({})[PLUGIN_DEV_ENV]).toBeUndefined()
    expect(dev({ DFS_CONSOLE_DEV: '1' })[PLUGIN_DEV_ENV]).toBe('1')
    expect(dev({ DFS_CONSOLE_PLUGIN_DEV: '1' })[PLUGIN_DEV_ENV]).toBe('1')
    expect(dev({ DFS_CONSOLE_DEV: '0' })[PLUGIN_DEV_ENV]).toBeUndefined()
  })

  it('没给目录时不设', () => {
    const env = pluginEnv(echoPlugin(), 'inner', {}, {}, parent)
    expect(env[PLUGIN_CACHE_DIR_ENV]).toBeUndefined()
    expect(env[PLUGIN_DATA_DIR_ENV]).toBeUndefined()
  })
})

describe('PluginHost', () => {
  it('按需启动，令牌经 DFS_PLUGIN_TOKEN 传入，健康检查通过后算运行', async () => {
    const plugins = makeHost([echoPlugin()])
    const status = await plugins.ensureStarted(PROJECT_A, 'echo')
    expect(status).toMatchObject({
      state: 'running',
      name: '回声',
      base: `/projects/${PROJECT_A}/plugins/echo/`,
      viewUrl: `/projects/${PROJECT_A}/plugins/echo/`,
    })
    const target = plugins.acquire(PROJECT_A, 'echo')
    expect(target).toBeDefined()
    const url = `http://127.0.0.1:${target?.port}/projects/${PROJECT_A}/plugins/echo/health`
    expect((await fetch(url)).status).toBe(401)
    expect((await fetch(url, { headers: { [PLUGIN_TOKEN_HEADER]: target?.token ?? '' } })).status).toBe(200)
  })

  it('一个项目只起一个，不同项目各起一个', async () => {
    const plugins = makeHost([echoPlugin()])
    const [first, second] = await Promise.all([
      plugins.ensureStarted(PROJECT_A, 'echo'),
      plugins.ensureStarted(PROJECT_A, 'echo'),
    ])
    expect(first?.state).toBe('running')
    expect(second?.state).toBe('running')
    const portA = plugins.acquire(PROJECT_A, 'echo')?.port
    await plugins.ensureStarted(PROJECT_A, 'echo')
    expect(plugins.acquire(PROJECT_A, 'echo')?.port).toBe(portA)
    await plugins.ensureStarted(PROJECT_B, 'echo')
    expect(plugins.acquire(PROJECT_B, 'echo')?.port).not.toBe(portA)
  })

  it('状态变化发出通知', async () => {
    const plugins = makeHost([echoPlugin()])
    const states: PluginStatus['state'][] = []
    plugins.onChange((status) => states.push(status.state))
    await plugins.ensureStarted(PROJECT_A, 'echo')
    await plugins.stop(PROJECT_A, 'echo')
    expect(states).toEqual(['starting', 'running', 'stopped'])
  })

  it('不认识的插件', async () => {
    const plugins = makeHost([echoPlugin()])
    expect(await plugins.ensureStarted(PROJECT_A, 'nope')).toBeUndefined()
    expect(plugins.status(PROJECT_A, 'nope')).toBeUndefined()
  })

  it('启动命令找不到', async () => {
    const plugin = echoPlugin()
    const missing = {
      ...plugin,
      manifest: { ...plugin.manifest, command: ['dfs-no-such-command', ...plugin.manifest.command.slice(1)] },
    }
    const status = await makeHost([missing]).ensureStarted(PROJECT_A, 'echo')
    expect(status).toMatchObject({ state: 'failed', reason: '找不到启动命令：dfs-no-such-command' })
  })

  it('退出的原因写成负责人看得懂的话，退出码和信号只记进日志', () => {
    expect(describeExit(0)).toBe('意外退出，可能被其他程序关闭')
    expect(describeExit(3)).toBe('异常退出，原因见日志')
    expect(describeExit(null)).toBe('被系统结束，可能是内存不足或被其他程序关闭')
    expect(exitLogLine(0, null)).toBe('进程已退出，退出码 0')
    expect(exitLogLine(null, 'SIGKILL')).toBe('进程被信号 SIGKILL 结束')
  })

  it('日志行首 12 小时制的时间换成 24 小时制，去掉颜色控制符', () => {
    expect(cleanLogLine('9:10:25 am [vite] page reload')).toBe('09:10:25 [vite] page reload')
    expect(cleanLogLine('12:03:07 AM [vite] x')).toBe('00:03:07 [vite] x')
    expect(cleanLogLine('1:02:03 p.m. done')).toBe('13:02:03 done')
    expect(cleanLogLine('12:00:00 pm')).toBe('12:00:00')
    expect(cleanLogLine(`${String.fromCharCode(27)}[2m9:10:25 pm${String.fromCharCode(27)}[22m 好了  `)).toBe(
      '21:10:25 好了',
    )
    expect(cleanLogLine('版本 1:2:3 amd64')).toBe('版本 1:2:3 amd64')
  })

  it('启动时就退出：写明原因，日志的最后几行带上退出码', async () => {
    const plugin = inlinePlugin('crash', "console.log('准备'); console.error('缺少依赖 remotion'); process.exit(2)")
    const status = await makeHost([plugin]).ensureStarted(PROJECT_A, 'crash')
    expect(status?.state).toBe('failed')
    expect(status?.reason).toBe('crash启动时异常退出，原因见日志')
    expect(status?.logTail).toEqual(expect.arrayContaining(['准备', '缺少依赖 remotion', '进程已退出，退出码 2']))
  })

  it('健康检查一直不过：停掉进程，写明原因', async () => {
    const marker = `dfs-hang-${randomUUID()}`
    const plugin = inlinePlugin('hang', `/* ${marker} */ setInterval(() => {}, 1000)`)
    const plugins = makeHost([plugin], { startTimeoutMs: 600 })
    const status = await plugins.ensureStarted(PROJECT_A, 'hang')
    expect(status?.state).toBe('failed')
    expect(status?.reason).toBe('插件启动失败：1 秒内未通过健康检查')
    setAmbientLanguage('en')
    expect(plugins.status(PROJECT_A, 'hang')?.reason).toBe(
      "Plugin failed to start: Health check didn't pass within 1 seconds",
    )
    expect(status?.logTail.some((line) => line.startsWith('进程被信号'))).toBe(true)
    await until(() => !runningWith(marker))
  })

  it('启动中途停掉：马上结束，不再起进程', async () => {
    const plugin = inlinePlugin('slow', "console.log('pid=' + process.pid); setInterval(() => {}, 1000)")
    const plugins = makeHost([plugin], { startTimeoutMs: 30_000 })
    const starting = plugins.ensureStarted(PROJECT_A, 'slow')
    await until(() => plugins.status(PROJECT_A, 'slow')?.state === 'starting')
    await new Promise((resolve) => setTimeout(resolve, 300))
    const startedAt = Date.now()
    await plugins.stop(PROJECT_A, 'slow')
    expect(Date.now() - startedAt).toBeLessThan(5000)
    expect((await starting)?.state).toBe('stopped')
    expect(plugins.acquire(PROJECT_A, 'slow')).toBeUndefined()
  })

  it('每次启动换一个令牌', async () => {
    const plugins = makeHost([echoPlugin()])
    await plugins.ensureStarted(PROJECT_A, 'echo')
    const before = plugins.acquire(PROJECT_A, 'echo')?.token
    await plugins.restart(PROJECT_A, 'echo')
    expect(plugins.acquire(PROJECT_A, 'echo')?.token).not.toBe(before)
  })

  it('中途退出：变成失败，原因以界面语言的插件名开头，能重启', async () => {
    const plugin = echoPlugin()
    const manifest = { ...plugin.manifest, name: { zh: '回声', en: 'Echo' } }
    const plugins = makeHost([{ ...plugin, manifest }])
    await plugins.ensureStarted(PROJECT_A, 'echo')
    const target = plugins.acquire(PROJECT_A, 'echo')
    await fetch(`http://127.0.0.1:${target?.port}/projects/${PROJECT_A}/plugins/echo/exit`, {
      method: 'POST',
      headers: { [PLUGIN_TOKEN_HEADER]: target?.token ?? '' },
    })
    const failed = await until(() => {
      const status = plugins.status(PROJECT_A, 'echo')
      return status?.state === 'failed' && status
    })
    expect(failed.reason).toBe('回声异常退出，原因见日志')
    setAmbientLanguage('en')
    expect(plugins.status(PROJECT_A, 'echo')?.reason).toBe('Echo exited with an error. See the log for the reason')
    expect(failed.logTail.some((line) => line.includes('回声插件'))).toBe(true)
    expect(plugins.acquire(PROJECT_A, 'echo')).toBeUndefined()
    const restarted = await plugins.restart(PROJECT_A, 'echo')
    expect(restarted?.state).toBe('running')
  })

  it('换界面语言后，失败的原因跟着换并重新发出，运行中的不发', async () => {
    const crash = inlinePlugin('crash', 'process.exit(2)')
    crash.manifest.name = { zh: '回声', en: 'Echo' }
    const missing = inlinePlugin('missing', '0')
    missing.manifest.command = ['dfs-no-such-command']
    const plugins = makeHost([crash, missing, echoPlugin()])
    await Promise.all(['crash', 'missing', 'echo'].map((id) => plugins.ensureStarted(PROJECT_A, id)))
    const sent: Record<string, string | null> = {}
    plugins.onChange((status) => {
      sent[status.pluginId] = status.reason
    })
    setAmbientLanguage('en')
    plugins.relabel()
    const reasons = {
      crash: 'While starting, Echo exited with an error. See the log for the reason',
      missing: 'Command not found: dfs-no-such-command',
    }
    expect(sent).toEqual(reasons)
    expect(plugins.status(PROJECT_A, 'crash')?.reason).toBe(reasons.crash)
    setAmbientLanguage('zh')
    expect(plugins.status(PROJECT_A, 'crash')?.reason).toBe('回声启动时异常退出，原因见日志')
  })

  it('重启运行中的插件', async () => {
    const plugins = makeHost([echoPlugin()])
    await plugins.ensureStarted(PROJECT_A, 'echo')
    const states: PluginStatus['state'][] = []
    plugins.onChange((status) => states.push(status.state))
    expect((await plugins.restart(PROJECT_A, 'echo'))?.state).toBe('running')
    expect(states).toEqual(['stopped', 'starting', 'running'])
    const target = plugins.acquire(PROJECT_A, 'echo')
    const res = await fetch(`http://127.0.0.1:${target?.port}/projects/${PROJECT_A}/plugins/echo/health`, {
      headers: { [PLUGIN_TOKEN_HEADER]: target?.token ?? '' },
    })
    expect(res.status).toBe(200)
  })

  it('找不到项目目录时写明原因', async () => {
    const plugins = makeHost([echoPlugin()], {
      resolveRepoDir: () => {
        throw new Error('根目录里没有这个项目')
      },
    })
    expect(await plugins.ensureStarted(PROJECT_A, 'echo')).toMatchObject({
      state: 'failed',
      reason: '根目录里没有这个项目',
    })
  })

  it('闲置 30 分钟停掉；有连接时不停', async () => {
    let now = 1_000_000
    const plugins = makeHost([echoPlugin()], { now: () => now })
    await plugins.ensureStarted(PROJECT_A, 'echo')
    const socket = new Duplex({ read() {}, write: (_chunk, _encoding, done) => done() })
    plugins.trackSocket(PROJECT_A, 'echo', socket)
    now += 30 * 60 * 1000
    expect(await plugins.sweepIdle()).toBe(0)
    const closed = new Promise((resolve) => socket.once('close', resolve))
    socket.destroy()
    await closed
    now += 29 * 60 * 1000
    expect(await plugins.sweepIdle()).toBe(0)
    now += 60 * 1000
    expect(await plugins.sweepIdle()).toBe(1)
    expect(plugins.status(PROJECT_A, 'echo')?.state).toBe('stopped')
  })

  it('转发请求算作使用', async () => {
    let now = 1_000_000
    const plugins = makeHost([echoPlugin()], { now: () => now })
    await plugins.ensureStarted(PROJECT_A, 'echo')
    now += 20 * 60 * 1000
    plugins.acquire(PROJECT_A, 'echo')
    now += 20 * 60 * 1000
    expect(await plugins.sweepIdle()).toBe(0)
  })
})

describe('远程项目的出片入口（0208）', () => {
  const REMOTE = 'remote~peer_1~prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
  const script =
    "require('node:http').createServer((q, s) => s.end(process.env.DFS_PLUGIN_REMOTE_RENDERS + '|' + process.argv[1])).listen(Number(process.argv[2]), '127.0.0.1')"

  function renderPlugin(id: string, remoteRenders: boolean): LoadedPlugin {
    const manifest = PluginManifest.parse({
      id,
      name: id,
      scope: 'project',
      command: [process.execPath, '-e', script, '{repoDir}', '{port}', '{base}'],
      health: 'health',
      ...(remoteRenders ? { remoteRenders: 'renders' } : {}),
    })
    return { manifest, dir: repo.dir }
  }

  it('只给声明了出片入口的插件、而且授权里有出片时起，带机器名，不碰本机项目目录；授权没了就停', async () => {
    let machine: string | null = '剪辑电脑'
    const cache = tempDir()
    try {
      const plugins = makeHost([renderPlugin('editor', true), renderPlugin('shotlist', false)], {
        cacheDir: cache.dir,
        resolveRepoDir: () => {
          throw new Error('不该读本机项目')
        },
        remoteRenders: () => machine,
      })
      expect(plugins.routable(REMOTE, 'shotlist')).toBe(false)
      expect(await plugins.ensureStarted(REMOTE, 'shotlist')).toBeUndefined()
      expect(plugins.routable(REMOTE, 'editor')).toBe(true)
      expect(await plugins.ensureStarted(REMOTE, 'editor')).toMatchObject({ state: 'running' })
      const target = plugins.acquire(REMOTE, 'editor')
      const text = await (await fetch(`http://127.0.0.1:${target?.port}/x`)).text()
      const [flag, dir] = text.split('|')
      expect(flag).toBe('剪辑电脑')
      expect(dir?.startsWith(cache.dir)).toBe(true)
      expect(plugins.callerOf(target?.token)).toEqual({ pluginId: 'editor', projectId: REMOTE })
      machine = null
      expect(plugins.routable(REMOTE, 'editor')).toBe(false)
      await plugins.stopRemoteRenders()
      expect(plugins.acquire(REMOTE, 'editor')).toBeUndefined()
      expect(await plugins.ensureStarted(REMOTE, 'editor')).toBeUndefined()
    } finally {
      await host?.stopAll()
      cache.remove()
    }
  })
})

describe('问在跑的插件手上有没有活', () => {
  const script = (answer: string) =>
    `const port = process.argv[2]; require('node:http').createServer((req, res) => {
      if (req.url.endsWith('/work')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(${JSON.stringify(answer)}); return }
      res.end('ok')
    }).listen(Number(port), '127.0.0.1')`
  const withWork = (id: string, answer: string, work: string | undefined = 'work'): LoadedPlugin => {
    const manifest = PluginManifest.parse({
      id,
      name: id,
      scope: 'project',
      command: [process.execPath, '-e', script(answer), '{repoDir}', '{port}', '{base}'],
      health: 'health',
      ...(work ? { work } : {}),
    })
    return { manifest, dir: repo.dir }
  }

  it('合起各插件报的活；回答不对的算没回话；没声明的和没在跑的不问', async () => {
    const pluginHost = makeHost([
      withWork('render-plugin', JSON.stringify({ kinds: ['render', 'write'] })),
      withWork('upload-plugin', JSON.stringify({ kinds: ['upload'] })),
      withWork('broken-plugin', '{"kinds":["sleeping"]}'),
      withWork('quiet-plugin', JSON.stringify({ kinds: ['render'] }), undefined),
      withWork('stopped-plugin', JSON.stringify({ kinds: ['model'] })),
    ])
    for (const id of ['render-plugin', 'upload-plugin', 'broken-plugin', 'quiet-plugin']) {
      await pluginHost.ensureStarted(PROJECT_A, id)
    }
    expect(await pluginHost.work()).toEqual({ kinds: ['upload', 'render', 'write'], unanswered: 1 })
  })
})
