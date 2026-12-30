import { existsSync, constants as fsConstants } from 'node:fs'
import { access, readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import type { Duplex } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import {
  ASSET_SIZE_QUERY,
  copyOf,
  envLanguage,
  isSmallAssetSize,
  MadeOrigin,
  PLUGIN_DEVICE_HEADER,
  PLUGIN_PROJECT_HEADER,
  PLUGIN_SETTINGS_ENV,
  PLUGIN_STORAGE_ENV,
  PLUGIN_TOKEN_ENV,
  type PluginWorkKind,
  peerScopeOf,
  readPluginSettings,
  type SettingDeclaration,
  setAmbientLanguage,
} from '@dfs/contracts'
import { MAINTENANCE_UPLOAD_MS } from '@dfs/contracts/desktop'
import { builtPluginPage, pluginDevEnabled } from '@dfs/contracts/plugin-page'
import { WriteGuard } from '@dfs/contracts/write-guard'
import { type AuthConfig, checkRequest, gateRequestOf, generateToken } from '@dfs/plugin-server/auth'
import { cacheDirFrom, dataDirFrom, hostUrlFrom } from '@dfs/plugin-server/config'
import { migrateOnly } from '@dfs/plugin-server/database'
import { serveDevPages } from '@dfs/plugin-server/dev-pages'
import { EventSockets, routeUpgrade } from '@dfs/plugin-server/event-socket'
import { EventHub } from '@dfs/plugin-server/events'
import { itemsNotice } from '@dfs/plugin-server/items'
import { isUnder, normalizeBase, splitUrl, stripBase } from '@dfs/plugin-server/routing'
import { WorkTracker } from '@dfs/plugin-server/work'
import { getRequestListener } from '@hono/node-server'
import type { ServerEvent, UploadPatchResponse } from '../shared/api.ts'
import { PLUGIN_API_VERSION, UPLOAD_OFFSET_HEADER, UPLOAD_SENDER_HEADER } from '../shared/api.ts'
import { adoptOffline, createApp } from './app.ts'
import { AssetNotes } from './asset-notes.ts'
import { Catalog } from './catalog.ts'
import { Collector } from './collector.ts'
import { storageFrom } from './config.ts'
import { mainCopy } from './copy/main.ts'
import { toolTitlesCopy } from './copy/tool-titles.ts'
import { DB_FILE, openDatabase } from './db.ts'
import { DerivedFiles, THUMB_WIDTH, thumbnailTime } from './derive.ts'
import { SaveFiles } from './file-actions.ts'
import { sendFile } from './files.ts'
import { Frames, frameSize, frameWidth } from './frames.ts'
import { HostClient } from './host-client.ts'
import { Importer } from './importer.ts'
import { Ingest } from './ingest.ts'
import { KnownFiles } from './known-files.ts'
import { Library } from './library.ts'
import { type AssetTools, createMcpHandler } from './mcp.ts'
import { OfflineAssets } from './offline.ts'
import { projectCatalog } from './offline-index.ts'
import { openFile } from './open-file.ts'
import { Originals } from './originals.ts'
import { PLUGIN } from './plugin.ts'
import { mimeOf } from './probe.ts'
import { assetsProjectDelete } from './project-delete.ts'
import { ProjectNames } from './projects.ts'
import { decodeSegment, fail, handleRawRoute, sendJson, sendText } from './raw-routes.ts'
import { answerRemoteRead, RemoteAssets } from './remote-assets.ts'
import { RemotePreviews } from './remote-preview.ts'
import { storeMade, storeRender } from './renders.ts'
import { AssetsSettingsStore, loadSettingDeclarations } from './settings.ts'
import { Sources } from './sources.ts'
import { STORAGE_MOVING, StorageGate } from './storage.ts'
import { STALE_PART_MS, sweepStaleParts, takeFile } from './take-file.ts'
import { Transcriber } from './transcribe.ts'
import { ModelStore } from './transcribe-model.ts'
import { drain, LOCAL_DEVICE, UPLOAD_GONE, Uploads } from './uploads.ts'
import { AssetUses } from './uses.ts'
import { cutVoice, VoiceCut } from './voice-cut.ts'

migrateOnly('assets', openDatabase)
const writes = new WriteGuard({ name: 'assets', api: PLUGIN_API_VERSION })

const host = '127.0.0.1'
const USAGE = (): string => copyOf(mainCopy).usage
const MCP_PATH = 'mcp'
const FILE_ROUTE = /^\/api\/assets\/([^/]+)\/(file|preview|thumbnail|frame)$/

const { values } = parseArgs({
  options: { port: { type: 'string' }, base: { type: 'string' }, storage: { type: 'string' } },
  strict: true,
})
const port = Number(values.port ?? process.env.PORT ?? 4720)
const base = normalizeBase(values.base)
if (!Number.isInteger(port) || port <= 0 || port > 65535 || base === null) {
  console.error(USAGE())
  process.exit(2)
}

setAmbientLanguage(envLanguage(process.env))
const pluginToken = process.env[PLUGIN_TOKEN_ENV]
delete process.env[PLUGIN_TOKEN_ENV]
const auth: AuthConfig = pluginToken
  ? { plugin: PLUGIN, mode: 'hosted', token: pluginToken }
  : { plugin: PLUGIN, mode: 'standalone', token: generateToken(), port }

let settingDeclarations: SettingDeclaration[]
try {
  settingDeclarations = loadSettingDeclarations()
} catch (error) {
  console.error(copyOf(mainCopy).errorLine((error as Error).message))
  process.exit(2)
}
const settings = new AssetsSettingsStore(settingDeclarations, readPluginSettings(settingDeclarations, process.env))
delete process.env[PLUGIN_SETTINGS_ENV]
const gate = new StorageGate(storageFrom(process.env, values.storage))
delete process.env[PLUGIN_STORAGE_ENV]
const dataDir = dataDirFrom(process.env, PLUGIN.id)
const cacheDir = cacheDirFrom(process.env, PLUGIN.id)
const pluginDir = fileURLToPath(new URL('..', import.meta.url))

const events = new EventHub<ServerEvent>()
const db = openDatabase(path.join(dataDir, DB_FILE))
const library = new Library(db)
const hostUrl = hostUrlFrom(process.env)
const names = new ProjectNames({
  hostUrl,
  token: pluginToken ?? null,
  onLoaded: (known, requestedAt) => library.dropUnknownProjectRefs(known, requestedAt),
})
const hostClient = new HostClient({ hostUrl, token: pluginToken ?? null })
const uses = new AssetUses({ host: hostClient, names })
const originals = new Originals(db, library, gate)
const derived = new DerivedFiles({
  cacheDir,
  storage: gate,
  source: (record) => originals.require(record),
  settings: () => settings.current,
  onChange: (record, status, seq) => events.publish({ type: 'derived', id: record.id, derived: status, seq }),
})
const frames = new Frames({
  cacheDir,
  source: (record) => {
    const preview = derived.previewFile(record)
    if (existsSync(preview))
      return {
        file: preview,
        variant: path.basename(preview, path.extname(preview)).slice(record.hash.length + 1),
        compressed: true,
      }
    return { file: originals.require(record), variant: 'o', compressed: false }
  },
})
const transcriber = new Transcriber({
  cacheDir,
  models: new ModelStore({ dir: path.join(cacheDir, 'models') }),
  source: (record) => originals.require(record),
})
const ingest = new Ingest({ library, onAdded: (record) => derived.ensure(record) })
const uploads = new Uploads({ db, gate, ingest, onEvent: (event) => events.publish(event) })
const work = new WorkTracker()
work.add(() => {
  const kinds: PluginWorkKind[] = []
  if (offline.busy || uploads.hasUploadWork(MAINTENANCE_UPLOAD_MS)) kinds.push('upload')
  const transcribing = transcriber.busy
  if (transcribing) kinds.push(transcribing)
  if (importer.running || gate.tasks.length) kinds.push('write')
  return kinds
})
const known = new KnownFiles({ db, library, gate })
const collector = new Collector({ gate, ingest, known, library, dirOf: (projectId) => names.dirOf(projectId) })
const importer = new Importer({ gate, ingest, known, publish: (job) => events.publish({ type: 'import', job }) })
const sources = new Sources(originals, importer, auth.mode === 'hosted' ? uses : undefined, (id) => names.dirOf(id))
const catalog = new Catalog({ library, derived, names, gate, uses, sources, hosted: auth.mode === 'hosted' })

library.onChange((revision, probed) =>
  events.publish({
    type: 'library',
    run: library.run,
    revision,
    ...(probed ? { probe: catalog.probe(probed) } : {}),
  }),
)
library.onChange(itemsNotice({ hostUrl, token: pluginToken ?? null, projectId: null }))
gate.onChange((moving) => events.publish({ type: 'storage', moving }))
settings.onChange(() => derived.ensureAll(library.all()))

function snapshot(): ServerEvent[] {
  return [
    { type: 'library', ...catalog.version() },
    { type: 'storage', moving: gate.moving },
    { type: 'import', job: importer.job },
  ]
}

const eventSockets = new EventSockets({ events, snapshot })

const remoteAssets = new RemoteAssets(hostClient, cacheDir)
const offline = new OfflineAssets({
  originals,
  uploads,
  remote: remoteAssets,
  projects: catalog,
  uses,
  forget: (record) => derived.forget(record),
  add: (project, id) => adoptOffline(hostClient, project, id),
})
const voiceCuts = new AssetNotes(path.join(dataDir, 'voice-cuts'), VoiceCut)
const madeOrigins = new AssetNotes(path.join(dataDir, 'made'), MadeOrigin)
const renderStore = { gate, ingest, known, library, briefOf: (id: string) => catalog.briefOf(id) }
const handleApi = getRequestListener(
  createApp({
    offline: hostClient.available ? offline : undefined,
    sources,
    cachedWords: async (id) => {
      const record = library.get(id)
      const cached = record && (await transcriber.cached(record))
      return cached?.sentences.flatMap((sentence) => sentence.words) ?? []
    },
    catalog,
    library,
    derived,
    uploads,
    gate,
    work,
    imports: {
      start: (dir, projectId, options) => importer.start(dir, projectId, options),
      current: () => importer.job,
      cancel: () => importer.cancel(),
      markSeen: (id) => importer.markSeen(id),
    },
    settings: {
      current: () => settings.current,
      replace: auth.mode === 'hosted' ? (raw) => settings.replace(raw) : undefined,
    },
    hosted: auth.mode === 'hosted',
    host: hostClient.available ? hostClient : undefined,
    publish: (event) => events.publish(event),
    saveFiles: new SaveFiles(collector),
    onProjectRemoved: () => {
      names.invalidate()
      library.sourceChanged()
    },
    uses,
    deleteProject: (request) =>
      assetsProjectDelete(
        {
          library,
          derived,
          gate,
          names,
          uploads,
          importing: () => importer.job,
          containsSource: async (id, dir) => sources.inProject(dir ?? (await names.dirOf(id)), id),
          collecting: (projectId) => collector.busy(projectId) || offline.running(projectId),
          uses,
        },
        request,
      ),
    onTurnStopped: (threadId) => collector.turnStopped(threadId),
    remote: {
      answer: async (body) => {
        if ((body.request as { catalog?: boolean } | null)?.catalog) await names.refresh()
        return answerRemoteRead(
          {
            library,
            tools: assetTools,
            originals,
            projectName: (id) => names.label(id)?.name ?? id,
            preview: (record, machine, offset) => remotePreviews.chunk(record, machine, offset),
            thumbnail: async (record) => {
              if (record.preservation && originals.path(record)) derived.ensure(record, true)
              const small = await derived.smallThumbnail(record)
              if (small) return small
              const full = derived.thumbnailFile(record)
              return existsSync(full) ? full : null
            },
          },
          body,
        )
      },
      list: async ({ project, ...filter }) =>
        projectCatalog(originals, await remoteAssets.list({ ...filter, catalog: true }), project ?? null),
      thumb: (machine, id) => remoteAssets.thumb(machine, id),
      preview: (machine, id, duration) => remoteAssets.preview(machine, id, duration),
    },
    storeRender: (projectId, request) => storeRender(renderStore, projectId, request),
    storeMade: (projectId, request) => storeMade({ ...renderStore, origins: madeOrigins }, projectId, request),
  }).fetch,
)

const remotePreviews = new RemotePreviews({ cacheDir, source: (record) => originals.require(record) })

const assetTools: AssetTools = {
  search: library,
  inspectDuration: async (id) => {
    const record = library.get(id)
    return !!record && (await originals.inspect(record)).duration !== null
  },
  matchingTranscripts: (filter, phrase) => transcriber.matching(library, filter, phrase),
  collections: () => library.collections.list(),
  detail: (id) => catalog.detail(id, false),
  uses: (id) => uses.view([id]),
  frames: async (id, times, width) => {
    const record = library.get(id)
    if (!record) return []
    return Promise.all(
      times.map(async (at) => {
        if (width === THUMB_WIDTH && at === thumbnailTime(record.duration)) {
          const cached = await readFile(derived.thumbnailFile(record)).catch(() => null)
          if (cached) return { at, data: cached.toString('base64'), compressed: false }
        }
        const frame = await frames.frame(record, at, width)
        if (!frame) return { at, data: null, compressed: false }
        const data = await readFile(frame.file).catch(() => null)
        return { at: frame.at, data: data ? data.toString('base64') : null, compressed: frame.compressed }
      }),
    )
  },
  still: async (id, side) => {
    const record = library.get(id)
    const still = record ? await frames.still(record, side) : null
    if (!still) return null
    const data = await readFile(still.file).catch(() => null)
    return data ? { at: 0, data: data.toString('base64'), compressed: still.compressed } : null
  },
  transcribe: async (id, waitMs) => {
    const record = library.get(id)
    return record ? transcriber.view(record, waitMs) : null
  },
  cutOf: (id) => voiceCuts.read(id),
  madeOf: (id) => madeOrigins.read(id),
  cutVoice: async (id, { segments, gap, name }, projectId) => {
    const record = library.get(id)
    if (!record) throw new Error(copyOf(mainCopy).noSuchAsset)
    const source = { id: record.id, file: originals.require(record) }
    const made = await cutVoice(source, segments, { gap, workDir: path.join(cacheDir, 'voice-cut') })
    try {
      const stored = await takeFile(
        { gate, ingest, known },
        {
          open: () => openFile(made.file),
          name,
          projectId,
          relativePath: null,
          kind: 'audio',
          label: copyOf(toolTitlesCopy).cutVoiceover,
        },
      )
      await voiceCuts.save(stored.record.id, made.cut)
      return { id: stored.record.id, name: stored.record.name, seconds: made.seconds, cut: made.cut }
    } finally {
      await made.discard()
    }
  },
  files: {
    cacheDir,
    record: (id) => {
      const record = library.get(id)
      return record ? { id: record.id, name: record.name, source: originals.require(record) } : null
    },
  },
  unreadable: async (id) => {
    const record = library.get(id)
    if (!record) return null
    if (!originals.path(record)) return 'ENOENT'
    return access(originals.require(record), fsConstants.R_OK).then(
      () => null,
      (error: NodeJS.ErrnoException) => error.code ?? error.message,
    )
  },
  save: {
    inWorktree: async (threadId) => {
      const thread = await hostClient.thread(threadId).catch(() => null)
      return thread ? thread.worktree !== null : null
    },
    run: async (projectId, paths, threadId, waitMs) => {
      const job = await collector.run(projectId, paths, threadId)
      return (await collector.wait(job.id, waitMs)) ?? job
    },
  },
  resolveProject: async (text) => {
    await names.refresh()
    return names.findByName(text)
  },
  remote: hostClient.available ? remoteAssets : undefined,
}

const handleMcp =
  auth.mode === 'hosted' ? getRequestListener(createMcpHandler(assetTools, PLUGIN_PROJECT_HEADER)) : null

async function patchUpload(req: IncomingMessage, res: ServerResponse, id: string) {
  const offset = Number(req.headers[UPLOAD_OFFSET_HEADER])
  if (!Number.isInteger(offset) || offset < 0) {
    await drain(req)
    const body: UploadPatchResponse = {
      ok: false,
      reason: 'offset',
      error: copyOf(mainCopy).needHeader(UPLOAD_OFFSET_HEADER),
      session: null,
    }
    return sendJson(res, 200, body)
  }
  const device = req.headers[PLUGIN_DEVICE_HEADER]
  const scope = peerScopeOf(typeof device === 'string' ? device : null)
  if (scope && !uploads.ownsItem(scope, id)) {
    await drain(req)
    const body: UploadPatchResponse = { ok: false, reason: 'gone', error: UPLOAD_GONE(), session: null }
    return sendJson(res, 200, body)
  }
  const sender = req.headers[UPLOAD_SENDER_HEADER]
  const result = await uploads.append(
    id,
    offset,
    req,
    typeof device === 'string' && device ? device : LOCAL_DEVICE,
    typeof sender === 'string' ? sender : null,
  )
  const body: UploadPatchResponse = result.ok
    ? { ok: true, session: result.session, asset: result.record ? await catalog.itemOf(result.record) : null }
    : result
  sendJson(res, 200, body)
}

function downloadName(name: string, ext: string) {
  return ext && !name.toLowerCase().endsWith(ext) ? `${name}${ext}` : name
}

async function serveAssetFile(req: IncomingMessage, res: ServerResponse, id: string, what: string, query: string) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'method not allowed')
  const assetId = decodeSegment(id)
  if (assetId === null) return sendText(res, 400, copyOf(mainCopy).badPath)
  const record = library.get(assetId)
  if (!record && what !== 'file') {
    res.writeHead(204, { 'Cache-Control': 'no-store' })
    res.end()
    return
  }
  if (!record) return sendText(res, 404, copyOf(mainCopy).noSuchAsset)
  if (what === 'frame') {
    const params = new URLSearchParams(query)
    const at = Number(params.get('t') ?? 0)
    const size = frameSize(isSmallAssetSize(params.get(ASSET_SIZE_QUERY)), params.get('w'))
    const small = Number.isFinite(at) ? await frames.frame(record, at, size.width, size.format) : null
    const fallback = !small && Number.isFinite(at) && size.format === 'webp'
    const frame = small ?? (fallback ? await frames.frame(record, at, frameWidth(null)) : null)
    if (!frame) {
      res.writeHead(204, { 'Cache-Control': 'no-store' })
      res.end()
      return
    }
    return sendFile(req, res, frame.file, {
      mimeType: mimeOf(path.extname(frame.file)),
      etag: `f-${path.basename(frame.file)}`,
      immutable: !fallback,
    })
  }
  if (what === 'file' || (what === 'thumbnail' && record.ext === '.svg')) {
    if (gate.moving) {
      res.writeHead(503, { 'Retry-After': '5', 'Cache-Control': 'no-store' })
      res.end(STORAGE_MOVING())
      return
    }
    const external = record.preservation === 'external'
    const opened = external ? await originals.openExternal(record) : null
    if (external && !opened) {
      res.writeHead(204, { 'Cache-Control': 'no-store' })
      res.end()
      return
    }
    try {
      const download = what === 'file' && new URLSearchParams(query).has('download')
      return await sendFile(req, res, opened?.file ?? gate.path(record.fileKey), {
        mimeType: record.mimeType,
        etag: `o-${record.hash}`,
        immutable: !external,
        opened: opened ?? undefined,
        downloadName: download ? downloadName(record.name, record.ext) : undefined,
        signal: gate.readSignal(),
      })
    } finally {
      await opened?.close()
    }
  }
  const wantSmall = what === 'thumbnail' && isSmallAssetSize(new URLSearchParams(query).get(ASSET_SIZE_QUERY))
  const small = wantSmall ? await derived.smallThumbnail(record) : null
  const file = small ?? (what === 'preview' ? derived.previewFile(record) : derived.thumbnailFile(record))
  if (!existsSync(file)) {
    res.writeHead(204, { 'Cache-Control': 'no-store' })
    res.end()
    return
  }
  return sendFile(req, res, file, {
    mimeType: mimeOf(path.extname(file)),
    etag: `d-${path.basename(file)}`,
    immutable: !wantSmall || small !== null,
  })
}

const httpServer = createServer()
const devPages = pluginDevEnabled(auth.mode, process.env)
  ? serveDevPages({
      tools: () => import('vite'),
      pluginDir,
      plugin: 'assets',
      base,
      cacheDir,
      bundled: auth.mode === 'hosted',
    })
  : null
await devPages?.ready()
const page = getRequestListener(builtPluginPage(base, 'assets', (file) => readFile(path.join(pluginDir, 'dist', file))))

const rawRoutes = { patchUpload, previewFile: (machine: string, id: string) => remoteAssets.previewFile(machine, id) }

httpServer.on('request', (req, res) => {
  const decision = checkRequest(gateRequestOf(req), auth)
  if (decision.kind === 'deny') return sendText(res, decision.status, decision.message)
  if (decision.kind === 'redirect') {
    res.writeHead(302, { Location: decision.location, 'Set-Cookie': decision.setCookie, 'Cache-Control': 'no-store' })
    res.end()
    return
  }
  const inner = stripBase(req.url ?? '/', base)
  if (inner === null) return devPages ? devPages.handle(req, res) : sendText(res, 404, 'not found')
  const { pathname, query } = splitUrl(inner)
  const file = FILE_ROUTE.exec(pathname)
  if (file?.[1] && file[2]) {
    serveAssetFile(req, res, file[1], file[2], query).catch((error: Error) => fail(res, error))
    return
  }
  if (handleRawRoute(req, res, pathname, rawRoutes)) return
  if (isUnder(inner, 'api')) {
    req.url = inner
    writes.handle(req, res, () => handleApi(req, res))
    return
  }
  if (isUnder(inner, MCP_PATH)) {
    if (!handleMcp) return sendText(res, 404, copyOf(mainCopy).toolsHostedOnly)
    req.url = inner
    handleMcp(req, res)
    return
  }
  if (devPages) devPages.handle(req, res)
  else page(req, res)
})

httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) =>
  routeUpgrade(req, socket, head, {
    auth,
    base,
    events: eventSockets,
    hmr: (hmrReq, hmrSocket, hmrHead) => {
      if (devPages) devPages.upgrade(hmrReq, hmrSocket, hmrHead)
      else hmrSocket.destroy()
    },
  }),
)

httpServer.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? copyOf(mainCopy).portInUse(port) : error)
  process.exit(1)
})

httpServer.listen(port, host, () => {
  if (auth.mode === 'standalone') console.log(copyOf(mainCopy).url(host, port, base, auth.token))
  else console.log(copyOf(mainCopy).hosted(port, base))
  console.log(copyOf(mainCopy).storage(gate.root, gate.moving))
  console.log(copyOf(mainCopy).dataDir(dataDir))
  console.log(copyOf(mainCopy).cacheDir(cacheDir))
  sources.start()
  derived.ensureAll(library.all())
  if (!gate.moving) void uploads.sweep()
  sweepParts()
  void names.refresh()
})

function sweepParts() {
  void sweepStaleParts(gate).catch(() => {})
}
setInterval(() => {
  if (!gate.moving) void uploads.sweep().catch(() => {})
}, STALE_PART_MS).unref()
setInterval(sweepParts, STALE_PART_MS).unref()

let stopping = false
async function shutdown() {
  if (stopping) return
  stopping = true
  eventSockets.close()
  transcriber.close()
  sources.close()
  importer.cancel()
  await Promise.allSettled([derived.close(), collector.close(), importer.whenIdle()])
  await devPages?.close()
  httpServer.close()
  db.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
