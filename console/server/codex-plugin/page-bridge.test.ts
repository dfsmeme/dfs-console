import { once } from 'node:events'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import { AssetBrief, type AssetBriefsResponse, PLUGIN_PROJECT_HEADER, PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WebSocketServer } from 'ws'
import type { PageAnswer, PageEvents, PageSource } from '../../shared/codex-panel.ts'
import { startHttpServer } from '../testing.ts'
import { hideHome, PageBridge, PageBridgeRequest } from './page-bridge.ts'
import { pageMayCall } from './page-routes.ts'
import { type PanelSource, PluginLink } from './plugin-link.ts'

const ONE = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const TOKEN = 'plugin-secret'
const PARTS = 'parts-000001'

const BRIEF = AssetBrief.parse({
  id: 'ast_01ARYZ6S41TSV4RRFFQ69G5FA1',
  name: '录屏',
  kind: 'screen',
  mimeType: 'video/mp4',
  size: 1,
  duration: 1,
  width: 1,
  height: 1,
  projectId: null,
  uploadedAt: 0,
  ext: '.mp4',
  hash: '0'.repeat(64),
  projectName: null,
  originalPlayable: true,
})

let seen: { path: string; headers: IncomingMessage['headers']; body: string }[]
let web: Awaited<ReturnType<typeof startHttpServer>>
let sockets: WebSocketServer
let bridge: PageBridge
let status: number

async function answer(request: IncomingMessage, response: ServerResponse) {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  const path = request.url ?? ''
  seen.push({ path, headers: request.headers, body: Buffer.concat(chunks).toString() })
  const send = (type: string, text: string) => {
    response.writeHead(status, { 'content-type': type, 'set-cookie': 'a=b', 'x-secret': TOKEN })
    response.end(text)
  }
  if (path.endsWith('.js')) return send('text/javascript', 'run()')
  if (path.endsWith('.css')) return send('text/css', '@font-face { src: url(./a.woff2) }\n.a { color: red }')
  if (path.endsWith('assets/briefs') && seen.at(-1)?.body.includes('ast_'))
    return send(
      'application/json',
      JSON.stringify({
        assets: { ast_a: BRIEF, ast_gone: null },
      } satisfies AssetBriefsResponse),
    )
  if (path.includes('/api/')) return send('application/json', JSON.stringify({ path: `${homedir()}/视频/a.mp4` }))
  send(
    'text/html',
    '<script type="module" src="./assets/index-a.js"></script><link rel="stylesheet" href="./assets/index-a.css">',
  )
}

const run = <T>(request: object) => bridge.handle(PageBridgeRequest.parse(request)) as Promise<T>
const call = (extra: object) =>
  run<PageAnswer>({ do: 'fetch', project: null, plugin: 'assets', method: 'GET', path: 'api/assets', ...extra })
const textOf = ({ body }: PageAnswer) => Buffer.from(body, 'base64').toString()

beforeEach(async () => {
  seen = []
  status = 200
  web = await startHttpServer((request, response) => void answer(request, response))
  sockets = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  await once(sockets, 'listening')
  const plugins = ['storyboard', 'assets', 'styles'].map((id) => ({
    manifest: { id, name: { zh: id, en: id }, scope: id === 'storyboard' ? 'project' : 'global' },
  })) as unknown as PanelSource['host']['plugins']
  bridge = new PageBridge(
    new PluginLink({
      host: {
        plugins,
        ensureStarted: async () => ({ state: 'running' }) as never,
        acquire: (_: unknown, id: string) =>
          ({
            port: id === 'styles' ? (sockets.address() as { port: number }).port : Number(new URL(web.origin).port),
            token: TOKEN,
          }) as never,
      },
      projects: () => [{ id: ONE }],
    }),
  )
})
afterEach(async () => {
  for (const client of sockets.clients) client.terminate()
  sockets.close()
  await web.close()
})

describe('插件页能调的接口', () => {
  it('只放行列出的方法和路径', () => {
    expect(pageMayCall('assets', 'GET', 'api/assets?project=a')).toBe(true)
    expect(pageMayCall('storyboard', 'POST', 'api/storyboard/ops')).toBe(true)
    expect(pageMayCall('assets', 'DELETE', 'api/assets')).toBe(false)
    expect(pageMayCall('assets', 'GET', 'api/browse')).toBe(false)
    expect(pageMayCall('assets', 'PUT', 'api/settings')).toBe(false)
    expect(pageMayCall('topics', 'POST', 'api/folders')).toBe(false)
    expect(pageMayCall('storyboard', 'POST', 'mcp')).toBe(false)
  })

  it('绕路径的写法都不放行', () => {
    for (const path of [
      '/api/assets',
      'api/styles/../settings',
      'api/styles/%2e%2e/settings',
      'api/styles/a%2fcover',
      'api/styles/a\\cover',
      'api//styles',
      'api/styles/./a',
      'api/styles#x',
      'api/styles/a/materials/../../../mcp',
    ])
      expect(pageMayCall('styles', 'GET', path), path).toBe(false)
  })
})

describe('插件页的转发', () => {
  it('没有项目也能核对素材，删掉的不算', async () => {
    const refs = ['ast_a', 'ast_gone'].map((id) => ({ kind: 'asset', id }))
    expect(await run({ do: 'refs', project: null, refs })).toEqual({
      refs: [{ kind: 'asset', id: 'ast_a', name: '录屏' }],
    })
  })

  it('交出插件自己的页面，没换版时不重发', async () => {
    const page = await run<PageSource>({ do: 'page', project: null, plugin: 'assets' })
    expect(page).toMatchObject({ script: 'run()', style: '\n.a { color: red }' })
    expect(await run({ do: 'page', project: null, plugin: 'assets', stamp: page.stamp })).toEqual({
      stamp: page.stamp,
      script: null,
      style: null,
    })
  })

  it('带内部令牌去读，令牌、Cookie 和家目录不回给页面，页面也塞不进别的头', async () => {
    const reply = await call({
      project: ONE,
      headers: { cookie: 'x=y', [PLUGIN_TOKEN_HEADER]: 'fake', [PLUGIN_PROJECT_HEADER]: 'prj_x' },
    })
    expect(seen[0]?.headers).toMatchObject({ [PLUGIN_TOKEN_HEADER]: TOKEN, [PLUGIN_PROJECT_HEADER]: ONE })
    expect(seen[0]?.headers.cookie).toBeUndefined()
    expect(reply.headers).toEqual({ 'content-type': 'application/json' })
    expect(JSON.parse(textOf(reply))).toEqual({ path: '~/视频/a.mp4' })
    expect(JSON.stringify(reply)).not.toContain(TOKEN)
  })

  it('没选项目时不带项目，跟着项目的插件必须选', async () => {
    await call({})
    expect(seen[0]?.headers[PLUGIN_PROJECT_HEADER]).toBeUndefined()
    await expect(call({ plugin: 'storyboard', path: 'api/storyboard' })).rejects.toThrow()
    await expect(call({ project: 'prj_x' })).rejects.toThrow('没有这个项目')
    expect(seen).toHaveLength(1)
  })

  it('没列出的接口不发给插件，内部登录失效不当成页面没登录', async () => {
    expect((await call({ path: 'api/browse' })).status).toBe(403)
    const body = Buffer.from('{"folder":"/etc"}').toString('base64')
    expect((await call({ plugin: 'styles', method: 'POST', path: 'api/effect-drafts', body })).status).toBe(403)
    expect(seen).toEqual([])
    status = 401
    expect((await call({})).status).toBe(502)
  })

  it('大的内容分段交来，凑齐了按顺序拼好再发，缺一段就不发', async () => {
    const piece = (index: number, text: string) =>
      run({ do: 'part', parts: PARTS, index, count: 2, body: Buffer.from(text).toString('base64') })
    const send = () => call({ method: 'POST', path: 'api/assets/briefs', parts: PARTS })
    await piece(1, 'b')
    await piece(0, 'a')
    await send()
    expect(seen[0]?.body).toBe('ab')
    await piece(0, 'a')
    await expect(send()).rejects.toThrow()
    expect(seen).toHaveLength(1)
  })

  it('插件的更新经通道送来，别的插件拿不到这条通道', async () => {
    sockets.on('connection', (socket) => setTimeout(() => socket.send('{"type":"changed"}'), 20))
    const events = (extra: object) => run<PageEvents>({ do: 'events', project: null, plugin: 'styles', ...extra })
    const { channel } = await events({})
    expect(await events({ plugin: 'assets', channel })).toEqual({ channel: null, messages: [] })
    expect(await events({ channel })).toEqual({ channel, messages: ['{"type":"changed"}'] })
    expect(await events({ channel, close: true })).toEqual({ channel: null, messages: [] })
    expect(await events({ channel })).toEqual({ channel: null, messages: [] })
  })

  it('只换整段的家目录，相近的名字不动', () => {
    expect(hideHome({ a: ['/home/u/x', '/home/user/x', '/home/u'] }, '/home/u')).toEqual({
      a: ['~/x', '/home/user/x', '~'],
    })
  })
})
