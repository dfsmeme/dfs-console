import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { copyOf, envLanguage, PLUGIN_TOKEN_ENV, setAmbientLanguage } from '@dfs/contracts'
import { builtPluginPage, pluginDevEnabled } from '@dfs/contracts/plugin-page'
import { WriteGuard } from '@dfs/contracts/write-guard'
import { assetAdopter } from '@dfs/plugin-server/adopt'
import { type AuthConfig, generateToken } from '@dfs/plugin-server/auth'
import { cacheDirFrom, dataDirFrom, hostUrlFrom } from '@dfs/plugin-server/config'
import { serveDevPages } from '@dfs/plugin-server/dev-pages'
import { EventSockets } from '@dfs/plugin-server/event-socket'
import { EventHub } from '@dfs/plugin-server/events'
import { servePluginFront } from '@dfs/plugin-server/front'
import { LibraryClient } from '@dfs/plugin-server/host-client'
import { itemsNotice, itemUsesRoute } from '@dfs/plugin-server/items'
import { Media } from '@dfs/plugin-server/media'
import { projectIdFrom } from '@dfs/plugin-server/project-files'
import { normalizeBase } from '@dfs/plugin-server/routing'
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

const httpServer = createServer()
const devPages = pluginDevEnabled(auth.mode, process.env)
  ? serveDevPages({ tools: () => import('vite'), pluginDir, plugin: PLUGIN.id, base, cacheDir, bundled: false })
  : null
await devPages?.ready()
const page = getRequestListener(
  builtPluginPage(base, PLUGIN.id, (file) => readFile(path.join(pluginDir, 'dist', file))),
)

servePluginFront(httpServer, {
  auth,
  base,
  writes,
  events: eventSockets,
  api: handleApi,
  mcp: handleMcp,
  toolsRefused: () => copyOf(mainCopy).toolsHosted,
  page,
  devPages,
})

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
  await devPages?.close()
  httpServer.close()
  db.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
