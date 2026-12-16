import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import type { Duplex } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { copyOf, envLanguage, PLUGIN_TOKEN_ENV, setAmbientLanguage } from '@dfs/contracts'
import { builtPluginPage, pluginDevEnabled } from '@dfs/contracts/plugin-page'
import { WriteGuard } from '@dfs/contracts/write-guard'
import { type AuthConfig, checkRequest, gateRequestOf, generateToken } from '@dfs/plugin-server/auth'
import { EventSockets, routeUpgrade } from '@dfs/plugin-server/event-socket'
import { EventHub } from '@dfs/plugin-server/events'
import { itemsNotice } from '@dfs/plugin-server/items'
import {
  isUnder,
  linkedPackageDir,
  normalizeBase,
  storeRootOf,
  stripBase,
  viteAllowList,
} from '@dfs/plugin-server/routing'
import { WorkTracker } from '@dfs/plugin-server/work'
import { getRequestListener } from '@hono/node-server'
import type { ServerEvent } from '../shared/api.ts'
import { PLUGIN_API_VERSION } from '../shared/api.ts'
import { createApp } from './app.ts'
import { Blobs } from './blobs.ts'
import { cacheDirFrom, dataDirFrom, hostUrlFrom } from './config.ts'
import { mainCopy } from './copy/main.ts'
import { DB_FILE, openDatabase } from './db.ts'
import { Drafts } from './drafts.ts'
import { EFFECTS_DB_FILE, EffectLibrary, openEffectsDatabase } from './effects/library.ts'
import { EffectService } from './effects/service.ts'
import { HostClient } from './host-client.ts'
import { Importer } from './importer.ts'
import { Library } from './library.ts'
import { createMcpHandler } from './mcp.ts'
import { Media } from './media.ts'
import { migrate } from './migrate.ts'
import { HostOrigins } from './origins.ts'
import { PLUGIN } from './plugin.ts'
import { ProjectDirs } from './project-files.ts'
import { ProjectStyle } from './project-style.ts'
import { Shelf } from './shelf.ts'
import { Stages } from './stages.ts'
import { StyleUses } from './uses.ts'

const writes = new WriteGuard({ name: 'styles', api: PLUGIN_API_VERSION })

const listenHost = '127.0.0.1'
const USAGE = (): string => copyOf(mainCopy).usage
const MCP_PATH = 'mcp'
const EFFECTS_DIR = 'effects'

const { values } = parseArgs({ options: { port: { type: 'string' }, base: { type: 'string' } }, strict: true })
const port = Number(values.port ?? process.env.PORT ?? 9019)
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

const pluginDir = fileURLToPath(new URL('..', import.meta.url))
const dataDir = dataDirFrom(process.env)
const cacheDir = cacheDirFrom(process.env)
const viteCacheDir = path.join(cacheDir, 'vite')

const events = new EventHub<ServerEvent>()
const db = openDatabase(path.join(dataDir, DB_FILE))
const blobs = new Blobs(dataDir)
blobs.clearTemp()
const library = new Library({ db, blobs })
try {
  const migrated = migrate(db, library, dataDir)
  if (migrated?.added) console.log(copyOf(mainCopy).migrated(migrated.source === 'prompts', migrated.added))
} catch (error) {
  console.error(copyOf(mainCopy).legacyUnreadable(dataDir, (error as Error).message))
  process.exit(1)
}
try {
  const started = library.startHistory()
  if (started) console.log(copyOf(mainCopy).historyStarted(started))
} catch (error) {
  console.error(copyOf(mainCopy).historyFailed((error as Error).message))
}
try {
  const filled = library.fillOriginals()
  if (filled.styles) console.log(copyOf(mainCopy).originalsSaved(filled.styles))
} catch (error) {
  console.error(copyOf(mainCopy).originalsFailed((error as Error).message))
}
const host = new HostClient({ hostUrl: hostUrlFrom(process.env), token: pluginToken ?? null })
const uses = new StyleUses(host)
const stages = new Stages(host)
const media = new Media({ cacheDir, blobs })
const drafts = new Drafts({ db, library, media })
const importer = new Importer(library, drafts, media)
const effectBlobs = new Blobs(path.join(dataDir, EFFECTS_DIR))
effectBlobs.clearTemp()
const effectLibrary = new EffectLibrary({
  db: openEffectsDatabase(path.join(dataDir, EFFECTS_DIR, EFFECTS_DB_FILE)),
  blobs: effectBlobs,
})
const effects = new EffectService({
  library: effectLibrary,
  media: new Media({ cacheDir: path.join(cacheDir, EFFECTS_DIR), blobs: effectBlobs }),
  cacheDir,
})
const work = new WorkTracker()
work.add(() => (effects.trying ? ['trial'] : []))

const shelf = new Shelf({ db, library, drafts, effects: effectLibrary, uses })

function stylesEvent(): ServerEvent {
  return { type: 'styles', revision: library.revision }
}

library.onChange(() => events.publish(stylesEvent()))
library.onChange(itemsNotice({ hostUrl: hostUrlFrom(process.env), token: pluginToken ?? null, projectId: null }))
effectLibrary.onChange(() => events.publish({ type: 'effects', revision: effectLibrary.revision }))
const eventSockets = new EventSockets({ events, snapshot: () => [stylesEvent()] })

const origins = new HostOrigins(host)
const handleApi = getRequestListener(
  createApp({
    library,
    drafts,
    importer,
    stages,
    shelf,
    projectStyle: new ProjectStyle(host),
    media,
    effects,
    work,
    ...(auth.mode === 'hosted' ? { threads: origins } : {}),
  }).fetch,
)
const handleMcp =
  auth.mode === 'hosted'
    ? getRequestListener(
        createMcpHandler({
          library,
          drafts,
          media,
          stages,
          projects: new ProjectDirs(host),
          origins,
          effects: { effects, host, projects: new ProjectDirs(host), origins },
        }),
      )
    : null

function sendText(res: ServerResponse, status: number, text: string) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(text)
}

const httpServer = createServer()
const hmrGate = createServer()
const dev = pluginDevEnabled(auth.mode, process.env)
const vite = dev
  ? await (await import('vite')).createServer({
      configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
      base,
      appType: 'spa',
      cacheDir: viteCacheDir,
      server: {
        middlewareMode: true,
        hmr: { overlay: false },
        ws: { server: hmrGate },
        fs: {
          allow: viteAllowList([
            pluginDir,
            storeRootOf(pluginDir),
            linkedPackageDir(pluginDir, '@dfs/contracts'),
            linkedPackageDir(pluginDir, '@dfs/ui'),
            viteCacheDir,
          ]),
        },
      },
    })
  : null
const page = getRequestListener(builtPluginPage(base, 'styles', (file) => readFile(path.join(pluginDir, 'dist', file))))

httpServer.on('request', (req: IncomingMessage, res: ServerResponse) => {
  const decision = checkRequest(gateRequestOf(req), auth)
  if (decision.kind === 'deny') return sendText(res, decision.status, decision.message)
  if (decision.kind === 'redirect') {
    res.writeHead(302, { Location: decision.location, 'Set-Cookie': decision.setCookie, 'Cache-Control': 'no-store' })
    res.end()
    return
  }
  const inner = stripBase(req.url ?? '/', base)
  if (inner === null) return vite ? vite.middlewares(req, res) : sendText(res, 404, 'not found')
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
  if (vite) vite.middlewares(req, res)
  else page(req, res)
})

httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) =>
  routeUpgrade(req, socket, head, {
    auth,
    base,
    events: eventSockets,
    hmr: (hmrReq, hmrSocket, hmrHead) => {
      if (vite) hmrGate.emit('upgrade', hmrReq, hmrSocket, hmrHead)
      else hmrSocket.destroy()
    },
  }),
)

httpServer.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? copyOf(mainCopy).portInUse(port) : error)
  process.exit(1)
})

httpServer.listen(port, listenHost, () => {
  if (auth.mode === 'standalone') console.log(copyOf(mainCopy).url(listenHost, port, base, auth.token))
  else console.log(copyOf(mainCopy).hosted(port, base))
  console.log(copyOf(mainCopy).dataDir(dataDir))
  console.log(copyOf(mainCopy).cacheDir(cacheDir))
})

let stopping = false
async function shutdown() {
  if (stopping) return
  stopping = true
  eventSockets.close()
  await vite?.close().catch(() => {})
  httpServer.close()
  db.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
