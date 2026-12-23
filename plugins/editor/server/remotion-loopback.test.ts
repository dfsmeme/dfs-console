import http from 'node:http'
import net, { type AddressInfo } from 'node:net'
import { afterAll, expect, it } from 'vitest'
import { serveOnLoopback } from './remotion-loopback.ts'

const listen = net.Server.prototype.listen
afterAll(() => Reflect.deleteProperty(http.Server.prototype, 'listen'))

async function addressOf(start: (server: http.Server, ready: () => void) => void) {
  const server = http.createServer()
  await new Promise<void>((resolve) => start(server, resolve))
  const { address } = server.address() as AddressInfo
  await new Promise((resolve) => server.close(resolve))
  return address
}

it('旧版 Remotion 要监听所有网卡的页面服务只留在本机，它查端口用的普通服务照旧', async () => {
  serveOnLoopback()
  expect(await addressOf((server, ready) => server.listen({ port: 0, host: '::' }, ready))).toBe('127.0.0.1')
  expect(await addressOf((server, ready) => server.listen({ port: 0 }, ready))).toBe('127.0.0.1')
  expect(await addressOf((server, ready) => server.listen(0, '0.0.0.0', ready))).toBe('127.0.0.1')
  expect(await addressOf((server, ready) => server.listen(0, ready))).toBe('127.0.0.1')
  expect(net.createServer().listen).toBe(listen)
})
