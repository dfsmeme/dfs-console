import {
  AddProjectAssetRequest,
  type AddProjectAssetResponse,
  type AssetBrief,
  type AssetPlacesResponse,
  copyOf,
  RemoveProjectAssetRequest,
  type RemoveProjectAssetResponse,
  TURN_THREAD_HEADER,
} from '@dfs/contracts'
import { Hono } from 'hono'
import type { ProjectAssetsState } from '../shared/api.ts'
import { assetRoutesCopy } from './copy/asset-routes.ts'
import { projectAssetRemoveCopy } from './copy/project-asset-remove.ts'
import { BAD_PATH } from './project-assets.ts'

export interface ProjectAssetsApi {
  state: () => ProjectAssetsState
  refresh: (options?: { force?: boolean }) => Promise<ProjectAssetsState>
  add: (
    request: AddProjectAssetRequest,
    options: { wait?: boolean; threadId?: string | null },
  ) => Promise<AddProjectAssetResponse>
  remove: (request: RemoveProjectAssetRequest) => Promise<RemoveProjectAssetResponse>
  places: () => AssetPlacesResponse
  brief: (id: string) => Promise<{ asset: AssetBrief | null; error: string | null }>
}

const NOT_OPENED = (): string => copyOf(assetRoutesCopy).cantOpen
const NO_STORE = { 'Cache-Control': 'no-store' }

export function assetRoutes(get: () => ProjectAssetsApi | null) {
  return new Hono()
    .get('/project-assets', async (c) => {
      const assets = get()
      if (!assets) return c.json({ error: NOT_OPENED() }, 404)
      return c.json(await assets.refresh({ force: true }), 200, NO_STORE)
    })
    .get('/project-assets/places', (c) => {
      const assets = get()
      if (!assets) return c.json({ error: NOT_OPENED() }, 404)
      return c.json(assets.places(), 200, NO_STORE)
    })
    .post('/project-assets', async (c) => {
      const assets = get()
      if (!assets) return c.json({ ok: false, error: NOT_OPENED() } satisfies AddProjectAssetResponse)
      const request = AddProjectAssetRequest.safeParse(await c.req.json().catch(() => null))
      if (!request.success) {
        return c.json({
          ok: false,
          error: copyOf(assetRoutesCopy).needId(BAD_PATH()),
        } satisfies AddProjectAssetResponse)
      }
      const wait = c.req.query('wait') === '1'
      const threadId = c.req.header(TURN_THREAD_HEADER) ?? null
      return c.json(await assets.add(request.data, { wait, threadId }), 200, NO_STORE)
    })
    .post('/project-assets/remove', async (c) => {
      const assets = get()
      if (!assets) return c.json({ ok: false, error: NOT_OPENED() } satisfies RemoveProjectAssetResponse)
      const request = RemoveProjectAssetRequest.safeParse(await c.req.json().catch(() => null))
      if (!request.success) {
        return c.json({
          ok: false,
          error: copyOf(projectAssetRemoveCopy).onlyReferences,
        } satisfies RemoveProjectAssetResponse)
      }
      return c.json(await assets.remove(request.data), 200, NO_STORE)
    })
    .get('/library/:id', async (c) => {
      const assets = get()
      if (!assets) return c.json({ error: NOT_OPENED() }, 404)
      return c.json(await assets.brief(c.req.param('id')), 200, NO_STORE)
    })
}
