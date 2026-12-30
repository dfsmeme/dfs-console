import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { copyOf, envLanguage, PLUGIN_TOKEN_ENV, setAmbientLanguage } from '@dfs/contracts'
import { builtPluginPage, pluginDevEnabled } from '@dfs/contracts/plugin-page'
import { WriteGuard } from '@dfs/contracts/write-guard'
import { type AuthConfig, generateToken } from '@dfs/plugin-server/auth'
import { cacheDirFrom, dataDirFrom, hostUrlFrom } from '@dfs/plugin-server/config'
import { migrateOnly } from '@dfs/plugin-server/database'
import { serveDevPages } from '@dfs/plugin-server/dev-pages'
import { EventSockets } from '@dfs/plugin-server/event-socket'
import { EventHub } from '@dfs/plugin-server/events'
import { servePluginFront } from '@dfs/plugin-server/front'
import { itemsNotice } from '@dfs/plugin-server/items'
import { normalizeBase } from '@dfs/plugin-server/routing'
import { WorkTracker } from '@dfs/plugin-server/work'
import { getRequestListener } from '@hono/node-server'
import type { ServerEvent } from '../shared/api.ts'
import { PLUGIN_API_VERSION } from '../shared/api.ts'
import { createApp } from './app.ts'
import { Blobs } from './blobs.ts'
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

migrateOnly('styles', openDatabase)
migrateOnly('effects', openEffectsDatabase)
const writes = new WriteGuard({ name: 'styles', api: PLUGIN_API_VERSION })

const listenHost = '127.0.0.1'
const USAGE = (): string => copyOf(mainCopy).usage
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
const dataDir = dataDirFrom(process.env, PLUGIN.id)
const cacheDir = cacheDirFrom(process.env, PLUGIN.id)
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

const httpServer = createServer()
const devPages = pluginDevEnabled(auth.mode, process.env)
  ? serveDevPages({
      tools: () => import('vite'),
      pluginDir,
      plugin: 'styles',
      base,
      cacheDir,
      viteCacheDir,
      bundled: auth.mode === 'hosted',
    })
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
  toolsRefused: () => copyOf(mainCopy).toolsHostedOnly,
  page,
  devPages,
})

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
  await devPages?.close()
  httpServer.close()
  db.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
