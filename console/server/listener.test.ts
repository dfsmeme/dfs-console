import { createServer, type IncomingMessage, type Server } from 'node:http'
import { createServer as createNetServer, type Socket } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { directAccessOf } from './http-server.ts'
import { ConsoleListener, directOrigins, isHostRequest, LAN_HOST, LOCAL_HOST } from './listener.ts'

function freePort() {
  return new Promise<number>((resolvePort) => {
    const probe = createNetServer()
    probe.listen(0, LOCAL_HOST, () => {
      const address = probe.address()
      probe.close(() => resolvePort(typeof address === 'object' && address ? address.port : 0))
    })
  })
}

const interfaces = () => ({
  lo: [{ address: '127.0.0.1', family: 'IPv4' as const, internal: true, netmask: '', mac: '', cidr: null }],
  eth0: [
    { address: '192.168.1.5', family: 'IPv4' as const, internal: false, netmask: '', mac: '', cidr: null },
    { address: 'fe80::1', family: 'IPv6' as const, internal: false, netmask: '', mac: '', cidr: null, scopeid: 2 },
  ],
  docker0: [{ address: '172.17.0.1', family: 'IPv4' as const, internal: false, netmask: '', mac: '', cidr: null }],
  tailscale0: [{ address: '100.80.1.2', family: 'IPv4' as const, internal: false, netmask: '', mac: '', cidr: null }],
  wan: [{ address: '203.0.113.9', family: 'IPv4' as const, internal: false, netmask: '', mac: '', cidr: null }],
})

let server: Server | null = null

afterEach(async () => {
  const current = server
  server = null
  if (current?.listening) await new Promise((done) => current.close(done))
})

function fakeSocket(remoteAddress: string) {
  const socket = { remoteAddress, destroyed: false, destroy: () => {} } as unknown as Socket & { destroyed: boolean }
  socket.destroy = (() => {
    socket.destroyed = true
    return socket
  }) as Socket['destroy']
  return socket
}

describe('内网直连的地址', () => {
  it('分开列出内网和 tailnet 的 IPv4 地址，跳过本机、虚拟网卡和公网地址', () => {
    expect(directOrigins(9010, interfaces)).toEqual({
      lan: ['http://192.168.1.5:9010'],
      tailnet: ['http://100.80.1.2:9010'],
    })
  })
})

describe('监听', () => {
  it('关着时只监听本机，打开后换到所有网卡，关掉换回来，接着收请求', async () => {
    const port = await freePort()
    server = createServer((_req, res) => res.end('ok'))
    const listener = new ConsoleListener({ server, port, interfaces })
    await listener.start(false)
    expect(server.address()).toMatchObject({ address: LOCAL_HOST, port })
    expect(listener.state).toEqual({ kind: 'off' })

    const changes: string[] = []
    listener.onChange(() => changes.push(listener.state.kind))
    await listener.apply(true)
    expect(server.address()).toMatchObject({ address: LAN_HOST, port })
    expect(listener.directOrigins()).toEqual({
      lan: [`http://192.168.1.5:${port}`],
      tailnet: [`http://100.80.1.2:${port}`],
    })
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe('ok')

    await listener.apply(false)
    expect(server.address()).toMatchObject({ address: LOCAL_HOST, port })
    expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe('ok')
    expect(changes).toEqual(['on', 'off'])
  })

  it('启动时就开着：直接监听所有网卡', async () => {
    const port = await freePort()
    server = createServer((_req, res) => res.end('ok'))
    const listener = new ConsoleListener({ server, port, interfaces })
    await listener.start(true)
    expect(server.address()).toMatchObject({ address: LAN_HOST, port })
    expect(listener.state).toEqual({ kind: 'on' })
  })

  it('启动时其他网卡的端口被占，退回本机并写明问题，关闭后清除错误，重开能恢复', async () => {
    const port = await freePort()
    const http = createServer()
    server = http
    vi.spyOn(http, 'listen').mockImplementationOnce(() => {
      queueMicrotask(() => http.emit('error', Object.assign(new Error(), { code: 'EADDRINUSE' })))
      return http
    })
    const listener = new ConsoleListener({ server, port, interfaces })
    await listener.start(true)
    expect(http.address()).toMatchObject({ address: LOCAL_HOST, port })
    expect(listener.state).toMatchObject({ kind: 'problem', message: expect.stringContaining(String(port)) })
    const changed = vi.fn()
    listener.onChange(changed)
    await listener.apply(false)
    expect(listener.state.kind).toBe('off')
    expect(changed).toHaveBeenCalledOnce()
    await listener.apply(true)
    expect(http.address()).toMatchObject({ address: LAN_HOST, port })
    expect(listener.state.kind).toBe('on')
  })

  it('启动时本机端口也被占，仍报告启动失败', async () => {
    const port = await freePort()
    const other = createNetServer()
    await new Promise<void>((resolve) => other.listen(port, LOCAL_HOST, resolve))
    try {
      server = createServer()
      const listener = new ConsoleListener({ server, port, interfaces })
      await expect(listener.start(true)).rejects.toMatchObject({ code: 'EADDRINUSE' })
      expect(server.listening).toBe(false)
    } finally {
      await new Promise((done) => other.close(done))
    }
  })

  it('开着时只收本机、内网和 tailnet 来的连接，别的直接断开', async () => {
    const port = await freePort()
    server = createServer()
    const listener = new ConsoleListener({ server, port, interfaces })
    await listener.start(true)
    const results = ['192.168.1.9', '100.100.1.1', '127.0.0.1', '8.8.8.8', '::ffff:1.1.1.1'].map((address) => {
      const socket = fakeSocket(address)
      server?.listeners('connection')[0]?.call(server, socket)
      return socket.destroyed
    })
    expect(results).toEqual([false, false, false, true, true])
  })
})

describe('从内网直连来的请求', () => {
  const request = (remoteAddress: string, userAgent?: string) =>
    ({
      socket: { remoteAddress },
      headers: userAgent ? { 'user-agent': userAgent } : {},
    }) as unknown as IncomingMessage

  it('本机来的（含 tailscale serve 转进来的）照旧', () => {
    expect(directAccessOf(request('127.0.0.1'))).toBe('local')
    expect(directAccessOf(request('::ffff:127.0.0.1', 'Mozilla/5.0 Chrome/142'))).toBe('local')
  })

  it('别的地址来的：桌面客户端放行，浏览器给"只给桌面客户端用"', () => {
    expect(directAccessOf(request('192.168.1.9', 'Mozilla/5.0 Electron/45.4.1 DFSConsoleClient/0.1.0'))).toBe('client')
    expect(directAccessOf(request('192.168.1.9', 'Mozilla/5.0 Chrome/142'))).toBe('browser')
    expect(directAccessOf(request('100.100.1.1'))).toBe('browser')
  })
})

describe('请求是不是主机本机发的', () => {
  const req = (remoteAddress: string, headers: Record<string, string>) => ({ socket: { remoteAddress }, headers })
  it('独立回环地址只认实际监听地址，仍须本机直连', () => {
    const headers = { host: '127.2.3.4:40000' }
    const socket = { remoteAddress: '127.0.0.1', localAddress: '127.2.3.4' }
    expect(isHostRequest({ socket, headers })).toBe(true)
    expect(isHostRequest({ socket, headers: { ...headers, 'x-forwarded-for': '127.0.0.1' } })).toBe(false)
    expect(isHostRequest({ socket: { ...socket, localAddress: '127.0.0.1' }, headers })).toBe(false)
    expect(isHostRequest({ socket: { ...socket, remoteAddress: '192.168.0.4' }, headers })).toBe(false)
  })
  it('本机地址、本机的 Host、没有转发头才算；经 tailscale serve 转来的不算', () => {
    expect(isHostRequest(req('127.0.0.1', { host: '127.0.0.1:9010' }))).toBe(true)
    expect(isHostRequest(req('::1', { host: 'localhost:9010' }))).toBe(true)
    expect(isHostRequest(req('100.64.0.2', { host: '127.0.0.1:9010' }))).toBe(false)
    expect(isHostRequest(req('127.0.0.1', { host: 'desk1.example.ts.net', 'x-forwarded-for': '100.64.0.2' }))).toBe(
      false,
    )
    expect(isHostRequest(req('127.0.0.1', { host: '127.0.0.1:9010', 'x-forwarded-for': '100.64.0.2' }))).toBe(false)
    expect(isHostRequest(req('127.0.0.1', { host: 'desk1.example.ts.net' }))).toBe(false)
  })
})
