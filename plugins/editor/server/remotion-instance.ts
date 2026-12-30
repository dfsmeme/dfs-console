import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import type { Duplex } from 'node:stream'
import type { EngineProject } from '@dfs/contracts'
import { copyOf, listSeparator } from '@dfs/contracts'
import { builtPageHtml, missingPluginBuild, pluginDevEnabled } from '@dfs/contracts/plugin-page'
import { type AuthConfig, loopbackHeaders } from '@dfs/plugin-server/auth'
import { EventSockets, routeUpgrade } from '@dfs/plugin-server/event-socket'
import { EventHub } from '@dfs/plugin-server/events'
import { isUnder, linkedPackageDir, splitUrl, storeRootOf, viteAllowList } from '@dfs/plugin-server/routing'
import { getRequestListener } from '@hono/node-server'
import { createLogger, createServer as createViteServer, type Plugin } from 'vite'
import { bundleServiceWorker } from '../scripts/service-worker.ts'
import type { EnginesState, MediaRoot, ProjectAssetsState, ServerEvent } from '../shared/api.ts'
import { stateForPublicDir } from '../shared/asset-manifest.ts'
import { SERVICE_WORKER_PATH } from '../shared/local-cache.ts'
import { mediaKindOfPath } from '../shared/media-files.ts'
import { RENDER_OUT_PATH } from '../shared/renders.ts'
import editorConfig from '../vite.config.ts'
import { createApp, type MediaApi, type StillApi } from './app.ts'
import type { ProjectAssetsApi } from './asset-routes.ts'
import type { RemotionCapture } from './checks/remotion.ts'
import type { ClimbViews } from './climb/view.ts'
import { CompressionManager } from './compression/manager.ts'
import { requestVersion, sendPublicFile } from './compression/serve.ts'
import type { FindPreview } from './compression/video-previews.ts'
import { remotionInstanceCopy } from './copy/remotion-instance.ts'
import type { EditService } from './edit/service.ts'
import { describeFailure } from './frames/bundle-problems.ts'
import { FrameGrabber } from './frames/grabber.ts'
import type { HostClient } from './host-client.ts'
import { UnreachableModules } from './hot-graph.ts'
import { Installer } from './install.ts'
import type { JianyingExports } from './jianying/manager.ts'
import { checkStaticVersions, loopbackStaticProbe, serveServiceWorker } from './local-cache.ts'
import type { FrameTools } from './mcp.ts'
import { compressedStateOf, MediaInfoReader } from './media-info.ts'
import { JobQueue } from './media-jobs.ts'
import type { PanelsSource } from './panels.ts'
import { ffprobe } from './probe.ts'
import {
  cacheDirFor,
  dataDirFor,
  ORIGINAL_STATIC_PATH,
  packageHashOf,
  projectResponse,
  REPO_FILES_PATH,
  STATIC_PATH,
  viteCacheDirFor,
} from './project.ts'
import type { RenderManager } from './renders/manager.ts'
import { type RendersApi, serveRenderOut } from './renders/routes.ts'
import { describeRepo, detectPackageManager, installedVersion, missingDependencies } from './repo.ts'
import { compressionConfigOf, type EditorSettingsStore } from './settings.ts'
import { resolvePublicPath, sendFile, sendMissing, statPublicFile } from './static.ts'
import { ThumbnailMaker } from './thumbnails.ts'
import { projectTsc, TypeChecker } from './typecheck.ts'
import { type Watching, watchSources, watchTree } from './watch.ts'
import { waveformFor } from './waveform.ts'

const PUBLIC_DEBOUNCE_MS = 1000
const UNANALYZABLE_IMPORT = 'cannot be analyzed by Vite'
const ENTRY_LOADER = 'remotion/load-root.ts'
const NOT_MEDIA_FILE = () => ({ ok: false, status: 400, error: copyOf(remotionInstanceCopy).notMedia }) as const
const REPO_FILE_HEADERS = {
  'Cache-Control': 'no-cache',
  'Content-Security-Policy': 'sandbox',
  'X-Content-Type-Options': 'nosniff',
}

export interface ProjectInstance {
  handle(req: IncomingMessage, res: ServerResponse, inner: string): void
  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void
  publish(event: ServerEvent): void
  close(): Promise<void>
}

export interface RemotionInstance extends ProjectInstance {
  opened: boolean
  canOpen(): boolean
  handleApi(req: IncomingMessage, res: ServerResponse): void
  tools: FrameTools | null
  checks: RemotionCapture | null
}

export interface ServerContext {
  findPreview?: FindPreview
  repoDir: string
  editorDir: string
  host: string
  port: number
  auth: AuthConfig
  settings: EditorSettingsStore
  hostClient: HostClient | null
  engines: () => EnginesState
  renders: { manager: RenderManager; api: RendersApi }
  panels: PanelsSource
  assets: ProjectAssetsApi
  climbs: ClimbViews | null
  edit: EditService
  jianying: JianyingExports
  log: (line: string) => void
}

export interface RemotionOptions {
  project: EngineProject
  base: string
}

function builtServiceWorker(editorDir: string) {
  return readFile(path.join(editorDir, 'dist/remotion', SERVICE_WORKER_PATH), 'utf8').catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    },
  )
}

function builtPreviewPage(editorDir: string, base: string): Plugin {
  const builtDir = path.join(editorDir, 'dist/remotion')
  return {
    name: 'editor:built-preview-page',
    transformIndexHtml: {
      order: 'pre',
      async handler() {
        try {
          const html = await readFile(path.join(builtDir, 'index.html'), 'utf8')
          return builtPageHtml(
            html.replaceAll('"./assets/', () => `"/@fs${builtDir}/assets/`),
            base,
          )
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
          return `<!doctype html><meta charset="utf-8"><p>${missingPluginBuild('editor')}</p>`
        }
      },
    },
  }
}

export async function openRemotion(
  context: ServerContext,
  { project: engineProject, base }: RemotionOptions,
): Promise<RemotionInstance> {
  const { editorDir, host, port, auth, settings, engines, log } = context
  const projectDir = path.join(context.repoDir, engineProject.dir)
  const describe = () => describeRepo(context.repoDir, engineProject.dir)
  const editorRemotion = installedVersion(editorDir, 'remotion') ?? '?'
  const events = new EventHub()

  const described = describe()
  const layout = described.ok ? described.layout : null
  const cacheDir = layout ? cacheDirFor(layout.key) : null
  const viteCacheDir = cacheDir ? viteCacheDirFor(cacheDir) : viteCacheDirFor(cacheDirFor(`${projectDir}\0unopened`))
  const dataDir = layout ? dataDirFor(layout.key) : null

  const typechecker = layout
    ? new TypeChecker({
        cwd: layout.remotionDir,
        locate: () => projectTsc(layout.remotionDir),
        onStatus: (status) => events.publish({ type: 'typecheck', status }),
      })
    : null

  const installer = layout
    ? new Installer({
        cwd: layout.remotionDir,
        manager: detectPackageManager(layout),
        onStatus: (status) => events.publish({ type: 'install', status }),
        onSuccess: () => typechecker?.schedule(),
      })
    : null

  const compression =
    layout && cacheDir
      ? new CompressionManager({
          publicDir: layout.publicDir,
          cacheDir,
          config: compressionConfigOf(settings.current),
          probe: ffprobe,
          findPreview: context.findPreview,
          onStatus: (status) => events.publish({ type: 'compression', status }),
          onServedChange: (files) => publishPublicChange(files),
        })
      : null

  const sharedAssets = context.assets
  const assetsPublicDir = layout ? path.relative(layout.repoDir, layout.publicDir).split(path.sep).join('/') : null
  const assetsView = (state: ProjectAssetsState) => stateForPublicDir(state, assetsPublicDir)
  const projectAssets: ProjectAssetsApi | null = layout
    ? {
        ...sharedAssets,
        state: () => assetsView(sharedAssets.state()),
        refresh: async (options) => assetsView(await sharedAssets.refresh(options)),
      }
    : null

  async function statMediaFile(repo: { publicDir: string; repoDir: string }, raw: string, root: MediaRoot) {
    if (root === 'public') return statPublicFile(repo.publicDir, raw)
    const found = await statPublicFile(repo.repoDir, raw)
    return found.ok && !mediaKindOfPath(found.source.rel) ? NOT_MEDIA_FILE() : found
  }

  const mediaQueue = new JobQueue()
  const mediaInfo = new MediaInfoReader()
  const thumbnails = cacheDir ? new ThumbnailMaker(cacheDir, mediaQueue) : null

  const media: MediaApi | null =
    layout && cacheDir && thumbnails
      ? {
          videoVersions: () => compression?.videoVersions() ?? Promise.resolve({}),
          waveform: async (raw, root) => {
            const found = await statMediaFile(layout, raw, root)
            return found.ok ? waveformFor(cacheDir, found.source, mediaQueue) : found
          },
          thumbnails: async (raw, query) => {
            const found = await statPublicFile(layout.publicDir, raw)
            if (!found.ok) return found
            const compressed = await compression?.compressedFile(found.source.rel)
            return thumbnails.strip(found.source, compressed ?? found.source.file, query)
          },
          info: async (raw, root) => {
            const found = await statMediaFile(layout, raw, root)
            if (!found.ok) return found
            if (root === 'repo') return { ok: true, info: await mediaInfo.read(found.source, 'original') }
            const decided = (await compression?.previewOf(found.source.rel)) ?? 'original'
            const state = compressedStateOf(compression?.status() ?? null, found.source.rel, decided)
            return { ok: true, info: await mediaInfo.read(found.source, state) }
          },
        }
      : null

  const frames =
    auth.mode === 'hosted' && layout && cacheDir
      ? new FrameGrabber({
          layout,
          cacheDir,
          missingDependencies: () => {
            const current = describe()
            return current.ok ? missingDependencies(current.layout.remotionDir, current.layout.packageJson) : []
          },
          maxImageSide: () => settings.current.frameMaxSide,
        })
      : null

  const stills: StillApi | null = frames
    ? {
        still: async (compositionId, frame) => {
          const grabbed = await frames.grab({ composition: compositionId, targets: [{ frame }] }, true)
          if (!grabbed.ok) return { ok: false, error: describeFailure(grabbed.failure) }
          const outcome = grabbed.frames[0]
          if (!outcome?.ok) return { ok: false, error: outcome?.error ?? copyOf(remotionInstanceCopy).grabFailed }
          return { ok: true, jpeg: outcome.jpeg, width: outcome.width, height: outcome.height }
        },
        warm: () => void frames.warm(),
      }
    : null

  const renders = context.renders.manager

  const tools: FrameTools | null = frames
    ? {
        compositions: () => frames.compositions(),
        grab: (request) => frames.grab(request),
      }
    : null
  const checks: RemotionCapture | null =
    frames && layout
      ? {
          publicDir: layout.publicDir,
          describeFailure: (result) => describeFailure(result.failure),
          spans: (request, timeoutMs) => frames.checkSpans(request, timeoutMs),
          render: (request, timeoutMs) => frames.checkRender(request, timeoutMs),
        }
      : null
  const startupProject = projectResponse(described, editorRemotion)
  const projectEntries =
    startupProject.ok && startupProject.project.dependencies.installed && layout ? [layout.entryFile] : []

  let packageHash = layout ? packageHashOf(layout.remotionDir) : null
  let publicVersion = 0
  const watchers: Watching[] = []

  function onSourceChange(files: string[]) {
    if (!layout) return
    events.publish({ type: 'source', files })
    typechecker?.schedule()
    renders.noteSourceChange()
    if (!files.includes('package.json')) return
    const next = packageHashOf(layout.remotionDir)
    if (next === packageHash) return
    packageHash = next
    events.publish({ type: 'package', hash: next })
  }

  function snapshot(): ServerEvent[] {
    const list: ServerEvent[] = [
      { type: 'engines', state: engines() },
      { type: 'public', files: compression?.publishedVersions() ?? {} },
      { type: 'settings', settings: settings.current },
    ]
    if (compression) list.push({ type: 'compression', status: compression.status() })
    if (installer) list.push({ type: 'install', status: installer.status() })
    if (typechecker) list.push({ type: 'typecheck', status: typechecker.status() })
    if (packageHash) list.push({ type: 'package', hash: packageHash })
    if (projectAssets) list.push({ type: 'assets', state: projectAssets.state() })
    list.push({ type: 'renders', state: renders.state() })
    return list
  }

  const staticProbe = loopbackStaticProbe(`http://${host}:${port}`, base, loopbackHeaders(auth), () => publicVersion)

  const app = createApp({
    project: () => projectResponse(describe(), editorRemotion, true),
    settings: {
      current: () => settings.current,
      replace: auth.mode === 'hosted' ? (raw) => settings.replace(raw) : undefined,
    },
    installer: () => installer,
    media: () => media,
    stills: () => stills,
    localCache: () => (layout ? (paths) => checkStaticVersions(paths, staticProbe) : null),
    unreachableModules: () => lostModules?.list() ?? [],
    assets: () => projectAssets,
    renders: () => context.renders.api,
    panels: context.panels,
    climbs: context.climbs,
    host: context.hostClient,
  })
  const handleApi = getRequestListener(app.fetch)

  const stopSettings = settings.onChange((next) => {
    compression?.configure(compressionConfigOf(next))
    events.publish({ type: 'settings', settings: next })
  })
  const eventSockets = new EventSockets({ events, snapshot })

  const logger = createLogger()
  const warn = logger.warn.bind(logger)
  logger.warn = (message, options) => {
    if (message.includes(UNANALYZABLE_IMPORT) && message.includes(ENTRY_LOADER)) return
    warn(message, options)
  }

  const hmrGate = createServer()
  const built = !pluginDevEnabled(auth.mode, process.env)
  const serviceWorker = () => (built ? builtServiceWorker(editorDir) : bundleServiceWorker(editorDir))
  const config = editorConfig({ mode: 'development', entryFile: layout?.entryFile })
  const vite = await createViteServer({
    ...config,
    plugins: [built && builtPreviewPage(editorDir, base), ...(config.plugins ?? [])],
    configFile: false,
    base,
    appType: 'spa',
    customLogger: logger,
    ...(viteCacheDir ? { cacheDir: viteCacheDir } : {}),
    optimizeDeps: {
      ...config.optimizeDeps,
      entries: built ? projectEntries : [...(config.optimizeDeps?.entries ?? []), ...projectEntries],
    },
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
          layout?.remotionDir ?? null,
          viteCacheDir,
        ]),
      },
    },
  })

  const lostModules = layout
    ? new UnreachableModules(
        () => vite.moduleGraph,
        layout.entryFile,
        path.dirname(layout.entryFile),
        (mod) => {
          const node = vite.moduleGraph.getModuleById(mod.id ?? '')
          if (node) vite.moduleGraph.invalidateModule(node, new Set(), Date.now(), true)
        },
      )
    : null

  function sendText(res: ServerResponse, status: number, text: string) {
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(text)
  }

  async function serveStatic(req: IncomingMessage, res: ServerResponse, inner: string, prefix: string) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'method not allowed')
    if (!layout) return sendText(res, 404, 'not found')
    const { pathname, query } = splitUrl(inner)
    const resolved = await resolvePublicPath(layout.publicDir, pathname.slice(prefix.length + 2))
    if (!resolved.ok && resolved.status === 404) return sendMissing(res)
    if (!resolved.ok) return sendText(res, resolved.status, resolved.reason)
    const original = prefix === ORIGINAL_STATIC_PATH || new URLSearchParams(query).has('orig')
    return sendPublicFile(req, res, resolved, { original, compression, version: requestVersion(query) })
  }

  async function serveRepoFile(req: IncomingMessage, res: ServerResponse, inner: string) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'method not allowed')
    if (!layout) return sendText(res, 404, 'not found')
    const { pathname } = splitUrl(inner)
    const resolved = await resolvePublicPath(layout.repoDir, pathname.slice(REPO_FILES_PATH.length + 2))
    if (!resolved.ok && resolved.status === 404) return sendMissing(res)
    if (!resolved.ok) return sendText(res, resolved.status, resolved.reason)
    if (!mediaKindOfPath(resolved.rel)) return sendText(res, 400, NOT_MEDIA_FILE().error)
    return sendFile(req, res, resolved.file, { headers: REPO_FILE_HEADERS })
  }

  function handle(req: IncomingMessage, res: ServerResponse, inner: string) {
    const fail = (error: Error) => {
      if (!res.headersSent) sendText(res, 500, error.message)
      else res.destroy()
    }
    if (isUnder(inner, 'api')) {
      req.url = inner
      handleApi(req, res)
      return
    }
    if (splitUrl(inner).pathname === `/${SERVICE_WORKER_PATH}`) {
      serveServiceWorker(req, res, base, serviceWorker).catch(fail)
      return
    }
    if (isUnder(inner, RENDER_OUT_PATH)) {
      serveRenderOut(req, res, inner, renders).catch(fail)
      return
    }
    if (isUnder(inner, REPO_FILES_PATH)) {
      serveRepoFile(req, res, inner).catch(fail)
      return
    }
    const staticPrefix = [STATIC_PATH, ORIGINAL_STATIC_PATH].find((prefix) => isUnder(inner, prefix))
    if (staticPrefix) {
      serveStatic(req, res, inner, staticPrefix).catch(fail)
      return
    }
    vite.middlewares(req, res)
  }

  function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    routeUpgrade(req, socket, head, {
      auth,
      base,
      events: eventSockets,
      hmr: (hmrReq, hmrSocket, hmrHead) => hmrGate.emit('upgrade', hmrReq, hmrSocket, hmrHead),
    })
  }

  function describeStartup() {
    if (!startupProject.ok) return [copyOf(remotionInstanceCopy).cantOpen(startupProject.problem.message)]
    const info = startupProject.project
    const lines = [copyOf(remotionInstanceCopy).project(info.remotionDir, info.entry)]
    if (!info.dependencies.installed)
      lines.push(copyOf(remotionInstanceCopy).notInstalled(info.dependencies.missing.join(listSeparator())))
    if (info.remotion.mismatch)
      lines.push(copyOf(remotionInstanceCopy).versionMismatch(info.remotion.project, info.remotion.editor))
    if (cacheDir) lines.push(copyOf(remotionInstanceCopy).cache(cacheDir))
    if (dataDir) lines.push(copyOf(remotionInstanceCopy).data(dataDir))
    return lines
  }

  function publishPublicChange(files: string[], sourceChanged = false) {
    void projectAssets?.refresh()
    publicVersion += 1
    events.publish({
      type: 'public',
      sourceChanged,
      files: Object.fromEntries(files.map((file) => [file, publicVersion])),
    })
    return publicVersion
  }

  function startWatching() {
    if (!layout) return
    watchers.push(
      watchSources({ dir: layout.remotionDir, skipDirs: [layout.publicDir], onChange: onSourceChange }),
      watchTree({
        dir: layout.publicDir,
        debounceMs: PUBLIC_DEBOUNCE_MS,
        onChange: (files) => {
          renders.noteSourceChange()
          publishPublicChange(files, true)
        },
      }),
    )
    typechecker?.check()
  }

  async function close() {
    stopSettings()
    eventSockets.close()
    for (const watcher of watchers) watcher.close()
    typechecker?.close()
    await Promise.all([compression?.close(), frames?.close()])
    await vite.close().catch(() => {})
  }

  for (const line of describeStartup()) log(line)
  compression?.start()
  startWatching()

  return {
    opened: described.ok,
    canOpen: () => describe().ok,
    handle,
    handleApi,
    upgrade,
    tools,
    checks,
    publish: (event) => events.publish(event.type === 'assets' ? { ...event, state: assetsView(event.state) } : event),
    close,
  }
}
