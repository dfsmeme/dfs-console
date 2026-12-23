import { Readable } from 'node:stream'
import { copyOf } from '@dfs/contracts'
import { Hono } from 'hono'
import { z } from 'zod'
import type { JianyingReply } from '../../shared/jianying.ts'
import { jianyingCopy } from '../copy/jianying.ts'
import type { JianyingExports } from './manager.ts'

const NO_STORE = { 'Cache-Control': 'no-store' }
const Start = z.discriminatedUnion('target', [
  z.object({ target: z.literal('folder') }),
  z.object({ target: z.literal('zip'), root: z.string() }),
])

export function attachment(name: string) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

export function jianyingRoutes(exports: JianyingExports) {
  return new Hono()
    .get('/', async (c) => c.json(await exports.state(), 200, NO_STORE))
    .post('/', async (c) => {
      const request = Start.safeParse(await c.req.json().catch(() => null))
      const reply: JianyingReply = request.success
        ? await exports.start(request.data)
        : { ok: false, error: copyOf(jianyingCopy).badRequest }
      return c.json(reply, 200, NO_STORE)
    })
    .post('/cancel', async (c) => {
      exports.cancel()
      return c.json(await exports.settle(5000), 200, NO_STORE)
    })
    .get('/zip/:id', async (c) => {
      const zip = await exports.zip(c.req.param('id'))
      if (!zip) return c.text(copyOf(jianyingCopy).gone, 404, NO_STORE)
      return c.body(Readable.toWeb(zip.body) as unknown as ReadableStream, 200, {
        ...NO_STORE,
        'Content-Type': 'application/zip',
        'Content-Disposition': attachment(zip.name),
        ...(zip.size === null ? {} : { 'Content-Length': String(zip.size) }),
      })
    })
}
