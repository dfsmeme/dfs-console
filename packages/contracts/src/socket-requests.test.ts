import { createServer, type IncomingMessage, request, type Server } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import {
  pathAllowed,
  requestPrefixOf,
  SOCKET_REQUEST_MAX_PENDING,
  type SocketReply,
  SocketRequests,
  socketRequestOf,
} from './socket-requests.ts'

const servers: Server[] = []

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})

async function harness(handler: (req: IncomingMessage) => { status?: number; body: unknown; wait?: Promise<void> }) {
  const seen: IncomingMessage[] = []
  const bodies: string[] = []
  const server = createServer(async (req, res) => {
    seen.push(req)
    let text = ''
    for await (const chunk of req) text += chunk
    bodies.push(text)
    const { status = 200, body, wait } = handler(req)
    await wait
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  })
  const upgrades: IncomingMessage[] = []
  server.on('upgrade', (req: IncomingMessage, socket: Socket) => {
    upgrades.push(req)
    socket.end('HTTP/1.1 418 Teapot\r\nContent-Length: 0\r\n\r\n')
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  const upgrade = async (path: string, headers: Record<string, string> = {}) => {
    await new Promise<void>((resolve) => {
      const req = request({ port, path, headers: { connection: 'upgrade', upgrade: 'websocket', ...headers } })
      req.on('upgrade', () => resolve())
      req.on('response', (res) => {
        res.resume()
        resolve()
      })
      req.on('error', () => resolve())
      req.end()
    })
    return upgrades[upgrades.length - 1] as IncomingMessage
  }
  return { seen, bodies, upgrade }
}

function collect(upgrade: IncomingMessage) {
  const replies: SocketReply[] = []
  const requests = new SocketRequests(upgrade, (reply) => replies.push(reply))
  return { replies, requests }
}

async function until(check: () => boolean) {
  const deadline = Date.now() + 5000
  while (!check()) {
    if (Date.now() > deadline) throw new Error('等待超时')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

describe('经事件连接读数', () => {
  it('路径先规范化再看前缀：前缀外、..、编码过的 ..、//、反斜杠、带 host 的一律拒绝', () => {
    const prefix = '/projects/p/plugins/storyboard/api/'
    expect(pathAllowed(`${prefix}storyboard?owner=thr_1`, prefix)).toBe(true)
    for (const path of [
      '/api/projects',
      '/projects/p/plugins/assets/api/assets',
      `${prefix}../../assets/api/assets`,
      `${prefix}%2e%2e/x`,
      `${prefix}%2E%2E/x`,
      `${prefix}a%2fb`,
      `${prefix}a%5cb`,
      `${prefix}a\\b`,
      `${prefix}./x`,
      `/${prefix}x`,
      `${prefix}a//b`,
      `https://evil.example${prefix}x`,
      `//evil.example${prefix}x`,
    ])
      expect(pathAllowed(path, prefix)).toBe(false)
    expect(requestPrefixOf('/projects/p/plugins/editor/h/api/events')).toBe('/projects/p/plugins/editor/h/api/')
    expect(requestPrefixOf('/api/events')).toBe('/api/')
  })

  it('只认 GET 和带字符串正文的 POST，别的方法回 405；认不出的消息不理', () => {
    expect(socketRequestOf('{"$request":1,"path":"/api/x"}')).toEqual({
      id: 1,
      method: 'GET',
      path: '/api/x',
      body: null,
      headers: {},
    })
    expect(socketRequestOf('{"$request":2,"method":"POST","path":"/api/x","body":"{}"}')).toEqual({
      id: 2,
      method: 'POST',
      path: '/api/x',
      body: '{}',
      headers: {},
    })
    expect(socketRequestOf('{"$request":4,"method":"POST","path":"/api/x"}')).toEqual({ id: 4, status: 400 })
    expect(socketRequestOf('{"$request":5,"path":"/api/x","body":"{}"}')).toEqual({ id: 5, status: 400 })
    expect(socketRequestOf('{"$request":3,"method":"DELETE","path":"/api/x"}')).toEqual({ id: 3, status: 405 })
    expect(socketRequestOf('{"type":"x"}')).toBeNull()
    expect(socketRequestOf('nope')).toBeNull()
  })

  it('在进程里交给同一个服务处理：带着升级时的请求头和对方地址，页面带不进别的头', async () => {
    const h = await harness((req) => ({ body: { url: req.url, address: req.socket.remoteAddress } }))
    const upgrade = await h.upgrade('/base/api/events', {
      cookie: 'a=1',
      'x-forwarded-for': '100.64.0.9',
      'x-dfs-device-id': 'dev_1',
    })
    const { replies, requests } = collect(upgrade)
    requests.handle(
      JSON.stringify({ $request: 7, path: '/base/api/state?x=1', headers: { 'x-dfs-device-id': 'evil' } }),
    )
    await until(() => replies.length === 1)
    expect(replies[0]).toMatchObject({ $reply: 7, status: 200, type: 'application/json' })
    expect(JSON.parse(replies[0]?.body ?? '')).toEqual({ url: '/base/api/state?x=1', address: '127.0.0.1' })
    const served = h.seen[0] as IncomingMessage
    expect(served.method).toBe('GET')
    expect(served.headers).toMatchObject({ cookie: 'a=1', 'x-forwarded-for': '100.64.0.9', 'x-dfs-device-id': 'dev_1' })
    expect(served.headers.upgrade).toBeUndefined()
    expect(served.headers['sec-websocket-key']).toBeUndefined()
  })

  it('前缀外和别的方法不交给服务，直接回 400、405', async () => {
    const h = await harness(() => ({ body: {} }))
    const { replies, requests } = collect(await h.upgrade('/base/api/events'))
    requests.handle(JSON.stringify({ $request: 1, path: '/other/api/x' }))
    requests.handle(JSON.stringify({ $request: 2, path: '/base/api/%2e%2e/x' }))
    requests.handle(JSON.stringify({ $request: 3, method: 'PUT', path: '/base/api/x', body: '{}' }))
    expect(replies.map((reply) => [reply.$reply, reply.status])).toEqual([
      [1, 400],
      [2, 400],
      [3, 405],
    ])
    expect(h.seen).toHaveLength(0)
  })

  it('页面版本和写请求 ID 两个头跟着消息带进去，盖过升级时的同名头', async () => {
    const h = await harness(() => ({ body: { ok: true } }))
    const upgrade = await h.upgrade('/api/events', { 'x-dfs-page-api': 'console=9', 'x-dfs-write-id': 'old-one-123' })
    const { replies, requests } = collect(upgrade)
    requests.handle(
      JSON.stringify({
        $request: 1,
        method: 'POST',
        path: '/api/send',
        body: '{}',
        headers: { 'x-dfs-page-api': 'console=2', 'x-dfs-write-id': 'w-12345678', cookie: 'b=2' },
      }),
    )
    await until(() => replies.length === 1)
    const served = h.seen[0] as IncomingMessage
    expect(served.headers['x-dfs-page-api']).toBe('console=2')
    expect(served.headers['x-dfs-write-id']).toBe('w-12345678')
    expect(served.headers.cookie).toBeUndefined()
  })

  it('POST 带着正文交给服务，正文是 JSON', async () => {
    const h = await harness(() => ({ body: { ok: true } }))
    const { replies, requests } = collect(await h.upgrade('/api/events'))
    requests.handle(JSON.stringify({ $request: 1, method: 'POST', path: '/api/send', body: '{"text":"你好"}' }))
    await until(() => replies.length === 1)
    expect(replies[0]).toMatchObject({ $reply: 1, status: 200 })
    const served = h.seen[0] as IncomingMessage
    expect(served.method).toBe('POST')
    expect(served.headers['content-type']).toBe('application/json')
    expect(h.bodies[0]).toBe('{"text":"你好"}')
  })

  it('服务回什么就转什么：401 照样回 401', async () => {
    const h = await harness(() => ({ status: 401, body: { error: '需要配对' } }))
    const { replies, requests } = collect(await h.upgrade('/api/events'))
    requests.handle(JSON.stringify({ $request: 1, path: '/api/projects' }))
    await until(() => replies.length === 1)
    expect(replies[0]).toMatchObject({ $reply: 1, status: 401 })
  })

  it('每条连接同时最多 8 条在途，多的排队', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const h = await harness(() => ({ body: {}, wait: gate }))
    const { replies, requests } = collect(await h.upgrade('/api/events'))
    for (let i = 1; i <= 12; i++) requests.handle(JSON.stringify({ $request: i, path: `/api/x?i=${i}` }))
    await until(() => h.seen.length === SOCKET_REQUEST_MAX_PENDING)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(h.seen).toHaveLength(SOCKET_REQUEST_MAX_PENDING)
    release()
    await until(() => replies.length === 12)
    expect(new Set(replies.map((reply) => reply.$reply)).size).toBe(12)
  })

  it('连接关了以后不再回', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const h = await harness(() => ({ body: {}, wait: gate }))
    const { replies, requests } = collect(await h.upgrade('/api/events'))
    requests.handle(JSON.stringify({ $request: 1, path: '/api/x' }))
    await until(() => h.seen.length === 1)
    requests.close()
    release()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(replies).toEqual([])
  })
})
