import { createServer } from 'node:http'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { copyOf, PLUGIN_TOKEN_ENV, parsePluginBase } from '@dfs/contracts'
import { checkRequest, gateRequestOf } from '@dfs/plugin-server/auth'
import { itemUsesRoute } from '@dfs/plugin-server/items'
import { isUnder, normalizeBase, stripBase } from '@dfs/plugin-server/routing'
import { getRequestListener } from '@hono/node-server'
import { Hono } from 'hono'
import { ASSET_USES_PATH, assetUses } from './asset-uses.ts'
import { dataDirFrom } from './config.ts'
import { deleteOnlyCopy } from './copy/delete-only.ts'
import { DB_FILE, openDatabase, Store } from './db.ts'
import { PLUGIN } from './plugin.ts'
import { projectDeleteRoute, shotListProjectDelete } from './project-delete.ts'

const host = '127.0.0.1'
const { values } = parseArgs({
  options: { repo: { type: 'string' }, port: { type: 'string' }, base: { type: 'string' } },
  strict: true,
})
const port = Number(values.port)
const base = normalizeBase(values.base)
const token = process.env[PLUGIN_TOKEN_ENV]
delete process.env[PLUGIN_TOKEN_ENV]
const projectId = base === null ? null : (parsePluginBase(base)?.projectId ?? null)
if (!token || base === null || !projectId || !Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error((): string => copyOf(deleteOnlyCopy).onlyHosted)
  process.exit(2)
}

const db = openDatabase(path.join(dataDirFrom(process.env), DB_FILE))
const store = new Store(db, projectId)
const app = new Hono()
  .basePath('/api')
  .get('/health', (c) => c.json({ ok: true }))
  .post(ASSET_USES_PATH, itemUsesRoute(assetUses(db)))
  .post(
    '/project-delete',
    projectDeleteRoute((request) => shotListProjectDelete(store, projectId, request)),
  )
const handleApi = getRequestListener(app.fetch)

const server = createServer((req, res) => {
  const decision = checkRequest(gateRequestOf(req), { plugin: PLUGIN, mode: 'hosted', token })
  const inner = stripBase(req.url ?? '/', base)
  if (decision.kind !== 'allow' || inner === null || !isUnder(inner, 'api')) {
    res.writeHead(decision.kind === 'deny' ? decision.status : 404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end(decision.kind === 'deny' ? decision.message : copyOf(deleteOnlyCopy).onlyDelete)
    return
  }
  req.url = inner
  handleApi(req, res)
})

server.listen(port, host, () => console.log(copyOf(deleteOnlyCopy).started(projectId, port)))

function shutdown() {
  server.close()
  db.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
