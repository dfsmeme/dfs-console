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
import { normalizeBase } from '@dfs/plugin-server/routing'
import { WorkTracker } from '@dfs/plugin-server/work'
import { getRequestListener } from '@hono/node-server'
import { PLUGIN_API_VERSION, type ServerEvent } from '../shared/api.ts'
import { createApp } from './app.ts'
import { Bench } from './bench.ts'
import { Collector } from './collector.ts'
import { mainCopy } from './copy/main.ts'
import { DB_FILE, openDatabase } from './db.ts'
import { Host } from './host.ts'
import { Leads } from './leads.ts'
import { createMcpHandler } from './mcp.ts'
import { Notes } from './notes.ts'
import { PLUGIN } from './plugin.ts'
import { hostScreener } from './screening.ts'
import { Topics } from './topics.ts'

migrateOnly('topics', openDatabase)
const writes = new WriteGuard({ name: 'topics', api: PLUGIN_API_VERSION })
const listenHost = '127.0.0.1'

const { values } = parseArgs({ options: { port: { type: 'string' }, base: { type: 'string' } }, strict: true })
const port = Number(values.port ?? process.env.PORT)
const base = normalizeBase(values.base)
if (!Number.isInteger(port) || port <= 0 || port > 65535 || base === null) {
  console.error(copyOf(mainCopy).usage)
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

const db = openDatabase(path.join(dataDir, DB_FILE))
const hostOptions = { hostUrl: hostUrlFrom(process.env), token: pluginToken ?? null }
const host = new Host(hostOptions)
const leads = new Leads(db)
const topics = new Topics(db, leads)
const notes = new Notes(db)
const bench = new Bench()
const collector = new Collector({ leads, screen: hostScreener(hostOptions) })
const work = new WorkTracker()
work.add(() => (bench.busy ? ['render'] : []))
work.add(() => (collector.running ? ['write'] : []))

const events = new EventHub<ServerEvent>()
const leadsEvent = (): ServerEvent => ({ type: 'leads', revision: leads.revision })
const topicsEvent = (): ServerEvent => ({ type: 'topics', revision: topics.revision })
leads.onChange(() => events.publish(leadsEvent()))
topics.onChange(() => events.publish(topicsEvent()))
const eventSockets = new EventSockets({ events, snapshot: () => [leadsEvent(), topicsEvent()] })

const hosted = auth.mode === 'hosted'
const handleApi = getRequestListener(createApp({ leads, topics, notes, collector, host, work, hosted }).fetch)
const handleMcp = hosted ? getRequestListener(createMcpHandler({ leads, topics, notes, bench, host })) : null

const httpServer = createServer()
const devPages = pluginDevEnabled(auth.mode, process.env)
  ? serveDevPages({
      tools: () => import('vite'),
      pluginDir,
      plugin: PLUGIN.id,
      base,
      cacheDir,
      viteCacheDir: path.join(cacheDir, 'vite'),
      bundled: hosted,
    })
  : null
await devPages?.ready()

servePluginFront(httpServer, {
  auth,
  base,
  writes,
  events: eventSockets,
  api: handleApi,
  mcp: handleMcp,
  toolsRefused: () => copyOf(mainCopy).toolsHostedOnly,
  page: getRequestListener(builtPluginPage(base, PLUGIN.id, (file) => readFile(path.join(pluginDir, 'dist', file)))),
  devPages,
})

httpServer.on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? copyOf(mainCopy).portInUse(port) : error)
  process.exit(1)
})

httpServer.listen(port, listenHost, () => {
  if (auth.mode === 'standalone')
    console.log(copyOf(mainCopy).url(`http://${listenHost}:${port}${base}?token=${auth.token}`))
  else console.log(copyOf(mainCopy).hosted(port, base))
  console.log(copyOf(mainCopy).dataDir(dataDir))
})

let stopping = false
async function shutdown() {
  if (stopping) return
  stopping = true
  eventSockets.close()
  httpServer.close()
  await Promise.all([bench.close(), devPages?.close()])
  db.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
