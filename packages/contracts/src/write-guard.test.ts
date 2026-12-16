import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import {
  formatPageApi,
  PAGE_API_HEADER,
  pageApiOf,
  STALE_PAGE_CODE,
  WRITE_DONE_CODE,
  WRITE_ID_HEADER,
} from './page-version.ts'
import { WriteGuard } from './write-guard.ts'

const servers: Server[] = []

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})

async function serve(guard: WriteGuard, handle: (count: number) => Promise<{ status: number; body: string }>) {
  let count = 0
  const server = createServer((req, res) =>
    guard.handle(req, res, () => {
      count += 1
      void (async () => {
        for await (const _ of req) {
        }
        const reply = await handle(count)
        res.writeHead(reply.status, { 'content-type': 'application/json' })
        res.write(reply.body.slice(0, 3))
        res.end(reply.body.slice(3))
      })()
    }),
  )
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  const call = (headers: Record<string, string>, method = 'POST') =>
    fetch(`http://127.0.0.1:${port}/api/x`, { method, headers, body: method === 'GET' ? undefined : '{}' }).then(
      async (res) => ({ status: res.status, body: await res.text(), type: res.headers.get('content-type') }),
    )
  return { call, count: () => count }
}

describe('写请求的版本和去重', () => {
  it('版本头按名字记各家的接口版本', () => {
    expect(formatPageApi({ console: 2, assets: 1 })).toBe('console=2;assets=1')
    expect([...pageApiOf('console=2; assets=1;bad').entries()]).toEqual([
      ['console', '2'],
      ['assets', '1'],
    ])
  })

  it('页面的接口版本对不上就回 409 stale-page，不执行', async () => {
    const h = await serve(new WriteGuard({ name: 'console', api: 2 }), async () => ({
      status: 200,
      body: '{"ok":true}',
    }))
    const reply = await h.call({ [PAGE_API_HEADER]: 'console=1;assets=4' })
    expect(reply.status).toBe(409)
    expect(JSON.parse(reply.body)).toMatchObject({ code: STALE_PAGE_CODE })
    expect(h.count()).toBe(0)
    expect((await h.call({ [PAGE_API_HEADER]: 'console=2;assets=4' })).status).toBe(200)
    expect((await h.call({ [PAGE_API_HEADER]: 'assets=1' })).status).toBe(200)
    expect((await h.call({})).status).toBe(200)
    expect((await h.call({ [PAGE_API_HEADER]: 'console=1' }, 'GET')).status).toBe(200)
    expect(h.count()).toBe(4)
  })

  it('同一个请求 ID 只执行一次，重发的照原样回第一次的结果', async () => {
    const h = await serve(new WriteGuard({ name: 'console', api: 1 }), async (n) => ({
      status: 201,
      body: `{"run":${n}}`,
    }))
    const first = await h.call({ [WRITE_ID_HEADER]: 'write-0001' })
    const again = await h.call({ [WRITE_ID_HEADER]: 'write-0001' })
    expect(first).toEqual({ status: 201, body: '{"run":1}', type: 'application/json' })
    expect(again).toEqual(first)
    expect((await h.call({ [WRITE_ID_HEADER]: 'write-0002' })).body).toBe('{"run":2}')
    expect(h.count()).toBe(2)
  })

  it('第一次还没回时又来同一个：等第一次做完回同样的结果', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const h = await serve(new WriteGuard({ name: 'console', api: 1 }), async (n) => {
      await gate
      return { status: 200, body: `{"run":${n}}` }
    })
    const both = Promise.all([h.call({ [WRITE_ID_HEADER]: 'write-0003' }), h.call({ [WRITE_ID_HEADER]: 'write-0003' })])
    await new Promise((resolve) => setTimeout(resolve, 50))
    release()
    const [a, b] = await both
    expect(a.body).toBe('{"run":1}')
    expect(b.body).toBe('{"run":1}')
    expect(h.count()).toBe(1)
  })

  it('过了保留时间的 ID 忘掉；回得太大的不存正文，重发回 write-done', async () => {
    let now = 0
    const big = `"${'x'.repeat(1024 * 1024 + 10)}"`
    const h = await serve(new WriteGuard({ name: 'console', api: 1, keepMs: 1000, now: () => now }), async (n) => ({
      status: 200,
      body: n === 1 ? big : `{"run":${n}}`,
    }))
    await h.call({ [WRITE_ID_HEADER]: 'write-big-1' })
    const again = await h.call({ [WRITE_ID_HEADER]: 'write-big-1' })
    expect(JSON.parse(again.body)).toMatchObject({ code: WRITE_DONE_CODE })
    now = 5000
    expect((await h.call({ [WRITE_ID_HEADER]: 'write-big-1' })).body).toBe('{"run":2}')
  })
})
