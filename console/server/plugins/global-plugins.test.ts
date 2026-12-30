import { request } from 'node:http'
import { join } from 'node:path'
import {
  HostProjects,
  HostStages,
  PLUGIN_CALLER_HEADER,
  PLUGIN_PROJECT_HEADER,
  TURN_ID_HEADER,
  TURN_THREAD_HEADER,
} from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { OpenProjectResponse, PluginStatus } from '../../shared/api.ts'
import { PROJECT_FILE } from '../projects.ts'
import { startTestConsole, type TestConsole } from '../test-console.ts'
import {
  addProject,
  echoGlobalPlugin,
  echoPlugin,
  makeVideoRepo,
  pairCookie,
  startHttpServer,
  until,
  writeJson,
} from '../testing.ts'
import { AGENT_MCP_PREFIX } from './agent-tools.ts'
import { HOST_TOKEN_REJECTED, OTHER_PROJECT_REJECTED } from './host-api.ts'
import { proxyHttp } from './proxy.ts'

let c: TestConsole
let cookie: string
let projectId: string

beforeEach(async () => {
  c = await startTestConsole({ plugins: [echoPlugin(), echoGlobalPlugin()] })
  cookie = await pairCookie(c)
  makeVideoRepo(c.root, '003_a')
  projectId = addProject(c, '003_a')
})

afterEach(async () => {
  await c.close()
})

function post(path: string) {
  return fetch(`${c.origin}${path}`, { method: 'POST', headers: { cookie } })
}

describe('全局插件', () => {
  it('不跟着项目启动；项目的插件列表里没有它', async () => {
    const opened = (await (await post(`/api/projects/${projectId}/open`)).json()) as OpenProjectResponse
    expect(opened.plugins.map((plugin) => plugin.pluginId)).toEqual(['echo'])
    await until(() => c.host.status(projectId, 'echo')?.state === 'running')
    expect(c.host.status(null, 'echo-global')?.state).toBe('stopped')
    expect(c.host.status(projectId, 'echo-global')).toBeUndefined()
    expect(c.host.status(null, 'echo')).toBeUndefined()
  })

  it('打开时启动，挂在 /plugins/<插件>/ 下，经工作台转发', async () => {
    const listed = (await (await fetch(`${c.origin}/api/plugins`, { headers: { cookie } })).json()) as PluginStatus[]
    expect(listed).toEqual([
      expect.objectContaining({ pluginId: 'echo-global', projectId: null, scope: 'global', state: 'stopped' }),
    ])
    const opened = (await (await post('/api/plugins/echo-global/open')).json()) as PluginStatus
    expect(opened).toMatchObject({ state: 'starting', base: '/plugins/echo-global/', viewUrl: '/plugins/echo-global/' })
    await until(() => c.host.status(null, 'echo-global')?.state === 'running')
    const page = await fetch(`${c.origin}/plugins/echo-global/?project=${projectId}`, { headers: { cookie } })
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('前缀：<code>/plugins/echo-global/</code>')
    const echoed = await fetch(`${c.origin}/plugins/echo-global/echo`, {
      headers: { cookie, [PLUGIN_PROJECT_HEADER]: 'prj_forged' },
    })
    const body = (await echoed.json()) as { headers: Record<string, string> }
    expect(body.headers[PLUGIN_PROJECT_HEADER]).toBeUndefined()
    expect(body.headers.cookie ?? '').not.toContain('dfs_session')
    expect((await post('/api/plugins/nope/open')).status).toBe(404)
  })

  it('没有会话不转发', async () => {
    await c.host.ensureStarted(null, 'echo-global')
    expect((await fetch(`${c.origin}/plugins/echo-global/health`)).status).toBe(401)
  })

  it('重启', async () => {
    await c.host.ensureStarted(null, 'echo-global')
    const before = c.host.acquire(null, 'echo-global')?.port
    await post('/api/plugins/echo-global/restart')
    await until(() => {
      const target = c.host.acquire(null, 'echo-global')
      return target && target.port !== before
    })
  })

  it('移除项目不停全局插件', async () => {
    await c.host.ensureStarted(null, 'echo-global')
    await post(`/api/projects/${projectId}/remove`)
    expect(c.host.status(null, 'echo-global')?.state).toBe('running')
  })
})

describe('插件用工作台的 /host/ 接口', () => {
  it('凭自己的插件令牌拿项目列表', async () => {
    await c.host.ensureStarted(null, 'echo-global')
    const target = c.host.acquire(null, 'echo-global')
    const res = await fetch(`http://127.0.0.1:${target?.port}/plugins/echo-global/call-host`, {
      headers: { 'x-dfs-plugin-token': target?.token ?? '' },
    })
    expect(await res.json()).toEqual({
      projects: [{ id: projectId, name: '003_a', title: null, dir: join(c.root, '003_a') }],
    })
  })

  it('各插件清单声明的环节按先后排好，只给助手的话不给插件', async () => {
    await c.host.ensureStarted(null, 'echo-global')
    const target = c.host.acquire(null, 'echo-global')
    const res = await fetch(
      `http://127.0.0.1:${target?.port}/plugins/echo-global/call-plugin?path=${encodeURIComponent('/host/stages')}`,
      { headers: { 'x-dfs-plugin-token': target?.token ?? '' } },
    )
    const raw = await res.json()
    expect(JSON.stringify(raw)).not.toContain('只给助手的话')
    const body = HostStages.parse(raw)
    expect(body.stages.map((stage) => [stage.id, stage.plugin, stage.pluginName])).toEqual([
      ['echo-early', 'echo', '回声'],
      ['echo-late', 'echo', '回声'],
    ])
  })

  it('项目带着界面上用的标题：没填或与目录名相同时是 null', async () => {
    writeJson(join(c.root, '003_a', PROJECT_FILE), { id: projectId, title: '003 a' })
    makeVideoRepo(c.root, '004_b')
    writeJson(join(c.root, '004_b', PROJECT_FILE), { id: 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV', title: '第四条 标题' })
    const titled = addProject(c, '004_b')
    await c.host.ensureStarted(null, 'echo-global')
    const target = c.host.acquire(null, 'echo-global')
    const res = await fetch(`http://127.0.0.1:${target?.port}/plugins/echo-global/call-host`, {
      headers: { 'x-dfs-plugin-token': target?.token ?? '' },
    })
    const body = HostProjects.parse(await res.json())
    expect(body.projects).toEqual(
      expect.arrayContaining([
        { id: projectId, name: '003_a', title: null, dir: join(c.root, '003_a') },
        { id: titled, name: '004_b', title: '第四条 标题', dir: join(c.root, '004_b') },
      ]),
    )
    expect(HostProjects.parse({ projects: [{ id: projectId, name: '003_a' }] }).projects[0]?.title).toBeNull()
  })

  it('没有令牌、令牌不对、插件停了以后的旧令牌都是 401', async () => {
    await c.host.ensureStarted(null, 'echo-global')
    const token = c.host.acquire(null, 'echo-global')?.token ?? ''
    expect(c.host.callerOf(token)).toEqual({ pluginId: 'echo-global', projectId: null })
    for (const headers of [{}, { 'x-dfs-plugin-token': 'nope' }, { cookie }]) {
      const res = await fetch(`${c.origin}/host/projects`, { headers })
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: HOST_TOKEN_REJECTED() })
    }
    await c.host.stop(null, 'echo-global')
    expect((await fetch(`${c.origin}/host/projects`, { headers: { 'x-dfs-plugin-token': token } })).status).toBe(401)
  })
})

describe('插件之间经工作台调用', () => {
  async function callFrom(projectOf: string | null, pluginId: string, path: string, method = 'GET') {
    await c.host.ensureStarted(projectOf, pluginId)
    const caller = c.host.acquire(projectOf, pluginId)
    const base = projectOf ? `/projects/${projectOf}/plugins/${pluginId}/` : `/plugins/${pluginId}/`
    const res = await fetch(`http://127.0.0.1:${caller?.port}${base}call-plugin?path=${encodeURIComponent(path)}`, {
      method,
      headers: { 'x-dfs-plugin-token': caller?.token ?? '' },
    })
    return { status: res.status, body: (await res.json()) as Record<string, unknown> }
  }

  it('项目插件调全局插件：按需启动，带上调用方和它的项目，令牌换成目标的', async () => {
    expect(c.host.status(null, 'echo-global')?.state).toBe('stopped')
    const { status, body } = await callFrom(projectId, 'echo', '/host/plugins/echo-global/echo?x=1', 'POST')
    expect(status).toBe(200)
    expect(c.host.status(null, 'echo-global')?.state).toBe('running')
    const headers = body.headers as Record<string, string>
    expect(body.url).toBe('/plugins/echo-global/echo?x=1')
    expect(body.method).toBe('POST')
    expect(body.body).toBe('{"from":"plugin"}')
    expect(headers[PLUGIN_CALLER_HEADER]).toBe('echo')
    expect(headers[PLUGIN_PROJECT_HEADER]).toBe(projectId)
    expect(headers['x-dfs-plugin-token']).toBe(c.host.acquire(null, 'echo-global')?.token)
  })

  it('全局插件调项目插件要写明项目，项目插件只能调自己的项目', async () => {
    makeVideoRepo(c.root, '004_b')
    const projectB = addProject(c, '004_b')
    const fromGlobal = await callFrom(null, 'echo-global', `/host/projects/${projectB}/plugins/echo/echo`)
    expect(fromGlobal.status).toBe(200)
    expect((fromGlobal.body.headers as Record<string, string>)[PLUGIN_PROJECT_HEADER]).toBe(projectB)
    expect((fromGlobal.body.headers as Record<string, string>)[PLUGIN_CALLER_HEADER]).toBe('echo-global')
    expect(c.host.status(projectB, 'echo')?.state).toBe('running')
    const other = await callFrom(projectId, 'echo', `/host/projects/${projectB}/plugins/echo/echo`)
    expect(other).toEqual({ status: 403, body: { error: OTHER_PROJECT_REJECTED() } })
    expect((await callFrom(projectId, 'echo', '/host/plugins/echo/echo')).status).toBe(404)
    expect((await callFrom(projectId, 'echo', '/host/plugins/nope/echo')).status).toBe(404)
  })

  it('浏览器经工作台转发时带的调用方、会话和轮次的请求头丢掉', async () => {
    await c.host.ensureStarted(null, 'echo-global')
    const res = await fetch(`${c.origin}/plugins/echo-global/echo`, {
      headers: { cookie, [PLUGIN_CALLER_HEADER]: 'editor', [TURN_THREAD_HEADER]: 'thr_x', [TURN_ID_HEADER]: 'turn_x' },
    })
    const body = (await res.json()) as { headers: Record<string, string> }
    expect(body.headers[PLUGIN_CALLER_HEADER]).toBeUndefined()
    expect(body.headers[TURN_THREAD_HEADER]).toBeUndefined()
    expect(body.headers[TURN_ID_HEADER]).toBeUndefined()
    expect((await fetch(`${c.origin}/host/plugins/echo-global/echo`, { headers: { cookie } })).status).toBe(401)
  })

  it('移除项目时告诉正在运行、声明了事件的插件', async () => {
    await c.host.ensureStarted(null, 'echo-global')
    await post(`/api/projects/${projectId}/remove`)
    const target = c.host.acquire(null, 'echo-global')
    const res = await fetch(`http://127.0.0.1:${target?.port}/plugins/echo-global/events`, {
      headers: { 'x-dfs-plugin-token': target?.token ?? '' },
    })
    expect(await res.json()).toEqual([{ type: 'project-removed', projectId }])
  })
})

describe('全局插件给助手的工具', () => {
  it('每个项目的会话都能用，转发时带上会话所在的项目', async () => {
    makeVideoRepo(c.root, '004_b')
    const projectB = addProject(c, '004_b')
    const servers = c.agentTools.serversFor('thr_b', projectB)
    expect(servers.map((server) => server.name)).toEqual(['echo-global'])
    const res = await fetch(servers[0]?.url ?? '', {
      method: 'POST',
      headers: { ...servers[0]?.headers, 'content-type': 'application/json', [PLUGIN_PROJECT_HEADER]: 'prj_forged' },
      body: '{}',
    })
    const body = (await res.json()) as { url: string; headers: Record<string, string> }
    expect(body.url).toBe('/plugins/echo-global/echo')
    expect(body.headers[PLUGIN_PROJECT_HEADER]).toBe(projectB)
    expect(body.headers.authorization).toBeUndefined()
    expect(c.host.status(null, 'echo-global')?.state).toBe('running')
    expect(c.host.status(projectB, 'echo')?.state).toBe('stopped')
    expect(AGENT_MCP_PREFIX).toBe('/agent/mcp/')
  })
})

describe('转发大请求体', () => {
  it('边收边转，不等整个请求体到齐', async () => {
    let firstChunkAt = 0
    let received = 0
    const upstream = await startHttpServer((req, res) => {
      req.on('data', (chunk: Buffer) => {
        if (!firstChunkAt) firstChunkAt = Date.now()
        received += chunk.length
      })
      req.on('end', () => {
        res.writeHead(200)
        res.end(String(received))
      })
    })
    const port = Number(new URL(upstream.origin).port)
    const proxy = await startHttpServer((req, res) => proxyHttp(req, res, { port, token: 't' }))
    try {
      const chunk = Buffer.alloc(1024 * 1024, 1)
      const total = 64
      let lastWriteAt = 0
      const answer = new Promise<string>((resolve, reject) => {
        const req = request(`${proxy.origin}/upload`, {
          method: 'PATCH',
          headers: { 'content-length': chunk.length * total },
        })
        req.on('response', (res) => {
          let text = ''
          res.on('data', (part: Buffer) => {
            text += part
          })
          res.on('end', () => resolve(text))
        })
        req.on('error', reject)
        let sent = 0
        const pump = () => {
          sent++
          if (sent === total) {
            lastWriteAt = Date.now()
            req.end(chunk)
            return
          }
          req.write(chunk)
          setTimeout(pump, sent === 1 ? 300 : 2)
        }
        pump()
      })
      expect(await answer).toBe(String(chunk.length * total))
      expect(firstChunkAt).toBeGreaterThan(0)
      expect(firstChunkAt).toBeLessThan(lastWriteAt - 200)
    } finally {
      await proxy.close()
      await upstream.close()
    }
  })
})
