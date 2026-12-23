import { realpathSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import type { Duplex } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import {
  copyOf,
  ENGINE_NAMES,
  ENGINES,
  type EngineProject,
  envLanguage,
  HostEvent,
  LANGUAGE_CHANGED_EVENT,
  noEngineName,
  PLUGIN_DEVICE_HEADER,
  PLUGIN_HOST_URL_ENV,
  PLUGIN_OWNER_QUERY,
  PLUGIN_PROJECT_HEADER,
  PLUGIN_SETTINGS_ENV,
  PLUGIN_TOKEN_ENV,
  PROJECT_DELETE_HEADER,
  PROJECT_ENGINE_PATH,
  ProjectDeleteRequest,
  parsePluginBase,
  projectDeleteOnly,
  readPluginSettings,
  type SettingDeclaration,
  setAmbientLanguage,
} from '@dfs/contracts'
import { WriteGuard } from '@dfs/contracts/write-guard'
import { type AuthConfig, checkRequest, checkUpgrade, gateRequestOf, generateToken } from '@dfs/plugin-server/auth'
import { UNAUTHORIZED } from '@dfs/plugin-server/event-socket'
import { isUnder, normalizeBase, splitUrl, stripBase } from '@dfs/plugin-server/routing'
import { isWriteMethod, WorkTracker } from '@dfs/plugin-server/work'
import { getRequestListener } from '@hono/node-server'
import { Hono } from 'hono'
import { z } from 'zod'
import { type InstallStatus, PLUGIN_API_VERSION } from '../shared/api.ts'
import { NO_REMOTION_PROJECT, REMOTION_ENGINE } from '../shared/edition.ts'
import { SERVICE_WORKER_PATH } from '../shared/local-cache.ts'
import { AgentFrames, type Discovered, type Worktree } from './agent-frames.ts'
import { assetPlaceOf, assetPlaces, assetTargetOf, repoDevice } from './asset-places.ts'
import { assetRoutes, type ProjectAssetsApi } from './asset-routes.ts'
import { HyperframesSession } from './checks/hyperframes-session.ts'
import { type CheckJobRequest, CheckManager } from './checks/manager.ts'
import { RemotionSession } from './checks/remotion.ts'
import type { PanelsResult } from './checks/run.ts'
import { failureText } from './checks/session.ts'
import { shotGroups } from './checks/shots.ts'
import { defaultThresholds } from './checks/thresholds.ts'
import type { CheckTools } from './checks/tool.ts'
import { ClimbCaptures, FRAME_LONG_SIDE } from './climb/capture.ts'
import { CLIMB_CAPTURE_PATH, CLIMB_SCOPE_PATH, climbCapture, climbScope } from './climb/routes.ts'
import { engineStills } from './climb/stills.ts'
import { RemotionVariants } from './climb/variants.ts'
import { ClimbViews } from './climb/view.ts'
import { libraryPreview } from './compression/video-previews.ts'
import { enginesCopy } from './copy/engines.ts'
import { mainCopy } from './copy/main.ts'
import { EditService, storyboardSource } from './edit/service.ts'
import { EffectSites, effectEntrySlug } from './effect-sites.ts'
import { effectRoutes } from './effects.ts'
import { entryLocation, routeOf } from './engine-routes.ts'
import { ENGINE_PREFIXES, enginePath, ProjectEngineFile } from './engines.ts'
import { restoreFrameDependencies } from './frame-dependencies.ts'
import { serveSandbox } from './frame-site.ts'
import { IDLE_CLOSE_MS } from './frames/grabber.ts'
import { HostClient } from './host-client.ts'
import { installsRunning } from './install.ts'
import { JianyingExports } from './jianying/manager.ts'
import { createMcpHandler } from './mcp.ts'
import { storyboardPanels } from './panels.ts'
import { PLUGIN } from './plugin.ts'
import { cacheDirFor, dataDirFor } from './project.ts'
import { hostLibrary, ProjectAssets } from './project-assets.ts'
import { type EditorDeleteSource, editorProjectDelete, recordEngineDirs, recordedEngineDirs } from './project-delete.ts'
import { readAgentImage } from './publishing/cover-image.ts'
import { filmFrames, readTopicBrief, spokenLines } from './publishing/evidence.ts'
import { PublishingStore } from './publishing/store.ts'
import type { PublishingTools } from './publishing/tools.ts'
import type { RemotionInstance, ServerContext } from './remotion-instance.ts'
import { hyperframesRoot, webRoot } from './renders/engine.ts'
import { hostRenderLibrary, projectIdReader, renderCompositions, selfKeepAlive } from './renders/host.ts'
import { RenderManager } from './renders/manager.ts'
import { type RendersApi, renderRoutes } from './renders/routes.ts'
import type { RenderTools } from './renders/tools.ts'
import { SANDBOX_PATH, SandboxPasses } from './sandbox.ts'
import { EditorSettingsStore, loadSettingDeclarations } from './settings.ts'
import { openUi, type UiInstance } from './ui-instance.ts'
import { WebSession } from './web/session.ts'

const writes = new WriteGuard({ name: 'editor', api: PLUGIN_API_VERSION })

const host = '127.0.0.1'
const USAGE = (): string => copyOf(mainCopy).usage
const CLOSE_DELAY_MS = 1000
const MCP_PATH = 'mcp'
const WORK_PATH = '/api/work'
const NO_TOOLS = (): string => copyOf(mainCopy).toolsHosted
const NOT_OPENED = (): string => copyOf(mainCopy).notRemotion
const LOCAL_ONLY = (): string => copyOf(mainCopy).settingsInConsole
const RETIRE_WORKER = `self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.registration.unregister()))
`

const { values } = parseArgs({
  options: { repo: { type: 'string' }, port: { type: 'string' }, base: { type: 'string' } },
  strict: true,
})
const port = Number(values.port ?? process.env.PORT ?? 9011)
const base = normalizeBase(values.base)
if (!values.repo || !Number.isInteger(port) || port <= 0 || port > 65535 || base === null) {
  console.error(USAGE())
  process.exit(2)
}

setAmbientLanguage(envLanguage(process.env))
const pluginToken = process.env[PLUGIN_TOKEN_ENV]
delete process.env[PLUGIN_TOKEN_ENV]
const hostUrl = process.env[PLUGIN_HOST_URL_ENV]
delete process.env[PLUGIN_HOST_URL_ENV]
const auth: AuthConfig = pluginToken
  ? { plugin: PLUGIN, mode: 'hosted', token: pluginToken }
  : { plugin: PLUGIN, mode: 'standalone', token: generateToken(), port }

let settingDeclarations: SettingDeclaration[]
try {
  settingDeclarations = loadSettingDeclarations()
} catch (error) {
  console.error((): string => copyOf(mainCopy).failed((error as Error).message))
  process.exit(2)
}
const settings = new EditorSettingsStore(settingDeclarations, readPluginSettings(settingDeclarations, process.env))
delete process.env[PLUGIN_SETTINGS_ENV]

const repoDir = realDirOf(values.repo)
const hostClient = pluginToken && hostUrl ? new HostClient({ hostUrl, token: pluginToken }) : null
const engine = new ProjectEngineFile(repoDir, base, onEngine)
const passes = new SandboxPasses()

let remotion: { slug: string; opening: Promise<RemotionInstance> } | null = null
let ui: Promise<UiInstance> | null = null

const renderManager = new RenderManager({
  projectId: parsePluginBase(base)?.projectId,
  repoDir,
  dataDir: dataDirFor(repoDir),
  cacheDir: cacheDirFor(repoDir),
  engine: () => {
    engine.refresh()
    return engine.project
  },
  library: hostClient ? hostRenderLibrary(hostClient) : null,
  onChange: (state) => publishAll({ type: 'renders', state }),
  keepAlive: hostClient ? selfKeepAlive(hostClient, projectIdReader(repoDir)) : undefined,
  log: (message) => console.warn(message),
})
const work = new WorkTracker()
work.add(() => [
  ...(renderManager.rendering ? (['render'] as const) : []),
  ...(installsRunning() || engine.changing ? (['engine'] as const) : []),
])

const NO_COMPOSITIONS = (): string => copyOf(mainCopy).listNeedConsole

const publishing = new PublishingStore({
  renders: renderManager,
  onChange: (renderId) => publishAll({ type: 'publishing', renderId, at: Date.now() }),
})

const rendersApi: RendersApi = {
  manager: renderManager,
  publishing,
  compositions: async (kind, dir) => {
    const project = engine.project
    if (!project || project.engine !== kind || project.dir !== dir)
      return { ok: false, error: copyOf(mainCopy).notProject(dir), compositions: [] }
    if (kind !== 'remotion') {
      const root = kind === 'web' ? webRoot(path.join(repoDir, dir)) : hyperframesRoot(path.join(repoDir, dir))
      return root
        ? { ok: true, compositions: [root] }
        : { ok: false, error: copyOf(mainCopy).rootSizeFailed, compositions: [] }
    }
    const instance = await remotionInstance(project)
    if (!instance.tools) return { ok: false, error: NO_COMPOSITIONS(), compositions: [] }
    return renderCompositions(await instance.tools.compositions())
  },
}

const renderTools: RenderTools = {
  state: async () => {
    await renderManager.load()
    if (!renderManager.rendering) await renderManager.recheck()
    return renderManager.state()
  },
  start: (request, by, options) => renderManager.start(request, by, options),
  thumbnail: (id) => renderManager.thumbnail(id),
  cancel: (options) => renderManager.cancel(options),
  waitForChange: (ms) => renderManager.waitForChange(ms),
}

let frameInstall: InstallStatus | null = null
const RestoreDependencies = z.object({ action: z.literal('restore-dependencies'), version: z.string().min(1) })

const EngineChange = z.object({
  engine: z.enum(ENGINES),
  dir: z.string().min(1),
  revision: z.string().min(1),
  source: z.string().nullable(),
  version: z.string().min(1).nullable(),
})

async function changeEngine(req: IncomingMessage, res: ServerResponse, inner: string) {
  const owner = auth.mode === 'standalone' ? 'standalone' : req.headers[PLUGIN_DEVICE_HEADER]
  if (typeof owner !== 'string' || !owner || (auth.mode === 'hosted' && !req.headers[PLUGIN_PROJECT_HEADER]))
    return sendJson(res, 403, { error: copyOf(enginesCopy).readOnly })
  const controller = new AbortController()
  res.on('close', () => {
    if (!res.writableFinished) controller.abort()
  })
  try {
    if (req.method === 'GET') {
      const dir = new URLSearchParams(splitUrl(inner).query).get('dir')
      const candidates = engine.candidates(dir)
      return sendJson(res, 200, { source: engine.source(), candidates })
    }
    const body = await readJson(req)
    const busy = () => renderManager.rendering || work.kinds().includes('write') || controller.signal.aborted
    const cannotSwitch = () => busy() || installsRunning()
    await renderManager.load()
    controller.signal.throwIfAborted()
    if (req.method === 'POST') {
      const restore = RestoreDependencies.safeParse(body)
      if (restore.success) {
        const status = await restoreFrameDependencies(repoDir, engine, restore.data.version, busy, (status) => {
          frameInstall = status.state === 'succeeded' ? null : status
          openedUi?.publish({ type: 'install', status })
        })
        return sendJson(res, 202, status)
      }
      const change = EngineChange.safeParse(body)
      if (!change.success) return sendJson(res, 400, { error: copyOf(enginesCopy).stale })
      const prepared = await engine.prepare(change.data, owner, cannotSwitch, controller.signal)
      return sendJson(res, 200, prepared)
    }
    const parsed = z.object({ id: z.string(), composition: z.string().optional() }).safeParse(body)
    if (!parsed.success) return sendJson(res, 400, { error: copyOf(enginesCopy).stale })
    if (req.method === 'DELETE') engine.cancel(parsed.data.id, owner)
    else if (req.method === 'PUT') engine.choose(parsed.data.id, owner, cannotSwitch, parsed.data.composition)
    else return sendJson(res, 405, { error: copyOf(enginesCopy).invalid })
    return sendJson(res, 200, engine.state())
  } catch (error) {
    return sendJson(res, 409, { error: (error as Error).message })
  }
}

const projectAssets = new ProjectAssets({
  repoDir,
  library: hostClient ? hostLibrary(hostClient) : null,
  hashCacheFile: path.join(cacheDirFor(repoDir), 'asset-hashes.json'),
  target: () => {
    const { project } = engine
    return project ? assetTargetOf(assetPlaceOf(repoDir, project)) : null
  },
  onChange: (state) => publishAll({ type: 'assets', state }),
  log: (message) => console.warn(message),
  report: hostClient ? (report) => hostClient.reportTransfer(report) : null,
})

const assetsApi: ProjectAssetsApi = {
  state: () => projectAssets.state(),
  refresh: (options) => projectAssets.refresh(options),
  add: (request, options) => projectAssets.add(request, options),
  remove: (request) => projectAssets.remove(request),
  places: () =>
    assetPlaces(
      repoDir,
      engine.project,
      projectAssets.state().entries.map((entry) => entry.path),
      repoDevice(repoDir),
    ),
  brief: (id) => projectAssets.brief(id),
}

const handleAssetsApi = getRequestListener(
  new Hono().basePath('/api').route(
    '/',
    assetRoutes(() => assetsApi),
  ).fetch,
)

const handleRendersApi = getRequestListener(
  new Hono().basePath('/api').route(
    '/renders',
    renderRoutes(() => rendersApi),
  ).fetch,
)

const handleEffectsApi = getRequestListener(
  new Hono().basePath('/api').route('/effects', effectRoutes(hostClient)).fetch,
)

const deleteSource: EditorDeleteSource = {
  repoDir,
  projectId: projectIdReader(repoDir),
  engineDirs: () => [
    ...new Set([...(engine.project ? [engine.project.dir] : []), ...recordedEngineDirs(dataDirFor(repoDir))]),
  ],
  dataDirFor: (key) => dataDirFor(key),
  cacheDirFor: (key) => cacheDirFor(key),
  rendering: () => renderManager.state().active?.name ?? jianying.active?.name ?? null,
}

const edit = new EditService({
  repoDir,
  project: () => engine.project,
  worktree: (threadId) => worktreeOf(threadId),
  addAsset: (request, { threadId, writes }) =>
    projectAssets.add(request, { wait: true, threadId, ...(writes ? { writes } : {}) }),
  board: storyboardSource(hostClient, projectIdReader(repoDir)),
})

const projectTitle = async () => {
  const id = hostClient ? await projectIdReader(repoDir)() : null
  const found = id
    ? await hostClient?.projects().then(
        (projects) => projects.find((project) => project.id === id),
        () => null,
      )
    : null
  return found?.title || found?.name || path.basename(repoDir)
}

const jianying = new JianyingExports({
  edit,
  workDir: path.join(cacheDirFor(repoDir), 'jianying'),
  title: () => projectTitle(),
  log: (line) => console.error(line),
})

const climbViews = new ClimbViews({
  host: hostClient,
  repoDir,
  base: base as string,
  passes,
  hosted: auth.mode === 'hosted',
  target: () => engine.project,
})

const effectSites = new EffectSites(hostClient)

const context: ServerContext = {
  repoDir,
  editorDir: fileURLToPath(new URL('..', import.meta.url)),
  host,
  port,
  auth,
  settings,
  hostClient,
  engines: () => engine.state(),
  renders: { manager: renderManager, api: rendersApi },
  panels: storyboardPanels(hostClient, projectIdReader(repoDir)),
  assets: assetsApi,
  findPreview: hostClient ? libraryPreview(hostClient, repoDir, projectAssets.hashes) : undefined,
  climbs: climbViews,
  edit,
  jianying,
  log: (line) => console.log(line),
}

function publishAll(event: Parameters<RemotionInstance['publish']>[0]) {
  void remotion?.opening.then((instance) => instance.publish(event)).catch(() => {})
  void ui?.then((instance) => instance.publish(event)).catch(() => {})
}

function realDirOf(dir: string) {
  try {
    return realpathSync(dir)
  } catch {
    return path.resolve(dir)
  }
}

const findFramed = (slug: string) => engine.find(ENGINE_PREFIXES.web, slug)

async function remotionInstance(project: EngineProject): Promise<RemotionInstance> {
  const slug = enginePath(project)
  const current = remotion
  if (current?.slug === slug) {
    const opened = await current.opening
    if (opened.opened || !opened.canOpen()) return opened
    if (remotion !== current) return remotionInstance(project)
    remotion = null
    void opened.close()
  }
  if (!REMOTION_ENGINE) throw new Error(NO_REMOTION_PROJECT())
  const opening = import('./remotion-instance.ts').then(({ openRemotion }) =>
    openRemotion(context, { project, base: `${base}${slug}` }),
  )
  remotion = { slug, opening }
  opening.catch(() => {
    if (remotion?.opening === opening) remotion = null
  })
  return opening
}

let openedUi: UiInstance | null = null

function frameMediaOf(slug: string) {
  return openedUi?.frameMedia(slug) ?? null
}

function uiInstance() {
  ui ??= openUi(context, {
    base: `${base}h/`,
    pluginBase: base as string,
    passes,
    find: findFramed,
    install: () => frameInstall,
    effects: effectSites,
  }).then((opened) => {
    opened.watchProject(engine.project)
    openedUi = opened
    return opened
  })
  return ui
}

async function remotionOfProject() {
  const { project } = engine
  return project?.engine === 'remotion' ? remotionInstance(project) : null
}

function noteEngineDir() {
  if (engine.project) recordEngineDirs(dataDirFor(repoDir), [engine.project.dir])
}

function onEngine() {
  frameInstall = null
  noteEngineDir()
  renderManager.noteEnginesChange()
  const state = engine.state()
  const wanted = engine.project?.engine === 'remotion' ? enginePath(engine.project) : null
  const current = remotion
  if (current) {
    void current.opening.then((instance) => {
      instance.publish({ type: 'engines', state })
      if (current.slug === wanted || remotion !== current) return
      remotion = null
      setTimeout(() => void instance.close(), CLOSE_DELAY_MS)
    })
  }
  void ui?.then((instance) => {
    instance.watchProject(engine.project)
    instance.publish({ type: 'engines', state })
  })
}

const variants = new RemotionVariants({
  maxImageSide: () => FRAME_LONG_SIDE,
})

async function checkSession(request: CheckJobRequest, tempDir: string) {
  const { project } = engine
  if (!project || project.engine !== request.engine || project.dir !== request.dir)
    return copyOf(mainCopy).notProject(request.dir)
  const engineDir = path.join(request.root ?? repoDir, project.dir)
  if (project.engine === 'web') return new WebSession(engineDir, tempDir, copyOf(mainCopy).pageOf(project.dir))
  if (project.engine === 'hyperframes')
    return new HyperframesSession(engineDir, tempDir, copyOf(mainCopy).rootOf(project.dir))
  if (request.root) {
    const variant = variants.open(request.root, project)
    if (typeof variant === 'string') return variant
    return new RemotionSession(variant.capture, request.composition, project.dir)
  }
  const instance = await remotionInstance(project)
  if (!instance.checks) return copyOf(mainCopy).cantOpen(project.dir)
  return new RemotionSession(instance.checks, request.composition, project.dir)
}

async function checkPanels(): Promise<PanelsResult> {
  const result = await context.panels()
  return result.ok ? { board: result.board, note: null } : { board: null, note: copyOf(mainCopy).noBoard(result.error) }
}

const checkManager = new CheckManager({
  cacheDir: cacheDirFor(repoDir),
  session: checkSession,
  panels: checkPanels,
  revision: async (project) => {
    const revision = await renderManager.revisionOf(project)
    return revision.fingerprint ? `${revision.commit ?? ''}|${revision.fingerprint}` : null
  },
})

const climbCaptures = new ClimbCaptures({
  target: () => engine.project,
  checks: checkManager,
  stills: engineStills(variants),
  release: (root) => variants.release(root),
  workDir: path.join(cacheDirFor(repoDir), 'climb'),
})

const DISCOVER_LIMIT_MS = 3 * 60 * 1000
let discoveries = 0

async function discoverShots(
  project: EngineProject,
  root: string | null,
  composition: string | null,
): Promise<Discovered> {
  const tempDir = path.join(cacheDirFor(repoDir), 'grab', `shots-${process.pid}-${discoveries++}`)
  const session = await checkSession(
    {
      engine: project.engine,
      dir: project.dir,
      ...(root ? { root } : {}),
      composition,
      shots: null,
      kinds: [],
      thresholds: defaultThresholds(),
      voice: null,
    },
    tempDir,
  )
  if (typeof session === 'string') return { ok: false, error: session }
  try {
    const found = await session.discover(AbortSignal.timeout(DISCOVER_LIMIT_MS), DISCOVER_LIMIT_MS)
    const panels = await checkPanels()
    return { ok: true, groups: shotGroups(found, found.spans, panels.board), duration: found.duration }
  } catch (error) {
    return { ok: false, error: failureText(error) }
  } finally {
    await session.close().catch(() => {})
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
  }
}

const worktreeReleases = new Map<string, NodeJS.Timeout>()

function releaseLater(root: string) {
  clearTimeout(worktreeReleases.get(root))
  const timer = setTimeout(() => {
    worktreeReleases.delete(root)
    void variants.release(root)
  }, IDLE_CLOSE_MS)
  timer.unref()
  worktreeReleases.set(root, timer)
}

const worktreeOf = async (threadId: string): Promise<Worktree> => {
  if (!hostClient) return { ok: true, dir: null }
  try {
    return { ok: true, dir: (await hostClient.thread(threadId)).worktree }
  } catch (error) {
    return { ok: false, error: copyOf(mainCopy).cwdFailed((error as Error).message) }
  }
}

const agentFrames = new AgentFrames({
  repoDir,
  project: () => engine.project,
  worktree: worktreeOf,
  remotion: async (root, project) => {
    if (root) {
      const variant = variants.open(root, project)
      return typeof variant === 'string' ? variant : variant.grabber
    }
    const instance = await remotionInstance(project)
    return instance.tools ?? copyOf(mainCopy).cantOpen(project.dir)
  },
  discover: discoverShots,
  maxSide: () => settings.current.frameMaxSide,
  workDir: path.join(cacheDirFor(repoDir), 'grab'),
  used: releaseLater,
})

const checkTools: CheckTools = {
  manager: checkManager,
  project: () => engine.project,
}

const publishingTools: PublishingTools = {
  store: publishing,
  image: (file, threadId) =>
    readAgentImage(repoDir, file, async (hash) =>
      hostClient && threadId ? hostClient.generatedImage(threadId, hash) : false,
    ),
  evidence: async (record) => {
    const dir = renderManager.publishingDir(record.id)
    const [topic, lines, frames] = await Promise.all([
      projectIdReader(repoDir)().then((id) => readTopicBrief(hostClient, id)),
      spokenLines(context.panels),
      dir ? filmFrames(renderManager.outPath(record.id), record, dir) : [],
    ])
    return { topic, lines, frames }
  },
}

const handleMcp =
  auth.mode === 'hosted'
    ? getRequestListener(
        createMcpHandler({
          project: () => ({ project: engine.project, problem: engine.state().problem }),
          frames: {
            grab: (args, threadId) => agentFrames.grab(args, threadId),
            maxImageSide: () => settings.current.frameMaxSide,
          },
          renders: renderTools,
          checks: checkTools,
          edit,
          publishing: publishingTools,
          jianying,
          assets: {
            add: (request, threadId, writes) => projectAssets.add(request, { wait: true, threadId, writes }),
            places: () => (engine.project ? [assetPlaceOf(repoDir, engine.project)] : []),
          },
        }),
      )
    : null

function sendText(res: ServerResponse, status: number, text: string) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(text)
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

function redirect(res: ServerResponse, location: string) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' })
  res.end()
}

function wantsPage(req: IncomingMessage) {
  if (req.method !== 'GET') return false
  const dest = req.headers['sec-fetch-dest']
  return dest ? dest === 'document' || dest === 'iframe' : (req.headers.accept ?? '').includes('text/html')
}

function ownerOf(inner: string) {
  return new URLSearchParams(splitUrl(inner).query).get(PLUGIN_OWNER_QUERY)
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return undefined
  }
}

async function handleRootApi(req: IncomingMessage, res: ServerResponse, inner: string) {
  const { pathname } = splitUrl(inner)
  if (pathname === '/api/health') return sendJson(res, 200, { ok: true, name: 'editor' })
  if (pathname === WORK_PATH) return sendJson(res, 200, { kinds: work.kinds() })
  if (pathname === '/api/host-events') {
    if (req.method !== 'POST') return sendJson(res, 405, { error: copyOf(mainCopy).usePost })
    const event = HostEvent.safeParse(await readJson(req))
    if (!event.success) return sendJson(res, 400, { error: 'bad event' })
    if (event.data.type === LANGUAGE_CHANGED_EVENT) setAmbientLanguage(event.data.language)
    return sendJson(res, 200, { ok: true })
  }
  if (pathname === '/api/engines') return sendJson(res, 200, engine.state())
  if (pathname === `/${PROJECT_ENGINE_PATH}`) return changeEngine(req, res, inner)
  if (pathname === '/api/settings') {
    if (req.method !== 'PUT') return sendJson(res, 200, settings.current)
    if (auth.mode !== 'hosted') return sendJson(res, 404, { error: LOCAL_ONLY() })
    const body = await readJson(req)
    if (typeof body !== 'object' || body === null || Array.isArray(body))
      return sendJson(res, 400, { error: copyOf(mainCopy).needObject })
    return sendJson(res, 200, settings.replace(body))
  }
  if (pathname === '/api/project-delete') {
    if (req.method !== 'POST') return sendJson(res, 405, { error: copyOf(mainCopy).usePost })
    if (!req.headers[PROJECT_DELETE_HEADER]) return sendJson(res, 403, { error: projectDeleteOnly })
    const request = ProjectDeleteRequest.safeParse(await readJson(req))
    if (!request.success) return sendJson(res, 400, { error: copyOf(mainCopy).needAction })
    return sendJson(res, 200, await editorProjectDelete(deleteSource, request.data))
  }
  if (pathname === CLIMB_SCOPE_PATH) return sendJson(res, 200, await climbScope(context.panels))
  if (pathname === CLIMB_CAPTURE_PATH) {
    if (req.method !== 'POST') return sendJson(res, 405, { error: copyOf(mainCopy).usePost })
    const reply = await climbCapture(climbCaptures, await readJson(req), repoDir)
    return sendJson(res, reply.status, reply.body)
  }
  if (isUnder(inner, 'api/renders')) {
    req.url = inner
    return handleRendersApi(req, res)
  }
  if (isUnder(inner, 'api/effects')) {
    req.url = inner
    return handleEffectsApi(req, res)
  }
  if (isUnder(inner, 'api/project-assets') || isUnder(inner, 'api/library')) {
    req.url = inner
    return handleAssetsApi(req, res)
  }
  const instance = await remotionOfProject()
  if (!instance) return sendJson(res, 404, { error: NOT_OPENED() })
  req.url = inner
  instance.handleApi(req, res)
}

function pageGone(req: IncomingMessage, res: ServerResponse, inner: string) {
  if (!wantsPage(req)) return sendText(res, 404, 'not found')
  const owner = ownerOf(inner)
  redirect(res, `${base}${owner ? `?${PLUGIN_OWNER_QUERY}=${encodeURIComponent(owner)}` : ''}`)
}

async function handle(req: IncomingMessage, res: ServerResponse, inner: string) {
  const route = routeOf(inner)
  if (route.kind === 'remotion') {
    engine.refresh()
    const project = engine.find(ENGINE_PREFIXES.remotion, route.slug)
    if (!project) return pageGone(req, res, inner)
    return (await remotionInstance(project)).handle(req, res, route.inner)
  }
  if (route.kind === 'ui') {
    const page = splitUrl(inner).pathname === `${route.prefix}${route.slug}/`
    if (page && wantsPage(req)) {
      engine.refresh()
      if (route.slug && findFramed(route.slug)) void projectAssets.refresh({ force: true })
    }
    return (await uiInstance()).handle(req, res, route.inner)
  }
  if (route.kind === 'entry' && route.page === 'effect') {
    const query = new URLSearchParams(splitUrl(inner).query)
    const slug = effectEntrySlug(query)
    if (!slug) return sendText(res, 404, 'not found')
    const search = query.toString()
    return redirect(res, `${base}h/${slug}/${search ? `?${search}` : ''}`)
  }
  if (route.kind === 'entry') {
    engine.refresh()
    return redirect(res, entryLocation(inner, route.page, base as string, engine.project))
  }
  if (isUnder(inner, 'api')) return writes.handle(req, res, () => handleRootApi(req, res, inner))
  if (isUnder(inner, MCP_PATH)) {
    if (!handleMcp) return sendText(res, 404, NO_TOOLS())
    req.url = inner
    handleMcp(req, res)
    return
  }
  if (splitUrl(inner).pathname === `/${SERVICE_WORKER_PATH}`) {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(RETIRE_WORKER)
    return
  }
  sendText(res, 404, 'not found')
}

const httpServer = createServer((req, res) => {
  const inner = stripBase(req.url ?? '/', base)
  const fail = (error: Error) => {
    if (!res.headersSent) sendText(res, 500, error.message)
    else res.destroy()
  }
  if (inner !== null && isUnder(inner, SANDBOX_PATH)) {
    serveSandbox(req, res, inner, {
      base,
      repoDir,
      passes,
      find: findFramed,
      media: frameMediaOf,
      variant: (slug) => climbViews.variant(slug) ?? effectSites.site(slug),
    }).catch(fail)
    return
  }
  const decision = checkRequest(gateRequestOf(req), auth)
  if (decision.kind === 'deny') return sendText(res, decision.status, decision.message)
  if (inner !== null && isWriteMethod(req.method)) {
    const { pathname } = splitUrl(inner)
    if (pathname !== WORK_PATH)
      res.once('close', work.begin(pathname === `/${PROJECT_ENGINE_PATH}` ? 'engine' : 'write'))
  }
  if (decision.kind === 'redirect') {
    res.writeHead(302, { Location: decision.location, 'Set-Cookie': decision.setCookie, 'Cache-Control': 'no-store' })
    res.end()
    return
  }
  if (inner === null) return sendText(res, 404, 'not found')
  handle(req, res, inner).catch(fail)
})

async function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
  const route = routeOf(stripBase(req.url ?? '/', base as string) ?? '')
  if (route.kind === 'remotion') {
    const project = engine.find(ENGINE_PREFIXES.remotion, route.slug)
    if (project) return (await remotionInstance(project)).upgrade(req, socket, head)
  }
  if (route.kind === 'ui') return (await uiInstance()).upgrade(req, socket, head)
  socket.destroy()
}

httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
  socket.on('error', () => socket.destroy())
  if (!checkUpgrade(gateRequestOf(req), auth)) {
    socket.end(UNAUTHORIZED)
    return
  }
  upgrade(req, socket, head).catch(() => socket.destroy())
})

httpServer.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? copyOf(mainCopy).portTaken(port) : error)
  process.exit(1)
})

httpServer.listen(port, host, () => {
  if (auth.mode === 'standalone') console.log(copyOf(mainCopy).url(host, port, base, auth.token))
  else console.log(copyOf(mainCopy).hosted(port, base))
  const { problem, project } = engine.state()
  if (problem) console.log(copyOf(mainCopy).problem(noEngineName(), problem))
  if (project) console.log(copyOf(mainCopy).project(project.dir, ENGINE_NAMES[project.engine]))
  noteEngineDir()
  engine.watch()
  void projectAssets.refresh({ force: true })
  projectAssets.watch()
  void renderManager.load().catch(console.error)
  void remotionOfProject().catch(console.error)
})

let stopping = false
async function shutdown() {
  if (stopping) return
  stopping = true
  engine.close()
  renderManager.close()
  await jianying.close()
  checkManager.close()
  await variants.close()
  await projectAssets.close()
  const opened = await Promise.allSettled([...(remotion ? [remotion.opening] : []), ...(ui ? [ui] : [])])
  await Promise.all(opened.map((result) => (result.status === 'fulfilled' ? result.value.close() : null)))
  httpServer.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
