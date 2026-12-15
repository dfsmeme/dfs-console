import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import { Hono } from 'hono'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppEnv } from '../app.ts'
import { type FileActionsHost, mountFileActionsRoutes } from './file-actions.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'

let server: Server
let calls: { url: string | undefined; token: unknown; body: unknown }[]
let started: (string | null)[]
let reply: unknown
let app: Hono<AppEnv>

beforeEach(async () => {
  calls = []
  started = []
  reply = { state: { enabled: true } }
  server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    calls.push({ url: req.url, token: req.headers[PLUGIN_TOKEN_HEADER], body: JSON.parse(text) })
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(reply))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  const plugin = (id: string, scope: string, path?: string) => ({
    manifest: { id, name: id, scope, ...(path ? { fileActions: { path, actions: [{ id: 'save' }] } } : {}) },
  })
  const host = {
    plugins: [plugin('shelf', 'global', 'api/acts'), plugin('cut', 'project', 'acts'), plugin('plain', 'global')],
    ensureStarted: async (projectId: string | null, id: string) => {
      started.push(projectId)
      return { state: id === 'cut' ? 'failed' : 'running' }
    },
    acquire: () => ({ port, token: 'secret' }),
  } as unknown as FileActionsHost
  app = new Hono<AppEnv>()
  mountFileActionsRoutes(app, { host, projects: { resolve: (id: string) => ({ id }) as never } })
})

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve))
})

async function post(plugin: string, body: unknown) {
  const res = await app.request(`/projects/${PROJECT}/file-actions/${plugin}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

describe('转发文件菜单项', () => {
  it('启动插件、带令牌转给清单写的接口，项目由工作台给', async () => {
    const call = { action: 'state', id: 'save', paths: ['a.png'] }
    const answer = await post('shelf', { ...call, projectId: 'prj_other' })
    expect(answer.body).toEqual({
      state: { enabled: true, label: null, reason: null, job: null },
      job: null,
      error: null,
    })
    expect(started).toEqual([null])
    expect(calls).toEqual([{ url: '/plugins/shelf/api/acts', token: 'secret', body: { projectId: PROJECT, call } }])
  })

  it('没声明的、格式不对的不转；插件没起来、答得不对时写原因', async () => {
    const call = { action: 'run', id: 'save', paths: ['a.png'] }
    expect((await post('plain', call)).status).toBe(404)
    expect((await post('gone', call)).status).toBe(404)
    expect((await post('shelf', { ...call, id: 'other' })).status).toBe(404)
    expect((await post('shelf', { ...call, paths: [] })).status).toBe(400)
    expect(calls).toEqual([])
    expect((await post('cut', call)).body.error).toContain('cut')
    expect(started).toEqual([PROJECT])
    reply = { job: { id: 1 } }
    expect((await post('shelf', call)).body).toMatchObject({ job: null, error: '“shelf”没有回应，稍后再试' })
  })
})
