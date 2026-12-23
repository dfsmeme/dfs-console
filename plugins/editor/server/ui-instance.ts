import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { copyOf, type EngineProject, engineProjectSlug, HYPERFRAMES_ENTRY, SANDBOX_GRANT_HEADER } from '@dfs/contracts'
import { builtPluginPage, pluginDevEnabled } from '@dfs/contracts/plugin-page'
import { loopbackHeaders } from '@dfs/plugin-server/auth'
import { EventSockets, routeUpgrade } from '@dfs/plugin-server/event-socket'
import { EventHub } from '@dfs/plugin-server/events'
import { isUnder, linkedPackageDir, storeRootOf, viteAllowList } from '@dfs/plugin-server/routing'
import { getRequestListener } from '@hono/node-server'
import { Hono } from 'hono'
import type {
  ElementsResponse,
  HyperframesResponse,
  InstallStatus,
  LocateResponse,
  MediaTagsResponse,
  SandboxPassResponse,
  ServerEvent,
  StillFailure,
} from '../shared/api.ts'
import { RENDER_OUT_PATH } from '../shared/renders.ts'
import { mediaRoutes } from './app.ts'
import { assetRoutes } from './asset-routes.ts'
import { climbViewRoutes } from './climb/view.ts'
import { uiInstanceCopy } from './copy/ui-instance.ts'
import { editRoutes } from './edit/routes.ts'
import { type EffectSite, type EffectSites, effectSiteName } from './effect-sites.ts'
import { effectRoutes } from './effects.ts'
import { locateLine } from './film-check.ts'
import { frameDependencies } from './frame-dependencies.ts'
import { type FrameMedia, frameStaticBase, frameStaticPath, openFrameMedia } from './frame-media.ts'
import { HOST_PAGE_POLICY } from './frame-page.ts'
import { sandboxBase, sandboxSlugBase } from './frame-site.ts'
import { hyperframesInfo } from './hyperframes.ts'
import { locateHyperframesElements, parseElementsRequest } from './hyperframes-elements.ts'
import { filmMediaTags } from './hyperframes-media-tags.ts'
import { FrameStills } from './hyperframes-stills.ts'
import { jianyingRoutes } from './jianying/routes.ts'
import { parseCheckRequest } from './local-cache.ts'
import { panelRoutes } from './panels.ts'
import { cacheDirFor } from './project.ts'
import type { ProjectInstance, ServerContext } from './remotion-instance.ts'
import { renderRoutes, serveRenderOut } from './renders/routes.ts'
import { grantOf, type SandboxPasses } from './sandbox.ts'
import { type Watching, watchFrameFiles } from './watch.ts'

const FRAME_DEBOUNCE_MS = 150
const NO_GRANT = (): string => copyOf(uiInstanceCopy).needSession
const LOCATE_LIMIT = 20
const EFFECT_WATCH_LIMIT = 4

export interface UiInstance extends ProjectInstance {
  watchProject(project: EngineProject | null): void
  frameMedia(slug: string): FrameMedia | null
}

export interface UiOptions {
  base: string
  pluginBase: string
  passes: SandboxPasses
  install: () => InstallStatus | null
  find: (slug: string) => EngineProject | null
  effects?: EffectSites | null
}

interface Site {
  root: string
  project: EngineProject
  effect: EffectSite | null
}

export async function openUi(context: ServerContext, options: UiOptions): Promise<UiInstance> {
  const { repoDir, editorDir, auth, settings, engines, renders, panels } = context
  const { base, pluginBase, passes, find, effects } = options
  const events = new EventHub()
  const watching = new Map<string, Watching>()
  const media = new Map<string, FrameMedia>()
  const missing: HyperframesResponse = { ok: false, message: copyOf(uiInstanceCopy).noProject }
  const stills = new FrameStills(cacheDirFor(repoDir))
  const versions = new Map<string, number>()
  const effectWatching = new Map<string, Watching>()

  const siteOf = async (slug: string, fresh = false): Promise<Site | string> => {
    const project = find(slug)
    if (project) return { root: repoDir, project, effect: null }
    if (!effects) return missing.message
    const effect = (!fresh && effects.site(slug)) || (await effects.open(slug))
    if (typeof effect === 'string') return effect
    watchEffect(effect)
    return { root: effect.root, project: effect.project, effect }
  }

  function watchEffect(site: EffectSite) {
    const known = effectWatching.get(site.slug)
    if (known) {
      effectWatching.delete(site.slug)
      effectWatching.set(site.slug, known)
      return
    }
    const { dir } = site.project
    effectWatching.set(
      site.slug,
      watchFrameFiles({
        dir: path.join(site.root, dir),
        debounceMs: FRAME_DEBOUNCE_MS,
        onChange: (files) => {
          versions.set(site.slug, (versions.get(site.slug) ?? 0) + 1)
          events.publish({ type: 'hyperframes', dir, files })
        },
      }),
    )
    for (const [slug, watcher] of effectWatching) {
      if (effectWatching.size <= EFFECT_WATCH_LIMIT) break
      watcher.close()
      effectWatching.delete(slug)
    }
  }

  const app = new Hono().basePath('/api')
  app.get('/health', (c) => c.json({ ok: true, name: 'editor' }))
  app.get('/settings', (c) => c.json(settings.current))
  app.get('/engines', (c) => c.json(engines()))
  app.get('/hyperframes/:slug', async (c) => {
    const site = await siteOf(c.req.param('slug'), true)
    const body: HyperframesResponse =
      typeof site === 'string' ? { ok: false, message: site } : { ok: true, project: await siteInfo(site) }
    return c.json(body, 200, { 'Cache-Control': 'no-store' })
  })
  app.post('/hyperframes/:slug/pass', async (c) => {
    const slug = c.req.param('slug')
    const site = await siteOf(slug)
    if (typeof site === 'string') return c.json({ error: site }, 404)
    const given = (await c.req.json().catch(() => null)) as { pass?: unknown } | null
    const grant = grantOf(auth.mode === 'hosted', c.req.header(SANDBOX_GRANT_HEADER))
    if (!grant) return c.json({ error: NO_GRANT() }, 403)
    const issued = passes.issue(given?.pass, grant)
    const body: SandboxPassResponse = {
      ...issued,
      path: `${site.effect ? sandboxSlugBase(pluginBase, grant, issued.pass, slug) : sandboxBase(pluginBase, grant, issued.pass, site.project.dir)}${HYPERFRAMES_ENTRY}`,
    }
    return c.json(body)
  })
  app.post('/hyperframes/:slug/locate', async (c) => {
    const site = await siteOf(c.req.param('slug'))
    const body = (await c.req.json().catch(() => null)) as { lines?: unknown } | null
    if (typeof site === 'string' || !Array.isArray(body?.lines))
      return c.json({ error: copyOf(uiInstanceCopy).badFormat }, 400)
    const lines = body.lines.filter((line): line is string => typeof line === 'string').slice(0, LOCATE_LIMIT)
    const found: LocateResponse = await locateLine(path.join(site.root, site.project.dir), site.project.engine, lines)
    return c.json(found)
  })
  app.post('/hyperframes/:slug/elements', async (c) => {
    const site = await siteOf(c.req.param('slug'))
    const refs = parseElementsRequest(await c.req.json().catch(() => null))
    if (typeof site === 'string' || !refs) return c.json({ error: copyOf(uiInstanceCopy).badFormat }, 400)
    const body: ElementsResponse = { at: await locateHyperframesElements(site.root, site.project, refs) }
    return c.json(body, 200, { 'Cache-Control': 'no-store' })
  })
  app.get('/hyperframes/:slug/media-tags', async (c) => {
    const site = await siteOf(c.req.param('slug'))
    if (typeof site === 'string') return c.json({ error: site }, 404)
    const body: MediaTagsResponse = { tags: await filmMediaTags(site.root, site.project) }
    return c.json(body, 200, { 'Cache-Control': 'no-store' })
  })
  app.route(
    '/hyperframes/:slug/edit',
    editRoutes((slug) => (find(slug)?.engine === 'web' ? context.edit : null)),
  )
  app.route(
    '/hyperframes/:slug',
    mediaRoutes((c) => media.get(c.req.param('slug') ?? '')?.media ?? null),
  )
  app.get('/hyperframes/:slug/still', async (c) => {
    const slug = c.req.param('slug')
    const site = await siteOf(slug)
    const seconds = Number(c.req.query('seconds'))
    if (typeof site === 'string' || !Number.isFinite(seconds) || seconds < 0)
      return c.json({ error: copyOf(uiInstanceCopy).badFormat }, 400)
    const result = await stills.still(
      site.project.engine,
      path.join(site.root, site.project.dir),
      seconds,
      String(versions.get(slug) ?? 0),
    )
    if (!result.ok)
      return c.json({ ok: false, error: result.error } satisfies StillFailure, 200, { 'Cache-Control': 'no-store' })
    return c.body(new Uint8Array(result.png), 200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' })
  })
  app.post('/hyperframes/:slug/local-cache/check', async (c) => {
    const frame = media.get(c.req.param('slug'))
    if (!frame) return c.json({ error: missing.message }, 404)
    const request = parseCheckRequest(await c.req.json().catch(() => null))
    if (!request) return c.json({ error: copyOf(uiInstanceCopy).badPaths }, 400)
    return c.json(await frame.check(request.paths), 200, { 'Cache-Control': 'no-store' })
  })
  app.route(
    '/renders',
    renderRoutes(() => renders.api),
  )
  app.route('/jianying', jianyingRoutes(context.jianying))
  app.route('/panels', panelRoutes(panels))
  app.route('/effects', effectRoutes(context.hostClient))
  app.route('/climbs', climbViewRoutes(context.climbs))
  app.route(
    '/',
    assetRoutes(() => context.assets),
  )
  const handleApi = getRequestListener(app.fetch)

  const siteInfo = async (site: Site) => {
    const info = await hyperframesInfo(site.root, site.project)
    const { effect } = site
    if (!effect) {
      info.dependencies = frameDependencies(repoDir, site.project.dir, engines().revision, info.issues)
      return info
    }
    return {
      ...info,
      name: effectSiteName(effect),
      effect: { id: effect.id, draft: effect.draft, name: effect.name, version: effect.version },
    }
  }

  const snapshot = (): ServerEvent[] => {
    const status = options.install()
    return [
      ...(status ? [{ type: 'install' as const, status }] : []),
      { type: 'engines', state: engines() },
      { type: 'settings', settings: settings.current },
      { type: 'renders', state: renders.manager.state() },
      { type: 'assets', state: context.assets.state() },
      ...[...media.values()].flatMap((frame) => frame.snapshot()),
    ]
  }
  const eventSockets = new EventSockets({ events, snapshot })
  const stopSettings = settings.onChange((next) => events.publish({ type: 'settings', settings: next }))

  const hmrGate = createServer()
  const cacheDir = path.join(cacheDirFor(repoDir), 'vite-ui')
  const dev = pluginDevEnabled(auth.mode, process.env)
  const vite = dev
    ? await (await import('vite')).createServer({
        configFile: path.join(editorDir, 'vite.config.ts'),
        base,
        appType: 'spa',
        cacheDir,
        server: {
          middlewareMode: true,
          hmr: { overlay: false },
          ws: { server: hmrGate },
          fs: {
            allow: viteAllowList([
              editorDir,
              storeRootOf(editorDir),
              linkedPackageDir(editorDir, '@dfs/contracts'),
              linkedPackageDir(editorDir, '@dfs/ui'),
              cacheDir,
            ]),
          },
        },
      })
    : null
  const page = getRequestListener(
    builtPluginPage(base, 'editor', (file) => readFile(path.join(editorDir, 'dist', file))),
  )

  function watchProject(project: EngineProject | null) {
    const wanted = new Map(
      project && project.engine !== 'remotion' ? [[engineProjectSlug(project.dir), project] as const] : [],
    )
    for (const [slug, watcher] of watching) {
      if (wanted.has(slug)) continue
      watcher.close()
      watching.delete(slug)
      void media.get(slug)?.close()
      media.delete(slug)
    }
    for (const [slug, project] of wanted) {
      const { dir } = project
      if (watching.has(slug)) continue
      const frame = openFrameMedia({
        findPreview: context.findPreview,
        repoDir,
        project,
        settings,
        loopback: {
          origin: `http://${context.host}:${context.port}`,
          base: frameStaticBase(base, slug),
          headers: loopbackHeaders(auth),
        },
        publish: (event) => events.publish(event),
      })
      media.set(slug, frame)
      watching.set(
        slug,
        watchFrameFiles({
          dir: path.join(repoDir, dir),
          debounceMs: FRAME_DEBOUNCE_MS,
          onChange: (files) => {
            versions.set(slug, (versions.get(slug) ?? 0) + 1)
            frame.noteChanged(files)
            events.publish({ type: 'hyperframes', dir, files })
            renders.manager.noteSourceChange()
          },
        }),
      )
    }
  }

  return {
    handle: (req, res, inner) => {
      if (isUnder(inner, RENDER_OUT_PATH)) {
        serveRenderOut(req, res, inner, renders.manager).catch((error: Error) => {
          if (!res.headersSent) res.writeHead(500).end(error.message)
          else res.destroy()
        })
        return
      }
      const slug = inner.split('/')[1] ?? ''
      const frame = media.get(slug)
      const file = frame ? frameStaticPath(inner, slug) : null
      if (frame && file) {
        frame.serve(req, res, file.rawPath, file.query, {}, file.original, file.repo).catch((error: Error) => {
          if (!res.headersSent) res.writeHead(500).end(error.message)
          else res.destroy()
        })
        return
      }
      if (!isUnder(inner, 'api')) {
        res.setHeader('Content-Security-Policy', HOST_PAGE_POLICY)
        return vite ? vite.middlewares(req, res) : page(req, res)
      }
      req.url = inner
      handleApi(req, res)
    },
    upgrade: (req, socket, head) =>
      routeUpgrade(req, socket, head, {
        auth,
        base,
        events: eventSockets,
        hmr: (hmrReq, hmrSocket, hmrHead) => {
          if (vite) hmrGate.emit('upgrade', hmrReq, hmrSocket, hmrHead)
          else hmrSocket.destroy()
        },
      }),
    publish: (event) => events.publish(event),
    watchProject,
    frameMedia: (slug) => media.get(slug) ?? null,
    close: async () => {
      stopSettings()
      eventSockets.close()
      for (const watcher of watching.values()) watcher.close()
      for (const watcher of effectWatching.values()) watcher.close()
      await Promise.all([...media.values()].map((frame) => frame.close()))
      await vite?.close().catch(() => {})
    },
  }
}
