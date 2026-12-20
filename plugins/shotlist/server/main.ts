import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import type { Duplex } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { copyOf, envLanguage, PLUGIN_TOKEN_ENV, setAmbientLanguage } from '@dfs/contracts'
import { builtPluginPage, pluginDevEnabled } from '@dfs/contracts/plugin-page'
import { WriteGuard } from '@dfs/contracts/write-guard'
import { assetAdopter } from '@dfs/plugin-server/adopt'
import { type AuthConfig, checkRequest, gateRequestOf, generateToken } from '@dfs/plugin-server/auth'
import { cacheDirFrom, dataDirFrom, hostUrlFrom } from '@dfs/plugin-server/config'
import { EventSockets, routeUpgrade } from '@dfs/plugin-server/event-socket'
import { EventHub } from '@dfs/plugin-server/events'
import { LibraryClient } from '@dfs/plugin-server/host-client'
import { itemsNotice, itemUsesRoute } from '@dfs/plugin-server/items'
import { Media } from '@dfs/plugin-server/media'
import { projectIdFrom } from '@dfs/plugin-server/project-files'
import {
  isUnder,
  linkedPackageDir,
  normalizeBase,
  storeRootOf,
  stripBase,
  viteAllowList,
} from '@dfs/plugin-server/routing'
import { getRequestListener } from '@hono/node-server'
import type { ServerEvent } from '../shared/api.ts'
import { PLUGIN_API_VERSION } from '../shared/api.ts'
import { createApp } from './app.ts'
import { ASSET_USES_PATH, assetUses } from './asset-uses.ts'
import { mainCopy } from './copy/main.ts'
import { DB_FILE, openDatabase } from './db.ts'
import { FrameBlocks } from './frame-blocks.ts'
import { FrameThumbs } from './frame-thumbs.ts'
import { STANDALONE_LIBRARY, StoryboardClient, StylesClient } from './host-client.ts'
import { createMcpHandler } from './mcp.ts'
import { PLUGIN } from './plugin.ts'
import { Service } from './service.ts'
import { ChromeSnapshots } from './snapshots.ts'

const writes = new WriteGuard({ name: 'shotlist', api: PLUGIN_API_VERSION })

const host = '127.0.0.1'
const USAGE = (): string => copyOf(mainCopy).usage
const MCP_PATH = 'mcp'

const { values } = parseArgs({
  options: { repo: { type: 'string' }, port: { type: 'string' }, base: { type: 'string' } },
  strict: true,
})
const port = Number(values.port ?? process.env.PORT)
const base = normalizeBase(values.base)
if (!values.repo || !Number.isInteger(port) || port <= 0 || port > 65535 || base === null) {
  console.error(USAGE())
  process.exit(2)
}
const repoDir = path.resolve(values.repo)

setAmbientLanguage(envLanguage(process.env))
const pluginToken = process.env[PLUGIN_TOKEN_ENV]
delete process.env[PLUGIN_TOKEN_ENV]
const auth: AuthConfig = pluginToken
  ? { plugin: PLUGIN, mode: 'hosted', token: pluginToken }
  : { plugin: PLUGIN, mode: 'standalone', token: generateToken(), port }

const dataDir = dataDirFrom(process.env, PLUGIN.id)
const cacheDir = cacheDirFrom(process.env, PLUGIN.id)
const pluginDir = fileURLToPath(new URL('..', import.meta.url))
const projectId = projectIdFrom(base, repoDir)
const db = openDatabase(path.join(dataDir, DB_FILE))
const hostOptions = { hostUrl: hostUrlFrom(process.env), token: pluginToken ?? null }
const library = new LibraryClient(hostOptions, STANDALONE_LIBRARY)
const media = new Media({
  forSnapshots: true,
  projectDir: repoDir,
  cacheDir,
  library,
  side: () => Math.max(service.board.width, service.board.height),
})
const snapshots = new ChromeSnapshots({
  cacheDir,
  media: async (url) => app.fetch(new Request(url)),
})
const service = new Service({
  projectDir: repoDir,
  projectId,
  db,
  library,
  styles: new StylesClient(hostOptions),
  storyboard: new StoryboardClient(hostOptions, projectId),
  snapshots,
  blocks: new FrameBlocks(cacheDir),
  adopt: assetAdopter({ ...hostOptions, projectId }),
})
const thumbs = new FrameThumbs({ source: service, cacheDir })
const app = createApp({ service, library, media, thumbs, base })
app.post(ASSET_USES_PATH, itemUsesRoute(assetUses(db)))
const events = new EventHub<ServerEvent>()
service.subscribe((stamp) => events.publish({ type: 'changed', stamp }))
service.subscribe(itemsNotice({ ...hostOptions, projectId }))

function snapshot(): ServerEvent[] {
  return [{ type: 'changed', stamp: service.stamp }]
}

const eventSockets = new EventSockets({ events, snapshot })
const handleApi = getRequestListener(app.fetch)
const handleMcp = auth.mode === 'hosted' ? getRequestListener(createMcpHandler(service)) : null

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
          ]),
        },
      },
    })
  : null
const page = getRequestListener(
  builtPluginPage(base, 'shotlist', (file) => readFile(path.join(pluginDir, 'dist', file))),
)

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
    if (!handleMcp) return sendText(res, 404, copyOf(mainCopy).toolsHosted)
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
  console.error(error.code === 'EADDRINUSE' ? copyOf(mainCopy).portTaken(port) : error)
  process.exit(1)
})

httpServer.listen(port, host, () => {
  if (auth.mode === 'standalone') console.log(copyOf(mainCopy).url(host, port, base, auth.token))
  else console.log(copyOf(mainCopy).hosted(port, base))
  console.log(copyOf(mainCopy).projectDir(repoDir))
  console.log(copyOf(mainCopy).project(projectId ?? null))
  console.log(copyOf(mainCopy).dataDir(dataDir))
  service.start()
  void service.whenIdle().then(() => thumbs.watch())
})

let stopping = false
async function shutdown() {
  if (stopping) return
  stopping = true
  service.stop()
  eventSockets.close()
  thumbs.close()
  await service.whenIdle().catch(() => {})
  await snapshots.close().catch(() => {})
  await vite?.close().catch(() => {})
  httpServer.close()
  db.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
