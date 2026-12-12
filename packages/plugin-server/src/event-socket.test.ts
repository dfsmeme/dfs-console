import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { type AuthConfig, cookieName, type PluginIdentity } from './auth.ts'
import { EventSockets, routeUpgrade } from './event-socket.ts'
import { EventHub } from './events.ts'

type ServerEvent = { type: string } & Record<string, unknown>

const PLUGIN: PluginIdentity = { id: 'editor', name: { zh: '剪辑', en: 'Editor' } }
const BASE = '/projects/prj_1/plugins/editor/'
const SNAPSHOT: ServerEvent[] = [
  { type: 'public', files: {} },
  { type: 'package', hash: 'abc' },
]

interface Harness {
  url: (path: string) => string
  port: number
  hub: EventHub<ServerEvent>
  sockets: EventSockets<ServerEvent>
  hmr: IncomingMessage[]
}

const cleanups: (() => Promise<void> | void)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function start(auth: (port: number) => AuthConfig, options: { base?: string; heartbeatMs?: number } = {}) {
  const hub = new EventHub<ServerEvent>()
  const sockets = new EventSockets({ events: hub, snapshot: () => SNAPSHOT, heartbeatMs: options.heartbeatMs })
  const hmr: IncomingMessage[] = []
  const server: Server = createServer()
  let config: AuthConfig | null = null
  server.on('upgrade', (req, socket, head) =>
    routeUpgrade(req, socket, head, {
      auth: config as AuthConfig,
      base: options.base ?? BASE,
      events: sockets,
      hmr: (hmrReq, hmrSocket) => {
        hmr.push(hmrReq)
        hmrSocket.end('HTTP/1.1 418 Teapot\r\nContent-Length: 0\r\n\r\n')
      },
    }),
  )
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  config = auth(port)
  cleanups.push(
    () => sockets.close(),
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  )
  return { url: (path: string) => `ws://127.0.0.1:${port}${path}`, port, hub, sockets, hmr } satisfies Harness
}

interface Client {
  status: number
  messages: ServerEvent[]
  closed: Promise<number>
  close: () => void
}

function connect(url: string, headers: Record<string, string> = {}, autoPong = true) {
  const socket = new WebSocket(url, { headers, autoPong })
  const messages: ServerEvent[] = []
  socket.on('message', (data) => messages.push(JSON.parse(String(data)) as ServerEvent))
  const closed = new Promise<number>((resolve) => socket.once('close', (code) => resolve(code)))
  const client = (status: number): Client => ({ status, messages, closed, close: () => socket.terminate() })
  cleanups.push(() => socket.terminate())
  return new Promise<Client>((resolve, reject) => {
    socket.once('open', () => resolve(client(101)))
    socket.once('unexpected-response', (req, res) => {
      res.resume()
      req.destroy()
      resolve(client(res.statusCode ?? 0))
    })
    socket.on('error', reject)
  })
}

async function until(check: () => boolean, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (!check()) {
    if (Date.now() > deadline) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

const hosted = (): AuthConfig => ({ plugin: PLUGIN, mode: 'hosted', token: 'plugin-token' })
const standalone = (port: number): AuthConfig => ({ plugin: PLUGIN, mode: 'standalone', token: 'secret-token', port })

describe('事件流的 WebSocket', () => {
  it('连上先发当前状态，再推新的变化', async () => {
    const h = await start(hosted)
    const client = await connect(h.url(`${BASE}api/events`), { [PLUGIN_TOKEN_HEADER]: 'plugin-token' })
    expect(client.status).toBe(101)
    await until(() => client.messages.length === 2)
    h.hub.publish({ type: 'source', files: ['src/Root.tsx'] })
    await until(() => client.messages.length === 3)
    expect(client.messages).toEqual([...SNAPSHOT, { type: 'source', files: ['src/Root.tsx'] }])
  })

  it('由工作台启动时只认插件令牌：没有、不对、只带 Cookie 都 401', async () => {
    const h = await start(hosted)
    const url = h.url(`${BASE}api/events`)
    expect((await connect(url)).status).toBe(401)
    expect((await connect(url, { [PLUGIN_TOKEN_HEADER]: 'nope' })).status).toBe(401)
    expect((await connect(url, { cookie: `${cookieName(PLUGIN, h.port)}=plugin-token` })).status).toBe(401)
    expect(h.sockets.size).toBe(0)
  })

  it('单独运行时认 Cookie 和 Origin', async () => {
    const h = await start(standalone, { base: '/' })
    const url = h.url('/api/events')
    const cookie = `${cookieName(PLUGIN, h.port)}=secret-token`
    expect((await connect(url)).status).toBe(401)
    expect((await connect(`${url}?token=secret-token`)).status).toBe(401)
    expect((await connect(url, { cookie, origin: 'http://evil.example' })).status).toBe(401)
    const ok = await connect(url, { cookie, origin: `http://127.0.0.1:${h.port}` })
    expect(ok.status).toBe(101)
    await until(() => ok.messages.length === 2)
  })

  it('别的升级交给 Vite 的热更新，前缀外的也是', async () => {
    const h = await start(hosted)
    const headers = { [PLUGIN_TOKEN_HEADER]: 'plugin-token' }
    expect((await connect(h.url(BASE), headers)).status).toBe(418)
    expect((await connect(h.url(`${BASE}api/events/x`), headers)).status).toBe(418)
    expect((await connect(h.url('/api/events'), headers)).status).toBe(418)
    expect(h.hmr.map((req) => req.url)).toEqual([BASE, `${BASE}api/events/x`, '/api/events'])
    expect(h.sockets.size).toBe(0)
  })

  it('心跳：回 pong 的连接留着，不回的断开', async () => {
    const h = await start(hosted, { heartbeatMs: 40 })
    const headers = { [PLUGIN_TOKEN_HEADER]: 'plugin-token' }
    const url = h.url(`${BASE}api/events`)
    const alive = await connect(url, headers)
    const silent = await connect(url, headers, false)
    expect(await silent.closed).toBe(1006)
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(h.sockets.size).toBe(1)
    h.hub.publish({ type: 'source', files: [] })
    await until(() => alive.messages.length === 3)
  })

  it('服务停下时关掉所有连接', async () => {
    const h = await start(hosted)
    const client = await connect(h.url(`${BASE}api/events`), { [PLUGIN_TOKEN_HEADER]: 'plugin-token' })
    h.sockets.close()
    expect(await client.closed).toBe(1001)
  })
})
