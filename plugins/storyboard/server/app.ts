import {
  ASSET_SIZE_QUERY,
  ClimbCaptureRequest,
  copyOf,
  HostEvent,
  isSmallAssetSize,
  LANGUAGE_CHANGED_EVENT,
  PLUGIN_DEVICE_HEADER,
  panelBriefs,
  ShotThumbQuery,
  STORYBOARD_BRIEF_PATH,
  STORYBOARD_PANELS_PATH,
  StyleCreate,
  semicolon,
  setAmbientLanguage,
  TurnUndoRequest,
  USED_ITEMS_CHANGED_EVENT,
} from '@dfs/contracts'
import { agentLanguageMiddleware } from '@dfs/plugin-server/agent-language'
import type { LibraryClient } from '@dfs/plugin-server/host-client'
import { itemsRoute } from '@dfs/plugin-server/items'
import type { Media } from '@dfs/plugin-server/media'
import { ownerParam } from '@dfs/plugin-server/owners'
import { projectDeleteRoute } from '@dfs/plugin-server/project-delete'
import { listMediaFiles } from '@dfs/plugin-server/project-files'
import { WorkTracker } from '@dfs/plugin-server/work'
import { Hono } from 'hono'
import type {
  FilesResponse,
  PanelShotsResponse,
  StyleResponse,
  VersionsResponse,
  WriteResponse,
} from '../shared/api.ts'
import type { ClimbProposalsResponse } from '../shared/climb.ts'
import { VISUAL_ACTIONS, type VisualsResponse } from '../shared/visuals.ts'
import { ClimbFault, type ClimbProposals, parseEdits } from './climb-service.ts'
import { appCopy } from './copy/app.ts'
import { problemText, visualsCopy } from './copy/visuals.ts'
import { type ShotListClient, STANDALONE_SHOT_LIST } from './host-client.ts'
import { StoryboardItems } from './items.ts'
import { mainStyleRoutes } from './main-style-route.ts'
import { type Op, styleIdsIn } from './ops.ts'
import type { Service } from './service.ts'
import { VisualFault, type Visuals, visualView } from './visuals.ts'

const NO_CACHE = { 'Cache-Control': 'no-store' }
const FILES_LIMIT = 200
const FRAME_THUMB_WIDTH = 320

export interface AppDeps {
  service: Service
  library: LibraryClient
  media: Media
  climbs?: ClimbProposals | null
  shotList?: ShotListClient | null
  base?: string
  visuals?: Visuals | null
  hosted?: boolean
  work?: WorkTracker
}

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await request.json()
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function seconds(value: string | undefined) {
  if (value === undefined) return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : null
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

function visualRoutes({ visuals = null, hosted = false }: Pick<AppDeps, 'visuals' | 'hosted'>) {
  const view = (): VisualsResponse => {
    const copy = copyOf(visualsCopy)
    return { jobs: (visuals?.shown() ?? []).map((job) => visualView(job, copy)) }
  }
  return new Hono()
    .get('/visuals', (c) => c.json(view(), 200, NO_CACHE))
    .post('/visuals/:id', async (c) => {
      const device = hosted ? c.req.header(PLUGIN_DEVICE_HEADER) : 'standalone'
      if (!device) return c.json({ error: copyOf(appCopy).ownerOnly }, 403, NO_CACHE)
      const id = c.req.param('id')
      const { action } = await jsonBody(c.req.raw)
      if (!visuals || !(VISUAL_ACTIONS as readonly unknown[]).includes(action))
        return c.json({ error: copyOf(appCopy).needDecision }, 400, NO_CACHE)
      try {
        if (action === 'approve') await visuals.approve(id, device)
        else if (action === 'reject') visuals.reject(id, device)
        else if (action === 'cancel') visuals.cancel(id)
        else visuals.dismiss(id)
      } catch (error) {
        if (!(error instanceof VisualFault)) throw error
        return c.json({ error: problemText(copyOf(visualsCopy), error.problem) }, 409, NO_CACHE)
      }
      return c.json(view(), 200, NO_CACHE)
    })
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

const SEEN_LIMIT = 2000
const SHOT_VOICE_CHARS = 200

export function createApp({
  service,
  library,
  media,
  climbs = null,
  shotList = null,
  visuals = null,
  hosted = false,
  work = new WorkTracker(),
}: AppDeps) {
  const reply = (body: WriteResponse) => Response.json(body, { headers: NO_CACHE })
  return new Hono()
    .basePath('/api')
    .use(agentLanguageMiddleware)
    .use(work.writes('/api/work'))
    .get('/work', work.route())
    .get('/health', (c) => c.json({ ok: true }, 200, NO_CACHE))
    .post('/items', itemsRoute(new StoryboardItems(service)))
    .post('/host-events', async (c) => {
      const event = HostEvent.safeParse(await c.req.json().catch(() => null))
      if (!event.success) return c.json({ error: 'bad event' }, 400)
      if (event.data.type === LANGUAGE_CHANGED_EVENT) setAmbientLanguage(event.data.language)
      if (event.data.type === USED_ITEMS_CHANGED_EVENT) void service.refreshAssets().catch(() => {})
      return c.json({ ok: true })
    })
    .get(`/${STORYBOARD_BRIEF_PATH.slice('api/'.length)}`, (c) => c.json(service.brief(), 200, NO_CACHE))
    .get(`/${STORYBOARD_PANELS_PATH.slice('api/'.length)}`, (c) => c.json(panelBriefs(service.board), 200, NO_CACHE))
    .get('/shots', async (c) => {
      const result = shotList ? await shotList.shots() : { ok: false as const, error: STANDALONE_SHOT_LIST() }
      const answer: PanelShotsResponse = result.ok
        ? {
            ok: true,
            shots: result.shots.map(({ id, number, panels, voiceover, time, thumb }) => ({
              id,
              number,
              panels,
              voice: voiceover.slice(0, SHOT_VOICE_CHARS),
              time: time ?? null,
              thumb: thumb ?? null,
            })),
          }
        : result
      return c.json(answer, 200, NO_CACHE)
    })
    .get('/shots/:id/thumb', async (c) => {
      const query = ShotThumbQuery.safeParse({ id: c.req.param('id'), k: c.req.query('k'), w: c.req.query('w') })
      if (!shotList || !query.success) return new Response(null, { status: 204 })
      return shotList.thumb(query.data)
    })
    .route('/', climbRoutes(climbs))
    .route('/', visualRoutes({ visuals, hosted }))
    .route('/', mainStyleRoutes(service))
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
      const owner = ownerParam(c.req.query('owner'))
      const adopted = await service.adopt(body.ops as Op[])
      if (!adopted.ok) return reply(service.refuse(owner, adopted.error))
      return reply(service.write(owner, body.ops as Op[], label))
    })
    .post('/storyboard/undo', (c) => reply(service.undo(ownerParam(c.req.query('owner')))))
    .post('/storyboard/revert', async (c) => {
      const { id, version, expected } = await jsonBody(c.req.raw)
      if (typeof id !== 'string' || typeof version !== 'number' || typeof expected !== 'number')
        return c.json({ error: copyOf(appCopy).needVersion }, 400)
      const owner = ownerParam(c.req.query('owner'))
      const op = service.revertOp(id, version, expected)
      const adopted = typeof op === 'string' ? { ok: true as const } : await service.adopt([op])
      if (!adopted.ok) return reply(service.refuse(owner, adopted.error))
      return reply(service.revert(owner, id, version, expected))
    })
    .post('/storyboard/seen', async (c) => {
      const { ids, all } = await jsonBody(c.req.raw)
      const list = Array.isArray(ids) && ids.every((id) => typeof id === 'string') ? (ids as string[]) : null
      if (all !== true && (!list || list.length > SEEN_LIMIT)) return c.json({ error: copyOf(appCopy).needIds }, 400)
      return reply(service.see(ownerParam(c.req.query('owner')), all === true ? null : list))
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
      return c.json(await service.saveStyle(parsed.data.name, parsed.data.look), 200, NO_CACHE)
    })
}
