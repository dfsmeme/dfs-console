import {
  ASSET_SIZE_QUERY,
  ClimbCaptureRequest,
  copyOf,
  HostEvent,
  isSmallAssetSize,
  LANGUAGE_CHANGED_EVENT,
  panelBriefs,
  STORYBOARD_PANELS_PATH,
  STORYBOARD_STYLE_USES_PATH,
  StyleCreate,
  semicolon,
  setAmbientLanguage,
  TurnUndoRequest,
} from '@dfs/contracts'
import { Hono } from 'hono'
import type {
  FilesResponse,
  SnapshotBox,
  SnapshotResponse,
  StyleResponse,
  VersionsResponse,
  WriteResponse,
} from '../shared/api.ts'
import type { ClimbProposalsResponse } from '../shared/climb.ts'
import { agentLanguageMiddleware } from './agent-language.ts'
import { ClimbFault, type ClimbProposals, parseEdits } from './climb-service.ts'
import { appCopy } from './copy/app.ts'
import type { FrameThumbs } from './frame-thumbs.ts'
import type { LibraryClient } from './host-client.ts'
import type { Media } from './media.ts'
import { type Op, styleIdsIn } from './ops.ts'
import { ownerParam } from './owners.ts'
import { projectDeleteRoute } from './project-delete.ts'
import { listMediaFiles } from './project-files.ts'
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
  climbs?: ClimbProposals | null
  base?: string
}

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await request.json()
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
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

const NO_CLIMBS = (): string => copyOf(appCopy).climbNeedConsole

function keysOf(value: unknown) {
  return Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string').slice(0, 200) : null
}

function roundOf(value: unknown) {
  const number = typeof value === 'string' && value !== '' ? Number(value) : value
  return typeof number === 'number' && Number.isInteger(number) && number > 0 ? number : null
}

async function climbCall<T>(run: () => Promise<T>): Promise<Response> {
  try {
    return Response.json(await run(), { headers: NO_CACHE })
  } catch (error) {
    if (!(error instanceof ClimbFault)) throw error
    return Response.json({ ok: false, error: error.message }, { status: 200, headers: NO_CACHE })
  }
}

function climbRoutes(climbs: ClimbProposals | null) {
  const missing = () => Response.json({ error: NO_CLIMBS() }, { status: 404, headers: NO_CACHE })
  return new Hono()
    .get('/climb/scope', (c) => (climbs ? c.json(climbs.scope(), 200, NO_CACHE) : missing()))
    .post('/climb/capture', async (c) => {
      if (!climbs) return missing()
      const parsed = ClimbCaptureRequest.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success || !parsed.data.climbId) return c.json({ error: copyOf(appCopy).needClimbScope }, 400)
      try {
        return c.json(await climbs.capture(parsed.data), 200, NO_CACHE)
      } catch (error) {
        if (!(error instanceof ClimbFault)) throw error
        return c.json({ error: error.message }, 400)
      }
    })
    .get('/climbs', async (c) => (climbs ? c.json(await climbs.list(), 200, NO_CACHE) : missing()))
    .get('/climbs/:id', (c) => {
      if (!climbs) return missing()
      return climbCall(async () => {
        const view = await climbs.proposals(c.req.param('id'), roundOf(c.req.query('round')))
        return { ok: true, view } satisfies ClimbProposalsResponse
      })
    })
    .post('/climbs/:id/adopt', async (c) => {
      if (!climbs) return missing()
      const body = await jsonBody(c.req.raw)
      const round = roundOf(body.round)
      if (round === null) return c.json({ error: copyOf(appCopy).needRound }, 400)
      const keys = body.all === true ? null : keysOf(body.items)
      if (keys !== null && !keys.length) return c.json({ error: copyOf(appCopy).needItems }, 400)
      const owner = ownerParam(c.req.query('owner'))
      return climbCall(() => climbs.adopt(owner, c.req.param('id'), round, keys, parseEdits(body.edits)))
    })
    .post('/climbs/:id/:action{reject|restore}', async (c) => {
      if (!climbs) return missing()
      const body = await jsonBody(c.req.raw)
      const round = roundOf(body.round)
      const keys = keysOf(body.items)
      if (round === null || !keys?.length) return c.json({ error: copyOf(appCopy).needRoundItems }, 400)
      const id = c.req.param('id')
      return climbCall(async () => {
        if (c.req.param('action') === 'reject') await climbs.reject(id, round, keys)
        else await climbs.restore(id, round, keys)
        return { ok: true }
      })
    })
}

export function createApp({ service, library, media, thumbs, climbs = null, base = '/' }: AppDeps) {
  const reply = (body: WriteResponse) => Response.json(body, { headers: NO_CACHE })
  return new Hono()
    .basePath('/api')
    .use(agentLanguageMiddleware)
    .get('/health', (c) => c.json({ ok: true }, 200, NO_CACHE))
    .post('/host-events', async (c) => {
      const event = HostEvent.safeParse(await c.req.json().catch(() => null))
      if (!event.success) return c.json({ error: 'bad event' }, 400)
      if (event.data.type === LANGUAGE_CHANGED_EVENT) setAmbientLanguage(event.data.language)
      return c.json({ ok: true })
    })
    .get('/builds', (c) => c.json(service.builds(), 200, NO_CACHE))
    .get(`/${STORYBOARD_PANELS_PATH.slice('api/'.length)}`, (c) => c.json(panelBriefs(service.board), 200, NO_CACHE))
    .get(`/${STORYBOARD_STYLE_USES_PATH.slice('api/'.length)}`, (c) => c.json(service.styleUses(), 200, NO_CACHE))
    .route('/', climbRoutes(climbs))
    .post(
      '/project-delete',
      projectDeleteRoute((request) => service.projectDelete(request)),
    )
    .post('/turn-undo', async (c) => {
      const parsed = TurnUndoRequest.safeParse(await c.req.json().catch(() => null))
      if (!parsed.success) return c.json({ error: copyOf(appCopy).needTurnAction }, 400)
      return c.json(service.turnUndo(parsed.data), 200, NO_CACHE)
    })
    .get('/storyboard', (c) => c.json(service.state(ownerParam(c.req.query('owner'))), 200, NO_CACHE))
    .post('/storyboard/ops', async (c) => {
      const body = await jsonBody(c.req.raw)
      if (!Array.isArray(body.ops) || body.ops.some((op) => !op || typeof op !== 'object'))
        return c.json({ error: copyOf(appCopy).needOps }, 400)
      await service.learnStyles(styleIdsIn(body.ops as Op[]))
      const label = typeof body.label === 'string' ? body.label.slice(0, 200) : copyOf(appCopy).edit
      return reply(service.write(ownerParam(c.req.query('owner')), body.ops as Op[], label))
    })
    .post('/storyboard/undo', (c) => reply(service.undo(ownerParam(c.req.query('owner')))))
    .post('/storyboard/revert', async (c) => {
      const { id, version, expected } = await jsonBody(c.req.raw)
      if (typeof id !== 'string' || typeof version !== 'number' || typeof expected !== 'number')
        return c.json({ error: copyOf(appCopy).needVersion }, 400)
      return reply(service.revert(ownerParam(c.req.query('owner')), id, version, expected))
    })
    .post('/storyboard/sent', async (c) => {
      const { through } = await jsonBody(c.req.raw)
      if (typeof through !== 'number' || !Number.isInteger(through))
        return c.json({ error: copyOf(appCopy).needThrough }, 400)
      service.sent(ownerParam(c.req.query('owner')), through)
      return c.json({ ok: true }, 200, NO_CACHE)
    })
    .post('/storyboard/refresh', async (c) => {
      await Promise.all([service.refreshAssets(), service.refreshStyles()])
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
      const result = await service.snapshot(body.shot, { boxes: boxesOf(body.boxes), version })
      const answer: SnapshotResponse = result.ok ? { ok: true, ...result.snapshot } : result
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
    .get('/styles', async (c) => c.json(await service.listStyles(), 200, NO_CACHE))
    .get('/styles/:id/cover', (c) => service.styleCover(c.req.param('id')))
    .get('/effects', async (c) => c.json(await service.listEffects(), 200, NO_CACHE))
    .get('/effects/:id/cover', (c) => service.effectCover(c.req.param('id')))
    .post('/styles', async (c) => {
      const body = await jsonBody(c.req.raw)
      const parsed = StyleCreate.safeParse({ name: body.name, look: body.look })
      if (!parsed.success)
        return c.json(
          {
            ok: false,
            error: parsed.error.issues.map((issue) => issue.message).join(semicolon()),
          } satisfies StyleResponse,
          200,
          NO_CACHE,
        )
      const cover = typeof body.coverShot === 'string' ? body.coverShot : null
      return c.json(await service.saveStyle(parsed.data.name, parsed.data.look, cover), 200, NO_CACHE)
    })
}
