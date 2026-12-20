import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import type { Duplex } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import {
  copyOf,
  HOST_REMOTE_RENDERS_PATH,
  PLUGIN_HOST_URL_ENV,
  PLUGIN_REMOTE_RENDERS_ENV,
  PLUGIN_TOKEN_ENV,
  type RemoteRenderAction,
  type RemoteRendersReply,
  type RemoteRendersRequest,
} from '@dfs/contracts'
import { builtPluginPage } from '@dfs/contracts/plugin-page'
import { type AuthConfig, checkRequest, gateRequestOf } from '@dfs/plugin-server/auth'
import { EventSockets, routeUpgrade } from '@dfs/plugin-server/event-socket'
import { EventHub } from '@dfs/plugin-server/events'
import { isUnder, normalizeBase, splitUrl, stripBase } from '@dfs/plugin-server/routing'
import { getRequestListener } from '@hono/node-server'
import { Hono } from 'hono'
import type { EnginesState, ServerEvent } from '../shared/api.ts'
import { NO_ENGINE_SLUG } from '../shared/engines.ts'
import type {
  RenderActionResponse,
  RenderCompositionsResponse,
  RendersState,
  StartRenderResponse,
} from '../shared/renders.ts'
import { RENDERS_PATH } from '../shared/renders.ts'
import { remoteRendersCopy } from './copy/remote-renders.ts'
import { ENGINE_PREFIXES } from './engines.ts'
import { HostClient } from './host-client.ts'
import { HOST_PAGE_POLICY } from './hyperframes-page.ts'
import { PLUGIN } from './plugin.ts'
import { orderedRenderRefresh } from './renders/host.ts'
import { type RendersApi, renderRoutes } from './renders/routes.ts'

const host = '127.0.0.1'
const POLL_MS = 1500
const HOST_PATHS = new Set(['/api/health', '/api/work', '/api/host-events'])
const editorDir = fileURLToPath(new URL('..', import.meta.url))
const say = () => copyOf(remoteRendersCopy)

const { values } = parseArgs({
  options: { repo: { type: 'string' }, port: { type: 'string' }, base: { type: 'string' } },
  strict: true,
})
const port = Number(values.port)
const base = normalizeBase(values.base)
const token = process.env[PLUGIN_TOKEN_ENV]
const hostUrl = process.env[PLUGIN_HOST_URL_ENV]
const machine = (process.env[PLUGIN_REMOTE_RENDERS_ENV] ?? '').slice(0, 80)
delete process.env[PLUGIN_TOKEN_ENV]
delete process.env[PLUGIN_HOST_URL_ENV]
if (!token || !hostUrl || !machine || base === null || !Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error(say().onlyHosted)
  process.exit(2)
}
const uiBase = `${base}${ENGINE_PREFIXES.hyperframes}/`
const auth: AuthConfig = { plugin: PLUGIN, mode: 'hosted', token }
const hostClient = new HostClient({ hostUrl, token })

async function ask<T>(action: RemoteRenderAction, extra: Omit<RemoteRendersRequest, 'action'> = {}) {
  let reply: RemoteRendersReply
  try {
    const res = await hostClient.host(HOST_REMOTE_RENDERS_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, ...extra }),
    })
    reply = (await res.json()) as RemoteRendersReply
  } catch (error) {
    return { ok: false as const, error: say().noAnswer((error as Error).message) }
  }
  return reply.ok ? { ok: true as const, value: reply.value as T } : { ok: false as const, error: reply.error }
}

const events = new EventHub<ServerEvent>()
let latest: RendersState | null = null
let engines: EnginesState | null = null
let problem: string | null = null
let shown = ''

function current(): RendersState {
  const fallback: RendersState = {
    active: null,
    records: [],
    nextRound: 1,
    defaultName: '',
    projectName: '',
    targets: [],
    settings: { resolution: null, fps: null, quality: null, loudness: null },
    library: false,
    lastDone: null,
  }
  return { ...(latest ?? fallback), library: false, remote: { machine, problem } }
}

const refresh = orderedRenderRefresh(
  () => ask<{ renders: RendersState; engines: EnginesState | null }>('state'),
  (answer) => {
    if (answer.ok) {
      latest = answer.value.renders
      engines = answer.value.engines
      problem = null
    } else problem = answer.error
    const state = current()
    const text = JSON.stringify(state)
    if (text === shown) return
    shown = text
    events.publish({ type: 'renders', state })
    if (engines) events.publish({ type: 'engines', state: engines })
  },
)

const manager = {
  load: () => refresh(),
  state: () => current(),
  start: async (request: unknown) => {
    const answer = await ask<StartRenderResponse>('start', { request })
    void refresh()
    return answer.ok ? answer.value : { ok: false as const, error: answer.error }
  },
  cancel: async () => {
    const answer = await ask<RenderActionResponse>('cancel')
    void refresh()
    return answer.ok ? answer.value : { ok: false as const, error: answer.error }
  },
  storeRecord: async () => ({ ok: false as const, error: say().storeThere(machine) }),
  logText: async (id: string) => {
    const answer = await ask<string | null>('log', { id })
    return answer.ok ? answer.value : null
  },
  outPath: () => null,
  thumbnail: async (id: string) => {
    const answer = await ask<string | null>('thumbnail', { id })
    return answer.ok && answer.value ? Buffer.from(answer.value, 'base64') : null
  },
}

const rendersApi: RendersApi = {
  manager: manager as unknown as RendersApi['manager'],
  compositions: async (engine, dir): Promise<RenderCompositionsResponse> => {
    const answer = await ask<RenderCompositionsResponse>('compositions', { engine, dir })
    return answer.ok ? answer.value : { ok: false, error: answer.error, compositions: [] }
  },
}

const api = new Hono().basePath('/api')
api.get('/health', (c) => c.json({ ok: true, name: 'editor' }))
api.get('/work', (c) => c.json({ kinds: [] }))
api.post('/host-events', (c) => c.body(null, 204))
api.get('/engines', (c) => c.json(engines))
api.route(
  '/renders',
  renderRoutes(() => rendersApi),
)
const handleApi = getRequestListener(api.fetch)
const page = getRequestListener(
  builtPluginPage(uiBase, 'editor', (file) => readFile(path.join(editorDir, 'dist', file))),
)
const eventSockets = new EventSockets<ServerEvent>({
  events,
  snapshot: () => [
    { type: 'renders', state: current() },
    ...(engines ? [{ type: 'engines' as const, state: engines }] : []),
  ],
})

function send(res: ServerResponse, status: number, text: string) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end(text)
}

function handle(req: IncomingMessage, res: ServerResponse) {
  const decision = checkRequest(gateRequestOf(req), auth)
  if (decision.kind === 'deny') return send(res, decision.status, decision.message)
  const entry = stripBase(req.url ?? '/', base as string)
  if (entry !== null && HOST_PATHS.has(splitUrl(entry).pathname)) {
    req.url = entry
    return handleApi(req, res)
  }
  if (entry !== null && splitUrl(entry).pathname === `/${RENDERS_PATH}`) {
    const { query } = splitUrl(entry)
    res.writeHead(302, { Location: `${uiBase}${NO_ENGINE_SLUG}/${RENDERS_PATH}${query ? `?${query}` : ''}` })
    return res.end()
  }
  const inner = stripBase(req.url ?? '/', uiBase)
  if (inner === null) return send(res, 404, say().onlyRenders)
  const { pathname } = splitUrl(inner)
  if (isUnder(inner, 'api')) {
    if (pathname !== '/api/health' && pathname !== '/api/engines' && !isUnder(inner, 'api/renders'))
      return send(res, 404, say().onlyRenders)
    req.url = inner
    return handleApi(req, res)
  }
  if (pathname !== `/${NO_ENGINE_SLUG}/${RENDERS_PATH}` && !pathname.startsWith('/assets/'))
    return send(res, 404, say().onlyRenders)
  res.setHeader('Content-Security-Policy', HOST_PAGE_POLICY)
  return page(req, res)
}

const server = createServer((req, res) => {
  Promise.resolve(handle(req, res)).catch((error: Error) => {
    if (!res.headersSent) send(res, 500, error.message)
    else res.destroy()
  })
})
server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) =>
  routeUpgrade(req, socket, head, { auth, base: uiBase, events: eventSockets, hmr: (_r, s) => s.destroy() }),
)

const timer = setInterval(() => void refresh(), POLL_MS)
server.listen(port, host, () => {
  console.log(say().started(port))
  void refresh()
})

function shutdown() {
  clearInterval(timer)
  eventSockets.close()
  server.close()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
