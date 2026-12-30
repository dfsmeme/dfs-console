import {
  ASSET_SIZE_QUERY,
  copyOf,
  HostEvent,
  isSmallAssetSize,
  LANGUAGE_CHANGED_EVENT,
  PROJECT_ITEMS_CHANGED_EVENT,
  SHOTLIST_SHOTS_PATH,
  setAmbientLanguage,
  TurnUndoRequest,
  USED_ITEMS_CHANGED_EVENT,
} from '@dfs/contracts'
import { agentLanguageMiddleware } from '@dfs/plugin-server/agent-language'
import type { LibraryClient } from '@dfs/plugin-server/host-client'
import { itemsRoute } from '@dfs/plugin-server/items'
import type { Media } from '@dfs/plugin-server/media'
import type { Op } from '@dfs/plugin-server/ops'
import { ownerParam } from '@dfs/plugin-server/owners'
import { projectDeleteRoute } from '@dfs/plugin-server/project-delete'
import { listMediaFiles } from '@dfs/plugin-server/project-files'
import { jsonBody } from '@dfs/plugin-server/routing'
import { WorkTracker } from '@dfs/plugin-server/work'
import { Hono } from 'hono'
import type { FilesResponse, SnapshotBox, SnapshotResponse, VersionsResponse, WriteResponse } from '../shared/api.ts'
import { appCopy } from './copy/app.ts'
import type { FrameThumbs } from './frame-thumbs.ts'
import { ShotItems } from './items.ts'
import type { Service } from './service.ts'

const NO_CACHE = { 'Cache-Control': 'no-store' }
const FILES_LIMIT = 200
const FRAME_THUMB_WIDTH = 320
const BOXES_LIMIT = 20

export interface AppDeps {
  service: Service
  library: LibraryClient
  media: Media
  thumbs: FrameThumbs
  base?: string
  work?: WorkTracker
}

const HOST = /^[\w.-]+(?::\d{1,5})?$|^\[[0-9a-fA-F:]+\](?::\d{1,5})?$/

export function publicOrigin(request: Request) {
  const { headers } = request
  const host = headers.get('x-forwarded-host') || headers.get('host') || new URL(request.url).host
  const proto = headers.get('x-forwarded-proto') === 'https' ? 'https' : 'http'
  return HOST.test(host) ? `${proto}://${host}` : null
}

export function frameHeaders(origin: string | null, base: string) {
  const media = origin ? `${origin}${base}api/media/` : "'none'"
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': [
      "default-src 'none'",
      `img-src ${media}`,
      `font-src ${media}`,
      "style-src 'unsafe-inline'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'self'",
      'sandbox allow-same-origin',
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'same-origin',
  }
}

function seconds(value: string | undefined) {
  if (value === undefined) return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : null
}

function boxesOf(value: unknown): SnapshotBox[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, BOXES_LIMIT).flatMap((item) => {
    const { x, y, width, height, label } = (item ?? {}) as Record<string, unknown>
    const numbers = [x, y, width, height]
    if (!numbers.every((number) => typeof number === 'number' && Number.isFinite(number))) return []
    return [{ x, y, width, height, label: typeof label === 'string' ? label.slice(0, 8) : '' } as SnapshotBox]
  })
}

const SEEN_LIMIT = 2000

export function createApp({ service, library, media, thumbs, base = '/', work = new WorkTracker() }: AppDeps) {
  const reply = (body: WriteResponse) => Response.json(body, { headers: NO_CACHE })
  return new Hono()
    .basePath('/api')
    .use(agentLanguageMiddleware)
    .use(work.writes('/api/work'))
    .get('/work', work.route())
    .get('/health', (c) => c.json({ ok: true }, 200, NO_CACHE))
    .post('/items', itemsRoute(new ShotItems(service)))
    .post('/host-events', async (c) => {
      const event = HostEvent.safeParse(await c.req.json().catch(() => null))
      if (!event.success) return c.json({ error: 'bad event' }, 400)
      if (event.data.type === LANGUAGE_CHANGED_EVENT) setAmbientLanguage(event.data.language)
      if (event.data.type === USED_ITEMS_CHANGED_EVENT) void service.refreshAssets().catch(() => {})
      if (event.data.type === PROJECT_ITEMS_CHANGED_EVENT) void service.refreshStoryboard().catch(() => {})
      return c.json({ ok: true })
    })
    .get(`/${SHOTLIST_SHOTS_PATH.slice('api/'.length)}`, (c) => {
      service.refreshIfStale()
      return c.json(service.brief(), 200, NO_CACHE)
    })
    .post(
      '/project-delete',
      projectDeleteRoute((request) => service.projectDelete(request)),
    )
    .post('/turn-undo', async (c) => {
      const parsed = TurnUndoRequest.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return c.json({ error: copyOf(appCopy).needTurnAction }, 400)
      return c.json(service.turnUndo(parsed.data), 200, NO_CACHE)
    })
    .get('/shotlist', (c) => {
      service.wanted()
      return c.json(service.state(ownerParam(c.req.query('owner'))), 200, NO_CACHE)
    })
    .post('/shotlist/ops', async (c) => {
      const body = await jsonBody(c.req.raw)
      if (!Array.isArray(body.ops) || body.ops.some((op) => !op || typeof op !== 'object'))
        return c.json({ error: copyOf(appCopy).needOps }, 400)
      const label = typeof body.label === 'string' ? body.label.slice(0, 200) : copyOf(appCopy).edit
      return reply(await service.write(ownerParam(c.req.query('owner')), body.ops as Op[], label))
    })
    .post('/shotlist/undo', (c) => reply(service.undo(ownerParam(c.req.query('owner')))))
    .post('/shotlist/revert', async (c) => {
      const { id, version, expected } = await jsonBody(c.req.raw)
      if (typeof id !== 'string' || typeof version !== 'number' || typeof expected !== 'number')
        return c.json({ error: copyOf(appCopy).needVersion }, 400)
      return reply(await service.revert(ownerParam(c.req.query('owner')), id, version, expected))
    })
    .post('/shotlist/seen', async (c) => {
      const { ids, all } = await jsonBody(c.req.raw)
      const list = Array.isArray(ids) && ids.every((id) => typeof id === 'string') ? (ids as string[]) : null
      if (all !== true && (!list || list.length > SEEN_LIMIT)) return c.json({ error: copyOf(appCopy).needIds }, 400)
      return reply(service.see(ownerParam(c.req.query('owner')), all === true ? null : list))
    })
    .post('/shotlist/sent', async (c) => {
      const { through } = await jsonBody(c.req.raw)
      if (typeof through !== 'number' || !Number.isInteger(through))
        return c.json({ error: copyOf(appCopy).needThrough }, 400)
      service.sent(ownerParam(c.req.query('owner')), through)
      return c.json({ ok: true }, 200, NO_CACHE)
    })
    .post('/shotlist/refresh', async (c) => {
      service.wanted()
      await Promise.all([service.refreshAssets(), service.refreshEffects(), service.refreshStoryboard()])
      return c.json({ ok: true }, 200, NO_CACHE)
    })
    .get('/versions/:id', (c) =>
      c.json({ versions: service.versions(c.req.param('id')) } satisfies VersionsResponse, 200, NO_CACHE),
    )
    .get('/frames/:id', (c) => {
      const given = c.req.query('version')
      const version = given === undefined ? null : Number(given)
      const html = service.frameHtml(c.req.param('id'), version, base)
      const headers = frameHeaders(publicOrigin(c.req.raw), base)
      return new Response(html ?? copyOf(appCopy).noShotPage, {
        status: html === null ? 404 : 200,
        headers,
      })
    })
    .get('/frames/:id/thumb', (c) =>
      thumbs.get(
        c.req.param('id'),
        c.req.query('k') ?? null,
        Number(c.req.query('w')) || 0,
        c.req.header('if-none-match') ?? null,
      ),
    )
    .post('/snapshots', async (c) => {
      const body = await jsonBody(c.req.raw)
      if (typeof body.shot !== 'string') return c.json({ error: copyOf(appCopy).needShot }, 400)
      const version = Number.isInteger(body.version) && (body.version as number) > 0 ? (body.version as number) : null
      const result = await service.snapshot(body.shot, { boxes: boxesOf(body.boxes), version, refuse: 'late' })
      const answer: SnapshotResponse = result.ok
        ? { ok: true, data: result.snapshot.data, mimeType: result.snapshot.mimeType }
        : result
      return c.json(answer, 200, NO_CACHE)
    })
    .get('/media/asset/:id', (c) =>
      media.asset(c.req.param('id'), seconds(c.req.query('t')), c.req.query('v') !== undefined, c.req.raw.signal),
    )
    .get('/media/file', (c) =>
      media.file(c.req.query('p') ?? '', seconds(c.req.query('t')), c.req.query('v') !== undefined, c.req.raw.signal),
    )
    .get('/media/missing', (c) => media.missing((c.req.query('label') ?? '').slice(0, 200)))
    .get('/library', async (c) => c.json(await library.ready(), 200, NO_CACHE))
    .get('/library/:id/thumbnail', (c) =>
      library.thumbnail(c.req.param('id'), isSmallAssetSize(c.req.query(ASSET_SIZE_QUERY))),
    )
    .get('/library/:id/media', (c) => library.media(c.req.param('id'), c.req.raw))
    .get('/library/:id/frame', (c) =>
      library.frame(
        c.req.param('id'),
        seconds(c.req.query('t')) ?? 0,
        FRAME_THUMB_WIDTH,
        isSmallAssetSize(c.req.query(ASSET_SIZE_QUERY)),
      ),
    )
    .get('/files', (c) => {
      const files = listMediaFiles(service.projectDir, c.req.query('q') ?? '', FILES_LIMIT)
      return c.json({ files } satisfies FilesResponse, 200, NO_CACHE)
    })
    .get('/effects', async (c) => c.json(await service.listEffects(), 200, NO_CACHE))
    .get('/effects/:id/cover', (c) => service.effectCover(c.req.param('id')))
}
