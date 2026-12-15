import { copyOf, HostEvent, LANGUAGE_CHANGED_EVENT, setAmbientLanguage } from '@dfs/contracts'
import { agentLanguageMiddleware } from '@dfs/plugin-server/agent-language'
import { isRemoteRequest } from '@dfs/plugin-server/routing'
import { type Context, Hono } from 'hono'
import {
  type EditorSettings,
  type MediaInfo,
  type MediaRoot,
  PEAKS_PER_SECOND,
  type ProjectResponse,
  type StillFailure,
} from '../shared/api.ts'
import type { LocalCacheCheckResponse } from '../shared/local-cache.ts'
import { assetRoutes, type ProjectAssetsApi } from './asset-routes.ts'
import { type ClimbViews, climbViewRoutes } from './climb/view.ts'
import { appCopy } from './copy/app.ts'
import { effectRoutes } from './effects.ts'
import type { HostClient } from './host-client.ts'
import type { Installer } from './install.ts'
import { parseCheckRequest } from './local-cache.ts'
import { type PanelsSource, panelRoutes, storyboardPanels } from './panels.ts'
import { type RendersApi, renderRoutes } from './renders/routes.ts'
import { parseThumbnailQuery, type ThumbnailQuery } from './thumbnails.ts'
import type { DerivedResult } from './waveform.ts'

export type MediaResult = DerivedResult | { ok: false; status: 400; error: string }

export type MediaInfoResult = { ok: true; info: MediaInfo } | { ok: false; status: 400 | 404; error: string }

export interface MediaApi {
  videoVersions?: () => Promise<Record<string, string>>
  waveform: (path: string, root: MediaRoot) => Promise<MediaResult>
  thumbnails: (path: string, query: ThumbnailQuery) => Promise<MediaResult>
  info: (path: string, root: MediaRoot) => Promise<MediaInfoResult>
}

function mediaTarget(path: string | undefined, repo: string | undefined): { path: string; root: MediaRoot } | null {
  if (path) return { path, root: 'public' }
  return repo ? { path: repo, root: 'repo' } : null
}

export type StillResult = { ok: true; jpeg: Uint8Array; width: number; height: number } | { ok: false; error: string }

export interface StillApi {
  still: (compositionId: string, frame: number) => Promise<StillResult>
  warm: () => void
}

export interface SettingsApi {
  current: () => EditorSettings
  replace?: (raw: unknown) => EditorSettings
}

export interface AppDeps {
  project: () => ProjectResponse
  settings?: SettingsApi
  installer: () => Installer | null
  media?: () => MediaApi | null
  stills?: () => StillApi | null
  localCache?: () => ((paths: string[]) => Promise<LocalCacheCheckResponse>) | null
  assets?: () => ProjectAssetsApi | null
  unreachableModules?: () => string[]
  renders?: () => RendersApi | null
  panels?: PanelsSource
  climbs?: ClimbViews | null
  host?: HostClient | null
}

const NO_PROJECT = (): string => copyOf(appCopy).cantOpenInstall
const NOT_OPENED = (): string => copyOf(appCopy).cantOpen
export const NO_STILLS = (): string => copyOf(appCopy).stillsNeedConsole
export const NO_SETTINGS_PUSH = (): string => copyOf(appCopy).defaultSettings

export const MISSING_HEADER = 'X-Editor-Missing'

function derivedResponse(c: Context, result: MediaResult, contentType: string, headers: Record<string, string> = {}) {
  if (!result.ok && result.status === 404)
    return c.body(null, 204, { [MISSING_HEADER]: '1', 'Cache-Control': 'no-cache' })
  if (!result.ok) return c.json({ error: result.error }, result.status)
  const common = { ETag: result.etag, 'Cache-Control': 'no-cache', ...headers }
  if (c.req.header('if-none-match') === result.etag) return c.body(null, 304, common)
  return c.body(new Uint8Array(result.body), 200, { ...common, 'Content-Type': contentType })
}

export function mediaRoutes(mediaOf: (c: Context) => MediaApi | null) {
  return new Hono()
    .get('/video-previews', async (c) => {
      const remote = isRemoteRequest(c.req.header())
      return c.json(remote ? ((await mediaOf(c)?.videoVersions?.()) ?? {}) : {}, 200, { 'Cache-Control': 'no-store' })
    })
    .get('/waveform', async (c) => {
      const media = mediaOf(c)
      if (!media) return c.json({ error: NOT_OPENED() }, 404)
      const target = mediaTarget(c.req.query('path'), c.req.query('repo'))
      if (!target) return c.json({ error: copyOf(appCopy).needPath }, 400)
      return derivedResponse(c, await media.waveform(target.path, target.root), 'application/octet-stream', {
        'X-Peaks-Per-Second': String(PEAKS_PER_SECOND),
      })
    })
    .get('/thumbnails', async (c) => {
      const media = mediaOf(c)
      if (!media) return c.json({ error: NOT_OPENED() }, 404)
      const params = new URL(c.req.url).searchParams
      const path = params.get('path')
      const query = parseThumbnailQuery(params)
      if (!path || !query) return c.json({ error: copyOf(appCopy).badRange }, 400)
      return derivedResponse(c, await media.thumbnails(path, query), 'image/jpeg')
    })
    .get('/media-info', async (c) => {
      const media = mediaOf(c)
      if (!media) return c.json({ error: NOT_OPENED() }, 404)
      const target = mediaTarget(c.req.query('path'), c.req.query('repo'))
      if (!target) return c.json({ error: copyOf(appCopy).needPath }, 400)
      const result = await media.info(target.path, target.root)
      if (!result.ok && result.status === 404)
        return c.body(null, 204, { [MISSING_HEADER]: '1', 'Cache-Control': 'no-store' })
      if (!result.ok) return c.json({ error: result.error }, result.status)
      return c.json(result.info, 200, { 'Cache-Control': 'no-store' })
    })
}

export function createApp(deps: AppDeps) {
  return new Hono()
    .basePath('/api')
    .use(agentLanguageMiddleware)
    .get('/health', (c) => c.json({ ok: true, name: 'editor' }))
    .post('/host-events', async (c) => {
      const event = HostEvent.safeParse(await c.req.json().catch(() => null))
      if (!event.success) return c.json({ error: 'bad event' }, 400)
      if (event.data.type === LANGUAGE_CHANGED_EVENT) setAmbientLanguage(event.data.language)
      return c.json({ ok: true })
    })
    .get('/project', (c) => c.json(deps.project()))
    .get('/hot/unreachable', (c) =>
      c.json({ paths: deps.unreachableModules?.() ?? [] }, 200, { 'Cache-Control': 'no-store' }),
    )
    .route(
      '/',
      assetRoutes(() => deps.assets?.() ?? null),
    )
    .get('/settings', (c) => {
      const settings = deps.settings
      return settings ? c.json(settings.current()) : c.json({ error: copyOf(appCopy).noSettings }, 404)
    })
    .put('/settings', async (c) => {
      const replace = deps.settings?.replace
      if (!replace) return c.json({ error: NO_SETTINGS_PUSH() }, 404)
      const body: unknown = await c.req.json().catch(() => undefined)
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        return c.json({ error: copyOf(appCopy).needObject }, 400)
      }
      return c.json(replace(body))
    })
    .get('/install', (c) => {
      const installer = deps.installer()
      return installer ? c.json(installer.status()) : c.json({ error: NO_PROJECT() }, 404)
    })
    .post('/install', (c) => {
      const installer = deps.installer()
      if (!installer) return c.json({ error: NO_PROJECT() }, 404)
      if (!installer.start()) return c.json({ error: copyOf(appCopy).installing, status: installer.status() }, 409)
      return c.json(installer.status(), 202)
    })
    .route(
      '/',
      mediaRoutes(() => deps.media?.() ?? null),
    )
    .route(
      '/renders',
      renderRoutes(() => deps.renders?.() ?? null),
    )
    .route('/panels', panelRoutes(deps.panels ?? storyboardPanels(null, async () => null)))
    .route('/effects', effectRoutes(deps.host ?? null))
    .route('/climbs', climbViewRoutes(deps.climbs ?? null))
    .get('/still', async (c) => {
      const stills = deps.stills?.()
      if (!stills) return c.json({ ok: false, error: NO_STILLS() } satisfies StillFailure)
      const compositionId = c.req.query('composition')
      const frame = Number(c.req.query('frame'))
      if (!compositionId || !Number.isInteger(frame) || frame < 0)
        return c.json({ error: copyOf(appCopy).badFrame }, 400)
      const result = await stills.still(compositionId, frame)
      if (!result.ok)
        return c.json({ ok: false, error: result.error } satisfies StillFailure, 200, { 'Cache-Control': 'no-store' })
      return c.body(new Uint8Array(result.jpeg), 200, {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'no-store',
        'X-Frame-Width': String(result.width),
        'X-Frame-Height': String(result.height),
      })
    })
    .post('/still/warm', (c) => {
      deps.stills?.()?.warm()
      return c.body(null, 202)
    })
    .post('/local-cache/check', async (c) => {
      const check = deps.localCache?.()
      if (!check) return c.json({ error: NOT_OPENED() }, 404)
      const request = parseCheckRequest(await c.req.json().catch(() => null))
      if (!request) return c.json({ error: copyOf(appCopy).badPaths }, 400)
      return c.json(await check(request.paths), 200, { 'Cache-Control': 'no-store' })
    })
}
