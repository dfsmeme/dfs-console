import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  copyOf,
  ENGINES,
  type Engine,
  isRemoteThread,
  REMOTE_MACHINE_HEADER,
  remotePeerPrefix,
  TURN_THREAD_HEADER,
} from '@dfs/contracts'
import { splitUrl } from '@dfs/plugin-server/routing'
import { Hono } from 'hono'
import { COVER_MAX_BYTES, COVER_RATIOS, type CoverRatio, PublishingChange } from '../../shared/publishing.ts'
import { parseRenderSettings } from '../../shared/render-settings.ts'
import {
  RENDER_OUT_PATH,
  type RenderActionResponse,
  type RenderCompositionsResponse,
  type RenderSettings,
  type StartRenderRequest,
  type StartRenderResponse,
} from '../../shared/renders.ts'
import { publishingCopy } from '../copy/publishing.ts'
import { renderRoutesCopy } from '../copy/renders/routes.ts'
import type { PublishingStore } from '../publishing/store.ts'
import { sendFile, sendMissing } from '../static.ts'
import type { RenderManager } from './manager.ts'

export interface RendersApi {
  manager: Pick<
    RenderManager,
    'load' | 'state' | 'start' | 'cancel' | 'storeRecord' | 'logText' | 'outPath' | 'recheck'
  > &
    Partial<Pick<RenderManager, 'thumbnail'>>
  publishing?: Pick<PublishingStore, 'view' | 'change' | 'addCover' | 'coverFile'>
  compositions?: (engine: Engine, dir: string) => Promise<RenderCompositionsResponse>
}

const NO_STORE = { 'Cache-Control': 'no-store' }
const NOT_OPENED = (): string => copyOf(renderRoutesCopy).cantOpen
const BAD_REQUEST = (): string => copyOf(renderRoutesCopy).needFields

export function parseStartRequest(body: unknown, base: RenderSettings): StartRenderRequest | string {
  if (!body || typeof body !== 'object') return BAD_REQUEST()
  const { engine, dir, composition, name, note, settings } = body as Record<string, unknown>
  if (!ENGINES.includes(engine as Engine) || typeof dir !== 'string') return BAD_REQUEST()
  if (typeof composition !== 'string' || typeof name !== 'string') return BAD_REQUEST()
  if (note !== undefined && typeof note !== 'string') return BAD_REQUEST()
  const parsed = parseRenderSettings(settings, base)
  if (typeof parsed === 'string') return parsed
  return { engine: engine as Engine, dir, composition, name: name.trim(), note: note ?? '', settings: parsed }
}

function remoteCaller(header: (name: string) => string | undefined) {
  const thread = header(TURN_THREAD_HEADER) ?? null
  if (!isRemoteThread(thread)) return null
  let machine: string | null = null
  try {
    machine = decodeURIComponent(header(REMOTE_MACHINE_HEADER) ?? '').slice(0, 80) || null
  } catch {}
  return { thread: thread as string, machine }
}

export function renderRoutes(api: () => RendersApi | null) {
  return new Hono()
    .get('/', async (c) => {
      const renders = api()
      if (!renders) return c.json({ error: NOT_OPENED() }, 404)
      await renders.manager.load()
      void renders.manager.recheck()
      return c.json(renders.manager.state(), 200, NO_STORE)
    })
    .post('/', async (c) => {
      const renders = api()
      if (!renders) return c.json({ ok: false, error: NOT_OPENED() } satisfies StartRenderResponse)
      await renders.manager.load()
      const request = parseStartRequest(await c.req.json().catch(() => null), renders.manager.state().settings)
      if (typeof request === 'string') return c.json({ ok: false, error: request } satisfies StartRenderResponse)
      const remote = remoteCaller((name) => c.req.header(name))
      const options = remote ? { remote: true, thread: remote.thread, machine: remote.machine } : undefined
      return c.json(await renders.manager.start(request, 'owner', options), 200, NO_STORE)
    })
    .post('/cancel', async (c) => {
      const renders = api()
      if (!renders) return c.json({ ok: false, error: NOT_OPENED() } satisfies RenderActionResponse)
      const remote = remoteCaller((name) => c.req.header(name))
      return c.json(
        await renders.manager.cancel(remote ? { threadPrefix: remotePeerPrefix(remote.thread) } : undefined),
        200,
        NO_STORE,
      )
    })
    .get('/compositions', async (c) => {
      const list = api()?.compositions
      const dir = c.req.query('dir') ?? ''
      const engine = c.req.query('engine')
      if (list && !ENGINES.includes(engine as Engine))
        return c.json({
          ok: false,
          error: copyOf(renderRoutesCopy).needEngine,
          compositions: [],
        } satisfies RenderCompositionsResponse)
      if (!list) {
        return c.json({
          ok: false,
          error: copyOf(renderRoutesCopy).listNeedConsole,
          compositions: [],
        } satisfies RenderCompositionsResponse)
      }
      return c.json(await list(engine as Engine, dir), 200, NO_STORE)
    })
    .post('/:id/store', async (c) => {
      const renders = api()
      if (!renders) return c.json({ ok: false, error: NOT_OPENED() } satisfies RenderActionResponse)
      return c.json(await renders.manager.storeRecord(c.req.param('id')), 200, NO_STORE)
    })
    .get('/:id/log', async (c) => {
      const renders = api()
      if (!renders) return c.text(NOT_OPENED(), 404)
      const text = await renders.manager.logText(c.req.param('id'))
      if (text === null) return c.body(null, 204, NO_STORE)
      return c.text(text, 200, NO_STORE)
    })
    .get('/:id/publishing', async (c) => {
      const store = api()?.publishing
      if (!store) return c.json({ ok: false, error: NOT_OPENED() }, 200, NO_STORE)
      return c.json(await store.view(c.req.param('id')), 200, NO_STORE)
    })
    .patch('/:id/publishing', async (c) => {
      const store = api()?.publishing
      if (!store) return c.json({ ok: false, error: NOT_OPENED() }, 200, NO_STORE)
      const change = PublishingChange.safeParse(await c.req.json().catch(() => null))
      if (!change.success) return c.json({ ok: false, error: copyOf(publishingCopy).badChange }, 200, NO_STORE)
      return c.json(await store.change(c.req.param('id'), change.data), 200, NO_STORE)
    })
    .post('/:id/covers', async (c) => {
      const store = api()?.publishing
      if (!store) return c.json({ ok: false, error: NOT_OPENED() }, 200, NO_STORE)
      const ratio = c.req.query('ratio') as CoverRatio
      const length = Number(c.req.header('content-length'))
      if (!COVER_RATIOS.includes(ratio) || !(length > 0 && length <= COVER_MAX_BYTES))
        return c.json({ ok: false, error: copyOf(publishingCopy).badImage }, 200, NO_STORE)
      const bytes = Buffer.from(await c.req.arrayBuffer())
      const cover = { ratio, from: null, source: 'upload', note: '', by: 'owner' } as const
      return c.json(await store.addCover(c.req.param('id'), bytes, cover), 200, NO_STORE)
    })
    .get('/:id/covers/:cover', async (c) => {
      const file = await api()?.publishing?.coverFile(c.req.param('id'), c.req.param('cover'))
      const bytes = file ? await readFile(file).catch(() => null) : null
      if (!bytes) return c.body(null, 404, NO_STORE)
      return c.body(new Uint8Array(bytes), 200, {
        'Cache-Control': 'private, max-age=31536000, immutable',
        'Content-Type': 'image/png',
        'X-Content-Type-Options': 'nosniff',
      })
    })
    .get('/:id/thumbnail', async (c) => {
      const renders = api()
      if (!renders?.manager.thumbnail) return c.body(null, 404, NO_STORE)
      await renders.manager.load()
      const image = await renders.manager.thumbnail(c.req.param('id'))
      if (!image) return c.body(null, 404, NO_STORE)
      return c.body(new Uint8Array(image), 200, { ...NO_STORE, 'Content-Type': 'image/jpeg' })
    })
}

export async function serveRenderOut(
  req: IncomingMessage,
  res: ServerResponse,
  inner: string,
  manager: Pick<RenderManager, 'load' | 'outPath'>,
) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('method not allowed')
    return
  }
  await manager.load()
  const id = decodeURIComponent(splitUrl(inner).pathname.slice(RENDER_OUT_PATH.length + 2)).replace(/\.mp4$/, '')
  const file = /^rnd_[a-z0-9]+$/.test(id) ? manager.outPath(id) : null
  if (!file) return sendMissing(res)
  return sendFile(req, res, file, { headers: { 'Cache-Control': 'no-cache' } })
}
