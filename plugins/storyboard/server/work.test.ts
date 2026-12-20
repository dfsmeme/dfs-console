import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { WriteGuard } from '@dfs/contracts/write-guard'
import { cleanTempDirs } from '@dfs/plugin-server/testing'
import { WorkTracker } from '@dfs/plugin-server/work'
import { getRequestListener } from '@hono/node-server'
import { afterEach, describe, expect, it } from 'vitest'
import { PLUGIN_API_VERSION } from '../shared/api.ts'
import { createApp } from './app.ts'
import { setup } from './testing.ts'

afterEach(cleanTempDirs)

async function until(check: () => boolean) {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 10))
  expect(check()).toBe(true)
}

describe('手上的活和换版守卫', () => {
  it('照 main.ts 的顺序：被拦下、重发去重的写请求不留计数，在写时算、写完就清', async () => {
    const s = setup()
    const work = new WorkTracker()
    const app = createApp({ service: s.service, library: s.library, media: s.media, work })
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    app.post('/slow-write', async (c) => {
      await gate
      return c.body(null, 204)
    })
    const writes = new WriteGuard({ name: 'storyboard', api: PLUGIN_API_VERSION })
    const handleApi = getRequestListener(app.fetch)
    const server = createServer((req, res) => writes.handle(req, res, () => handleApi(req, res)))
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/slow-write`
    try {
      const stale = await fetch(url, { method: 'POST', headers: { 'x-dfs-page-api': 'storyboard=0' } })
      expect(stale.status).toBe(409)
      expect(work.kinds()).toEqual([])

      const headers = { 'x-dfs-page-api': `storyboard=${PLUGIN_API_VERSION}`, 'x-dfs-write-id': 'w-work-0001' }
      const first = fetch(url, { method: 'POST', headers })
      await until(() => work.kinds().includes('write'))
      const again = fetch(url, { method: 'POST', headers })
      release()
      expect((await first).status).toBe(204)
      expect((await again).status).toBe(204)
      expect(work.kinds()).toEqual([])

      const replayed = await fetch(url, { method: 'POST', headers })
      expect(replayed.status).toBe(204)
      expect(work.kinds()).toEqual([])
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  })
})
