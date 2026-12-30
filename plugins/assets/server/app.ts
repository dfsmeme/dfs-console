import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import {
  AddProjectAssetResponse,
  AssetBriefsRequest,
  type AssetCardResponse,
  AssetConflict,
  AssetPlacesResponse,
  AssetRefsRequest,
  type AssetWords,
  copyOf,
  EDITOR_PLUGIN_ID,
  HostEvent,
  LANGUAGE_CHANGED_EVENT,
  PLUGIN_CALLER_HEADER,
  PLUGIN_DEVICE_HEADER,
  PLUGIN_PROJECT_HEADER,
  PROJECT_ASSETS_API,
  PROJECT_DELETE_HEADER,
  PROJECT_REMOVED_EVENT,
  type ProjectAssetOptions,
  type ProjectDeleteReport,
  ProjectDeleteRequest,
  ProjectId,
  parseLanguage,
  parsePluginStorage,
  peerScopeOf,
  projectDeleteOnly,
  RemotePluginRead,
  RemoveProjectAssetResponse,
  StoreMadeRequest,
  StoreRenderRequest,
  type StoreRenderResponse,
  setAmbientLanguage,
  TURN_STOPPED_EVENT,
  withDetail,
} from '@dfs/contracts'
import { agentLanguageMiddleware, withAgentLanguage } from '@dfs/plugin-server/agent-language'
import { type FileActionSource, fileActionsRoute } from '@dfs/plugin-server/file-actions'
import { itemsRoute } from '@dfs/plugin-server/items'
import { WorkTracker } from '@dfs/plugin-server/work'
import { Hono } from 'hono'
import { z } from 'zod'
import {
  ASSET_SHOWS,
  type AssetKind,
  type AssetsSettings,
  type CreateUploadBatchBody,
  type ImportJob,
  type ProjectRefs,
  type RemoteAssetsResponse,
  type RemotePreviewStatus,
  type ServerEvent,
  type StartImportResponse,
  type UploadBatchesResponse,
  type UploadItemInput,
} from '../shared/api.ts'
import { readSortParams } from '../shared/asset-sort.ts'
import { assetCard, projectPaths } from '../shared/hand-off.ts'
import { browseDirectory, expandHome } from './browse.ts'
import { type Catalog, isAssetKind } from './catalog.ts'
import { appCopy } from './copy/app.ts'
import type { DerivedFiles } from './derive.ts'
import { SAVE_FILES } from './file-actions.ts'
import type { HostClient } from './host-client.ts'
import { AssetItems } from './items.ts'
import { type AssetFilter, LIST_LIMIT, type Library } from './library.ts'
import type { OfflineAssets } from './offline.ts'
import type { Sources } from './sources.ts'
import type { StorageGate } from './storage.ts'
import { type BatchAction, type ItemAction, LOCAL_DEVICE, type Uploads } from './uploads.ts'
import type { AssetUses } from './uses.ts'

export interface RemoteAssetRoutes {
  answer(body: RemotePluginRead): Promise<unknown>
  list(filter: {
    project?: string | null
    machine: string | null
    query: string | null
    kind: AssetKind | null
  }): Promise<RemoteAssetsResponse>
  thumb(machine: string, id: string): Promise<{ data: Buffer; type: string } | null>
  preview(machine: string, id: string, duration: number | null): Promise<RemotePreviewStatus>
}

export interface AppDeps {
  offline?: OfflineAssets
  sources?: Sources
  remote?: RemoteAssetRoutes
  cachedWords?: (id: string) => Promise<AssetWords>
  catalog: Catalog
  library: Library
  derived: DerivedFiles
  uploads: Uploads
  gate: StorageGate
  imports: {
    start(
      dir: string,
      projectId: string | null,
      options: { confirmed: boolean; selected?: string[] },
    ): Promise<StartImportResponse>
    current(): ImportJob | null
    cancel(): void
    markSeen(id: string): boolean
  }
  settings: { current: () => AssetsSettings; replace?: (raw: unknown) => AssetsSettings }
  hosted: boolean
  work?: WorkTracker
  host?: Pick<HostClient, 'callPlugin'>
  publish?: (event: ServerEvent) => void
  saveFiles?: FileActionSource
  onProjectRemoved?: () => void
  onTurnStopped?: (threadId: string) => void
  uses?: Pick<AssetUses, 'view' | 'inProject'>
  deleteProject?: (request: ProjectDeleteRequest) => Promise<ProjectDeleteReport>
  home?: string
  storeRender?: (projectId: string, request: StoreRenderRequest) => Promise<StoreRenderResponse>
  storeMade?: (projectId: string, request: StoreMadeRequest) => Promise<StoreRenderResponse>
}

export const PLUGINS_ONLY = (): string => copyOf(appCopy).pluginsOnly
const NOT_IN_HOST_ADD = (): string => copyOf(appCopy).notInHostAdd

const NO_CACHE = { 'Cache-Control': 'no-store' }

function projectParam(value: string | undefined) {
  return value && ProjectId.safeParse(value).success ? value : null
}

const IdList = z.array(z.string().min(1).max(64)).max(LIST_LIMIT)
const IdsBody = z.object({ ids: IdList })
const FavoriteBody = IdsBody.extend({ favorite: z.boolean() })
const NameBody = z.object({ name: z.string().max(1000) })
const AssignBody = IdsBody.extend({ add: IdList, remove: IdList, create: z.string().max(1000).nullable() })

function filterParams(query: Record<string, string | undefined>): AssetFilter {
  return {
    project: projectParam(query.project),
    kind: isAssetKind(query.kind) ? query.kind : null,
    query: query.q ?? null,
    source: query.source || null,
    folder: query.folder || null,
    show: ASSET_SHOWS.find((show) => show === query.show) ?? null,
    collection: query.collection || null,
  }
}

function callerDevice(c: { req: { header: (name: string) => string | undefined } }) {
  const value = c.req.header(PLUGIN_DEVICE_HEADER)?.trim()
  return value && value.length <= 200 ? value : LOCAL_DEVICE
}

async function jsonBody(c: { req: { json: () => Promise<unknown> } }) {
  const body = await c.req.json().catch(() => null)
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null
}

async function askEditor<T>(
  host: Pick<HostClient, 'callPlugin'>,
  projectId: string,
  path: string,
  request: { assetId: string; path?: string; conflict?: AssetConflict; adopt?: 'reference' },
  parse: (value: unknown) => T | null,
): Promise<T | { ok: false; error: string }> {
  try {
    const res = await host.callPlugin(projectId, EDITOR_PLUGIN_ID, path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    })
    return (
      parse(await res.json().catch(() => null)) ?? { ok: false, error: copyOf(appCopy).editorBadResponse(res.status) }
    )
  } catch (error) {
    return { ok: false, error: withDetail(copyOf(appCopy).editorUnreachable, (error as Error).message) }
  }
}

const parseAdded = (value: unknown) => AddProjectAssetResponse.safeParse(value).data ?? null
export async function adoptOffline(host: Pick<HostClient, 'callPlugin'>, project: string, assetId: string) {
  const reply = await askEditor(
    host,
    project,
    `${PROJECT_ASSETS_API.add}?wait=1`,
    { assetId, adopt: 'reference' },
    parseAdded,
  )
  if (!reply.ok) throw new Error(reply.error)
  if (!reply.pulled) throw new Error(copyOf(appCopy).editorBadResponse(200))
}
const parseRemoved = (value: unknown) => RemoveProjectAssetResponse.safeParse(value).data ?? null

export type AssetPlacesAnswer = AssetPlacesResponse & { error: string | null; sameDisk: boolean | null }

async function deviceOf(dir: string): Promise<number | null> {
  const info = await stat(dir).catch(() => null)
  if (info) return info.dev
  const parent = path.dirname(dir)
  return parent === dir ? null : deviceOf(parent)
}

async function askPlaces(
  host: Pick<HostClient, 'callPlugin'>,
  projectId: string,
  storageRoot: string,
): Promise<AssetPlacesAnswer> {
  const empty = { places: [], current: null, taken: [], sameDisk: null }
  try {
    const res = await host.callPlugin(projectId, EDITOR_PLUGIN_ID, PROJECT_ASSETS_API.places)
    const answer = AssetPlacesResponse.safeParse(await res.json().catch(() => null))
    if (!answer.success) return { ...empty, error: copyOf(appCopy).editorBadResponseManual(res.status) }
    const storage = await deviceOf(storageRoot)
    const project = answer.data.device ?? null
    const sameDisk = storage === null || project === null ? null : storage === project
    return { ...answer.data, error: null, sameDisk }
  } catch (error) {
    return {
      ...empty,
      error: withDetail(copyOf(appCopy).editorProjectsUnreachable, (error as Error).message),
    }
  }
}

function conflictOf(value: unknown) {
  const parsed = AssetConflict.safeParse(value)
  return parsed.success ? parsed.data : undefined
}

function followPull(deps: AppDeps, projectId: string, assetId: string, path: string) {
  const { host, publish } = deps
  if (!host || !publish) return
  void askEditor(host, projectId, `${PROJECT_ASSETS_API.add}?wait=1`, { assetId, path }, parseAdded).then((answer) =>
    publish({
      type: 'pull',
      projectId,
      assetId,
      path,
      pulled: answer.ok && answer.pulled,
      method: answer.ok ? (answer.method ?? null) : null,
      error: answer.ok ? (answer.pulled ? null : copyOf(appCopy).notPulled) : answer.error,
    }),
  )
}

export function createApp(deps: AppDeps) {
  const work = deps.work ?? new WorkTracker()
  return new Hono()
    .basePath('/api')
    .use(agentLanguageMiddleware)
    .use(work.writes('/api/work'))
    .get('/work', work.route())
    .get('/health', (c) => c.json({ ok: true, name: 'assets' }))
    .post('/remote-read', async (c) => {
      const body = RemotePluginRead.safeParse(await c.req.json().catch(() => null))
      if (!deps.remote || !body.success) return c.json({ error: copyOf(appCopy).needJsonObject }, 400)
      return c.json(await deps.remote.answer(body.data), 200, NO_CACHE)
    })
    .post('/offline', async (c) => {
      if (!deps.offline || peerScopeOf(callerDevice(c))) return c.json({ ok: false, error: NOT_IN_HOST_ADD() })
      return c.json(await deps.offline.execute(await jsonBody(c)), 200, NO_CACHE)
    })
    .get('/remote-assets', async (c) => {
      if (!deps.remote) return c.json({ machines: [] } satisfies RemoteAssetsResponse, 200, NO_CACHE)
      const kind = c.req.query('kind')
      return c.json(
        await deps.remote.list({
          project: c.req.query('project') || null,
          machine: c.req.query('machine') || null,
          query: c.req.query('q')?.trim() || null,
          kind: isAssetKind(kind) ? kind : null,
        }),
        200,
        NO_CACHE,
      )
    })
    .get('/remote-assets/:machine/:id/thumb', async (c) => {
      const thumb = await deps.remote?.thumb(c.req.param('machine'), c.req.param('id'))
      if (!thumb) return c.body(null, 204, NO_CACHE)
      return c.body(new Uint8Array(thumb.data), 200, {
        'content-type': thumb.type,
        'cache-control': 'private, max-age=3600',
      })
    })
    .post('/remote-assets/:machine/:id/preview', async (c) => {
      if (!deps.remote) return c.body(null, 404)
      const body = await jsonBody(c)
      const duration = typeof body?.duration === 'number' && Number.isFinite(body.duration) ? body.duration : null
      return c.json(await deps.remote.preview(c.req.param('machine'), c.req.param('id'), duration), 200, NO_CACHE)
    })
    .post('/items', itemsRoute(new AssetItems(deps.library, deps.catalog)))
    .post('/file-actions', fileActionsRoute(deps.saveFiles ? { [SAVE_FILES]: deps.saveFiles } : {}))
    .get('/settings', (c) => c.json(deps.settings.current()))
    .put('/settings', async (c) => {
      const replace = deps.settings.replace
      if (!replace) return c.json({ error: copyOf(appCopy).noSettingsStandalone }, 404)
      const body = await jsonBody(c)
      if (!body) return c.json({ error: copyOf(appCopy).needJsonObject }, 400)
      return c.json(replace(body))
    })
    .get('/storage', (c) =>
      c.json({ config: deps.gate.config, moving: deps.gate.moving, root: deps.gate.root, tasks: deps.gate.tasks }),
    )
    .put('/storage', async (c) => {
      if (!deps.hosted) return c.json({ error: copyOf(appCopy).noStorageStandalone }, 404)
      const next = parsePluginStorage(await c.req.json().catch(() => null))
      if (!next) return c.json({ error: copyOf(appCopy).badStorage }, 400)
      if (next.config.kind !== 'local') return c.json({ error: copyOf(appCopy).unknownStorage(next.config.kind) }, 400)
      await deps.gate.apply(next)
      return c.json({ ok: true, moving: deps.gate.moving })
    })
    .get('/project-options', (c) => {
      if (peerScopeOf(callerDevice(c))) return c.json({ error: NOT_IN_HOST_ADD() }, 403)
      const query = c.req.query('q')?.trim() ?? ''
      const offset = Number(c.req.query('offset') ?? 0)
      if (!Number.isSafeInteger(offset) || offset < 0) return c.json({ error: copyOf(appCopy).needIds }, 400)
      const limit = 40
      const folders = deps.library.folders().filter(({ path }) => path.toLowerCase().includes(query.toLowerCase()))
      const choices: ProjectAssetOptions['choices'] = folders
        .slice(offset, offset + limit)
        .map(({ source, root, path, count }) => ({
          source,
          root,
          folder: path,
          count,
          follow: !!deps.sources?.get(source),
        }))
      let more = folders.length > offset + limit
      if (choices.length < limit || !more) {
        const start = Math.max(0, offset - folders.length)
        const { assets, total } = deps.library.findPage({ query }, null, limit - choices.length, start)
        choices.push(...assets.map(({ id, name, folderPath }) => ({ id, name, folderPath })))
        more = start + assets.length < total
      }
      return c.json({ choices, more }, 200, NO_CACHE)
    })
    .get('/assets', async (c) =>
      c.json(
        await deps.catalog.list(
          { ...filterParams(c.req.query()), order: readSortParams(c.req.query('sort'), c.req.query('order')) },
          projectParam(c.req.query('current')),
        ),
        200,
        NO_CACHE,
      ),
    )
    .get('/unused-count', async (c) =>
      c.json(await deps.catalog.unusedCount(filterParams(c.req.query())), 200, NO_CACHE),
    )
    .get('/destinations', async (c) => c.json(await deps.catalog.destinations(), 200, NO_CACHE))
    .post('/project-file-protection', async (c) => {
      if (c.req.header(PLUGIN_CALLER_HEADER) !== EDITOR_PLUGIN_ID || peerScopeOf(callerDevice(c)))
        return c.json({ error: PLUGINS_ONLY() }, 403)
      const body = z
        .object({
          file: z.string().refine(path.isAbsolute),
          created: z.string().min(1).optional(),
          identity: z
            .string()
            .regex(/^\d+-\d+$/)
            .nullable(),
        })
        .safeParse(await jsonBody(c))
      if (!body.success || !deps.sources) return c.json({ error: PLUGINS_ONLY() }, 400)
      const { file, identity, created } = body.data
      const projectId = projectParam(c.req.header(PLUGIN_PROJECT_HEADER))
      if (created && identity) {
        if (!projectId) return c.json({ error: PLUGINS_ONLY() }, 403)
        await deps.sources.rememberCopy(projectId, file, created, identity)
      }
      return c.json({ protected: deps.sources.protectedFile(file, identity, projectId) })
    })
    .post('/sources', async (c) => {
      if (peerScopeOf(callerDevice(c))) return c.json({ ok: false, error: copyOf(appCopy).needDir })
      const input = await jsonBody(c)
      if (
        input?.action === 'link' &&
        input.projectId &&
        deps.hosted &&
        !(await deps.catalog.destinations()).some((p) => p.id === input.projectId)
      )
        return c.json({ ok: false, error: copyOf(appCopy).needProject })
      return c.json((await deps.sources?.execute(input)) ?? { ok: false, error: copyOf(appCopy).needDir })
    })
    .post('/assets/:id/visual', (c) => {
      const record = deps.library.get(c.req.param('id'))
      if (record?.preservation && deps.sources?.originals.path(record)) deps.derived.ensure(record, true)
      return c.json({ ok: !!record })
    })
    .post('/assets/associate', async (c) => {
      if (peerScopeOf(callerDevice(c))) return c.json({ ok: false }, 403)
      const input = await c.req.json().catch(() => null)
      if (input?.directory) {
        const body = z
          .object({
            projectId: ProjectId,
            directory: z.object({
              source: z.string().min(1),
              folder: z.string().min(1),
              count: z.number().int().positive(),
              follow: z.boolean(),
            }),
          })
          .safeParse(input)
        if (!body.success) return c.json({ ok: false })
        const {
          projectId,
          directory: { source, folder, count, follow },
        } = body.data
        const ids = [...deps.library.folderPaths(folder, source).keys()]
        if (ids.length !== count || follow !== !!deps.sources?.get(source)) return c.json({ ok: false })
        return c.json({ ok: await deps.catalog.associate(ids, projectId, follow ? { id: source, folder } : undefined) })
      }
      const body = IdsBody.extend({
        projectId: ProjectId,
        source: z.string().optional(),
        folder: z.string().optional(),
      }).safeParse(input)
      if (!body.success) return c.json({ ok: false })
      const { ids, projectId, source, folder } = body.data
      const ok = await deps.catalog.associate(ids, projectId, source && folder ? { id: source, folder } : undefined)
      return c.json({ ok })
    })
    .post('/assets/favorite', async (c) => {
      const body = FavoriteBody.safeParse(await c.req.json().catch(() => null))
      if (!body.success) return c.json({ error: copyOf(appCopy).needIds }, 400)
      deps.library.collections.favorite(body.data.ids, body.data.favorite)
      return c.json({ ok: true })
    })
    .post('/assets/existing', async (c) => {
      const body = IdsBody.safeParse(await c.req.json().catch(() => null))
      if (!body.success) return c.json({ error: copyOf(appCopy).needIds }, 400)
      return c.json({ ids: deps.library.existing(body.data.ids) }, 200, NO_CACHE)
    })
    .post('/assets/delete-plan', async (c) => {
      const body = IdsBody.safeParse(await c.req.json().catch(() => null))
      if (!body.success) return c.json({ error: copyOf(appCopy).needIds }, 400)
      return c.json(await deps.catalog.deletePlan(body.data.ids), 200, NO_CACHE)
    })
    .post('/assets/delete', async (c) => {
      const body = IdsBody.safeParse(await c.req.json().catch(() => null))
      if (!body.success) return c.json({ error: copyOf(appCopy).needIds }, 400)
      return c.json(await deps.catalog.removeMany(body.data.ids))
    })
    .post('/collections', async (c) => {
      const body = NameBody.safeParse(await c.req.json().catch(() => null))
      if (!body.success) return c.json({ error: copyOf(appCopy).needJsonObject }, 400)
      return c.json(deps.library.collections.create(body.data.name))
    })
    .post('/collections/assign', async (c) => {
      const body = AssignBody.safeParse(await c.req.json().catch(() => null))
      if (!body.success) return c.json({ error: copyOf(appCopy).needIds }, 400)
      return c.json(deps.library.collections.assign(body.data))
    })
    .patch('/collections/:id', async (c) => {
      const body = NameBody.safeParse(await c.req.json().catch(() => null))
      if (!body.success) return c.json({ error: copyOf(appCopy).needJsonObject }, 400)
      return c.json(deps.library.collections.rename(c.req.param('id'), body.data.name))
    })
    .delete('/collections/:id', (c) => {
      deps.library.collections.remove(c.req.param('id'))
      return c.json({ ok: true })
    })
    .post('/assets/briefs', async (c) => {
      const body = AssetBriefsRequest.safeParse(await c.req.json().catch(() => null))
      if (!body.success) return c.json({ error: copyOf(appCopy).needIds }, 400)
      return c.json(await deps.catalog.briefs(body.data.ids), 200, NO_CACHE)
    })
    .post('/assets/uses', async (c) => {
      const body = AssetBriefsRequest.safeParse(await c.req.json().catch(() => null))
      if (!body.success || !deps.uses) return c.json({ error: copyOf(appCopy).needIds }, 400)
      return c.json(await deps.uses.view(body.data.ids), 200, NO_CACHE)
    })
    .get('/assets/:id/card', async (c) => {
      const scope = peerScopeOf(callerDevice(c))
      if (scope && !deps.uploads.ownsAsset(scope, c.req.param('id')))
        return c.json({ card: null } satisfies AssetCardResponse, 200, NO_CACHE)
      const detail = await deps.catalog.detail(c.req.param('id'))
      const language = parseLanguage(c.req.query('lang'))
      const project = projectParam(c.req.query('project'))
      const build = () => (detail ? assetCard(detail, project) : null)
      const body: AssetCardResponse = {
        card: language ? withAgentLanguage(language, build) : build(),
        ...(detail && project && !c.req.header(PLUGIN_DEVICE_HEADER) ? { paths: projectPaths(detail, project) } : {}),
      }
      return c.json(body, 200, NO_CACHE)
    })
    .get('/assets/:id', async (c) => c.json(await deps.catalog.detailResponse(c.req.param('id')), 200, NO_CACHE))
    .get('/assets/:id/words', async (c) => {
      if (!c.req.header(PLUGIN_CALLER_HEADER)) return c.json({ error: PLUGINS_ONLY() }, 403)
      return c.json((await deps.cachedWords?.(c.req.param('id'))) ?? [], 200, NO_CACHE)
    })
    .get('/assets/by-hash/:hash/content', async (c) => {
      if (!c.req.header(PLUGIN_CALLER_HEADER)) return c.json({ error: PLUGINS_ONLY() }, 403)
      return c.json(await deps.catalog.contentByHash(c.req.param('hash')), 200, NO_CACHE)
    })
    .get('/assets/:id/content', async (c) => {
      if (!c.req.header(PLUGIN_CALLER_HEADER)) return c.json({ error: PLUGINS_ONLY() }, 403)
      return c.json(
        await deps.catalog.content(
          c.req.param('id'),
          c.req.header(PLUGIN_CALLER_HEADER) === EDITOR_PLUGIN_ID && c.req.query('preserve') === '1',
        ),
        200,
        NO_CACHE,
      )
    })
    .post('/assets/:id/add-to-project', async (c) => {
      const body = await jsonBody(c)
      const projectId = projectParam(typeof body?.projectId === 'string' ? body.projectId : undefined)
      if (!projectId) return c.json({ ok: false, error: copyOf(appCopy).needProject } satisfies AddProjectAssetResponse)
      if (!deps.host) return c.json({ ok: false, error: NOT_IN_HOST_ADD() })
      const conflict = conflictOf(body?.conflict)
      const request = {
        assetId: c.req.param('id'),
        ...(typeof body?.path === 'string' ? { path: body.path } : {}),
        ...(conflict ? { conflict } : {}),
      }
      const answer = await askEditor(deps.host, projectId, PROJECT_ASSETS_API.add, request, parseAdded)
      if (answer.ok && !answer.pulled) followPull(deps, projectId, request.assetId, answer.path)
      return c.json(answer)
    })
    .post('/assets/:id/remove-from-project', async (c) => {
      const body = await jsonBody(c)
      const projectId = projectParam(typeof body?.projectId === 'string' ? body.projectId : undefined)
      if (!projectId || typeof body?.path !== 'string')
        return c.json({ ok: false, error: copyOf(appCopy).needProject } satisfies RemoveProjectAssetResponse)
      if (!deps.host) return c.json({ ok: false, error: NOT_IN_HOST_ADD() })
      const request = { assetId: c.req.param('id'), path: body.path }
      return c.json(await askEditor(deps.host, projectId, PROJECT_ASSETS_API.remove, request, parseRemoved))
    })
    .get('/project-uses', async (c) => {
      const projectId = projectParam(c.req.query('project'))
      if (!projectId || !deps.uses) return c.json({ error: copyOf(appCopy).needProject }, 400)
      return c.json(await deps.uses.inProject(projectId, deps.library.notReferencedBy(projectId)), 200, NO_CACHE)
    })
    .get('/asset-places', async (c) => {
      const projectId = projectParam(c.req.query('project'))
      if (!projectId) return c.json({ error: copyOf(appCopy).needProject }, 400)
      if (!deps.host)
        return c.json(
          {
            places: [],
            current: null,
            taken: [],
            error: NOT_IN_HOST_ADD(),
            sameDisk: null,
          } satisfies AssetPlacesAnswer,
          200,
          NO_CACHE,
        )
      return c.json(await askPlaces(deps.host, projectId, deps.gate.root), 200, NO_CACHE)
    })
    .get('/folder-assets', async (c) => {
      const folder = c.req.query('folder') ?? ''
      if (!folder) return c.json({ assets: [] }, 200, NO_CACHE)
      return c.json({ assets: await deps.catalog.inFolder(folder, c.req.query('source')) }, 200, NO_CACHE)
    })
    .get('/refs', (c) => {
      const projectId = projectParam(c.req.query('project'))
      const refs = projectId ? deps.library.refsOfProject(projectId) : []
      return c.json({ version: deps.catalog.version(), refs } satisfies ProjectRefs, 200, NO_CACHE)
    })
    .put('/refs', async (c) => {
      const projectId = projectParam(c.req.header(PLUGIN_PROJECT_HEADER))
      if (!c.req.header(PLUGIN_CALLER_HEADER) || !projectId) return c.json({ error: PLUGINS_ONLY() }, 403)
      const body = AssetRefsRequest.safeParse(await c.req.json().catch(() => null))
      if (!body.success) return c.json({ error: copyOf(appCopy).badRef }, 400)
      return c.json(await deps.catalog.registerRefs(projectId, body.data.refs))
    })
    .post('/renders', async (c) => {
      const projectId = projectParam(c.req.header(PLUGIN_PROJECT_HEADER))
      if (!c.req.header(PLUGIN_CALLER_HEADER) || !projectId) return c.json({ error: PLUGINS_ONLY() }, 403)
      const request = StoreRenderRequest.safeParse(await c.req.json().catch(() => null))
      if (!request.success) {
        return c.json({ ok: false, reason: 'failed', error: copyOf(appCopy).badRender } satisfies StoreRenderResponse)
      }
      if (!deps.storeRender)
        return c.json({
          ok: false,
          reason: 'failed',
          error: copyOf(appCopy).libraryNotReady,
        } satisfies StoreRenderResponse)
      return c.json(await deps.storeRender(projectId, request.data))
    })
    .post('/made', async (c) => {
      const projectId = projectParam(c.req.header(PLUGIN_PROJECT_HEADER))
      if (!c.req.header(PLUGIN_CALLER_HEADER) || !projectId) return c.json({ error: PLUGINS_ONLY() }, 403)
      const request = StoreMadeRequest.safeParse(await c.req.json().catch(() => null))
      if (!request.success) return c.json({ error: copyOf(appCopy).badMade }, 400)
      if (!deps.storeMade) return c.json({ error: copyOf(appCopy).libraryNotReady }, 503)
      return c.json(await deps.storeMade(projectId, request.data))
    })
    .post('/project-delete', async (c) => {
      if (!deps.hosted || !c.req.header(PROJECT_DELETE_HEADER) || !deps.deleteProject)
        return c.json({ error: projectDeleteOnly() }, 403)
      const request = ProjectDeleteRequest.safeParse(await c.req.json().catch(() => null))
      if (!request.success) return c.json({ error: copyOf(appCopy).needDeleteAction }, 400)
      const report = await deps.deleteProject(request.data)
      if (request.data.action === 'apply' && !report.blocked) deps.onProjectRemoved?.()
      return c.json(report, 200, NO_CACHE)
    })
    .post('/host-events', async (c) => {
      if (!deps.hosted) return c.json({ error: copyOf(appCopy).noEventsStandalone }, 404)
      const event = HostEvent.safeParse(await c.req.json().catch(() => null))
      if (!event.success) return c.json({ error: copyOf(appCopy).badEvent }, 400)
      if (event.data.type === LANGUAGE_CHANGED_EVENT) {
        setAmbientLanguage(event.data.language)
        deps.library.sourceChanged()
      }
      if (event.data.type === TURN_STOPPED_EVENT) deps.onTurnStopped?.(event.data.threadId)
      if (event.data.type === PROJECT_REMOVED_EVENT) {
        deps.library.dropProjectRefs(event.data.projectId)
        deps.onProjectRemoved?.()
      }
      return c.json({ ok: true })
    })
    .patch('/assets/:id', async (c) => {
      const body = await jsonBody(c)
      if (!body) return c.json({ ok: false, error: copyOf(appCopy).needNameOrKind })
      return c.json(await deps.catalog.edit(c.req.param('id'), { name: body.name, kind: body.kind }))
    })
    .delete('/assets/:id', async (c) => c.json(await deps.catalog.remove(c.req.param('id'))))
    .post('/assets/:id/retry', (c) => {
      const record = deps.library.get(c.req.param('id'))
      if (!record) return c.json({ error: copyOf(appCopy).noSuchAsset }, 404)
      deps.derived.retry(record)
      return c.json({ ok: true })
    })
    .get('/assets/:id/waveform', async (c) => {
      const record = deps.library.get(c.req.param('id'))
      const peaks = record ? await deps.derived.waveform(record) : null
      return c.json({ peaks }, 200, NO_CACHE)
    })
    .get('/upload-batches', async (c) => {
      const device = callerDevice(c)
      const body: UploadBatchesResponse = { device, batches: await deps.uploads.batches(peerScopeOf(device)) }
      return c.json(body, 200, NO_CACHE)
    })
    .post('/upload-batches', async (c) => {
      const body = await jsonBody(c)
      if (!body) return c.json({ ok: false, error: copyOf(appCopy).needFileNameSize })
      return c.json(await deps.uploads.createBatch(body as unknown as CreateUploadBatchBody, callerDevice(c)))
    })
    .post('/upload-batches/clear', async (c) => {
      if (peerScopeOf(callerDevice(c))) return c.json({ error: copyOf(appCopy).noSuchUpload }, 404)
      await deps.uploads.clearFinished()
      return c.json({ ok: true })
    })
    .use('/upload-batches/:id/*', async (c, next) => {
      const scope = peerScopeOf(callerDevice(c))
      if (scope && !deps.uploads.ownsBatch(scope, c.req.param('id') ?? ''))
        return c.json({ error: copyOf(appCopy).noSuchUpload }, 404)
      await next()
    })
    .use('/uploads/:id/*', async (c, next) => {
      const scope = peerScopeOf(callerDevice(c))
      if (scope && !deps.uploads.ownsItem(scope, c.req.param('id') ?? ''))
        return c.json({ error: copyOf(appCopy).noSuchUpload }, 404)
      await next()
    })
    .use('/uploads/:id', async (c, next) => {
      const scope = peerScopeOf(callerDevice(c))
      if (scope && !deps.uploads.ownsItem(scope, c.req.param('id') ?? ''))
        return c.json({ error: copyOf(appCopy).noSuchUpload }, 404)
      await next()
    })
    .get('/upload-batches/:id/items', async (c) => {
      const cursor = Math.max(0, Number(c.req.query('cursor') ?? 0) || 0)
      const limit = Math.min(500, Math.max(1, Number(c.req.query('limit') ?? 200) || 200))
      return c.json(await deps.uploads.items(c.req.param('id'), cursor, limit), 200, NO_CACHE)
    })
    .post('/upload-batches/:id/items', async (c) => {
      const body = await jsonBody(c)
      return c.json(await deps.uploads.addToBatch(c.req.param('id'), (body?.items ?? []) as UploadItemInput[]))
    })
    .post('/upload-batches/:id/claim', async (c) => {
      const body = await jsonBody(c)
      return c.json(
        await deps.uploads.claim(c.req.param('id'), (body?.items ?? []) as UploadItemInput[], callerDevice(c)),
      )
    })
    .post('/upload-batches/:id/:action{pause|resume|cancel|retry}', async (c) => {
      const ok = await deps.uploads.batchAction(c.req.param('id'), c.req.param('action') as BatchAction)
      return c.json({ ok })
    })
    .get('/uploads/:id', async (c) => {
      const session = await deps.uploads.session(c.req.param('id'))
      return c.json({ session }, 200, NO_CACHE)
    })
    .post('/uploads/:id/:action{pause|resume|retry|restart}', async (c) => {
      const action = c.req.param('action') as ItemAction
      const changed = action === 'restart' ? await jsonBody(c) : null
      const session = await deps.uploads.itemAction(c.req.param('id'), action, changed)
      return c.json({ session })
    })
    .post('/uploads/:id/precheck', async (c) => {
      const body = await jsonBody(c)
      return c.json({ session: await deps.uploads.precheck(c.req.param('id'), body?.sha256) })
    })
    .delete('/upload-batches/:id/items/:item', async (c) => {
      const scope = peerScopeOf(callerDevice(c))
      const item = c.req.param('item')
      if (scope && !deps.uploads.ownsItem(scope, item)) return c.json({ error: copyOf(appCopy).noSuchUpload }, 404)
      const cancelled = await deps.uploads.cancel(item, c.req.param('id'))
      return c.json({ ok: true, cancelled })
    })
    .get('/home', (c) => c.json({ home: deps.home ?? homedir() }))
    .get('/browse', async (c) =>
      c.json(await browseDirectory(c.req.query('path') ?? '~', deps.home, c.req.raw.signal), 200, NO_CACHE),
    )
    .post('/imports', async (c) => {
      const body = await jsonBody(c)
      if (!body || typeof body.dir !== 'string') return c.json({ ok: false, error: copyOf(appCopy).needDir })
      const target = expandHome(body.dir, deps.home)
      const projectId = typeof body.projectId === 'string' ? projectParam(body.projectId) : null
      const selected = z.array(z.string().min(1)).min(1).max(LIST_LIMIT).optional().safeParse(body.selected)
      if (!selected.success) return c.json({ ok: false, error: copyOf(appCopy).needDir })
      return c.json(
        await deps.imports.start(target, projectId, { confirmed: body.confirmed === true, selected: selected.data }),
      )
    })
    .get('/imports/current', (c) => c.json({ job: deps.imports.current() }, 200, NO_CACHE))
    .post('/imports/current/cancel', (c) => {
      deps.imports.cancel()
      return c.json({ ok: true })
    })
    .post('/imports/current/seen', async (c) => {
      const body = await jsonBody(c)
      return c.json({ ok: typeof body?.id === 'string' && deps.imports.markSeen(body.id) })
    })
}
