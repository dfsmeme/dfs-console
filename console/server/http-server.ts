import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Duplex } from 'node:stream'
import {
  acceptLanguageOf,
  copyOf,
  EDITOR_PLUGIN_ID,
  type Language,
  PLUGIN_DEVICE_HEADER,
  PLUGIN_PROJECT_HEADER,
  PROJECT_ENGINE_PATH,
  pluginBase,
  REMOTE_REF_PREFIX,
  SANDBOX_GRANT_HEADER,
} from '@dfs/contracts'
import { isClientUserAgent } from '@dfs/contracts/desktop'
import { maintenanceText, sendMaintenance, WriteGuard } from '@dfs/contracts/write-guard'
import { getRequestListener } from '@hono/node-server'
import type { Hono } from 'hono'
import { type ConsoleAddress, LOCAL_SERVICE_PATH } from '../shared/api.ts'
import { CONSOLE_API_VERSION } from '../shared/build.ts'
import { threadGoneMessage } from '../shared/thread-actions.ts'
import type { AppEnv } from './app.ts'
import { compressResponses } from './compression.ts'
import type { Connections } from './connections.ts'
import {
  EMBED_COOKIE,
  embedCookie,
  forwardedProto,
  readCookie,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  sessionCookie,
} from './cookies.ts'
import { httpServerCopy } from './copy/http-server.ts'
import type { Database } from './db.ts'
import { type Device, findDeviceBySession, TOUCH_INTERVAL_MS, touchDevice } from './devices.ts'
import { EMBED_ANCESTORS, EMBED_PATH } from './embed.ts'
import { type EventSockets, eventRouteOf } from './event-sockets.ts'
import { type GatePages, lockedPage } from './gate-page.ts'
import { send, sendJson } from './http-response.ts'
import { type IdleCheck, isWriteMethod } from './idle.ts'
import { isHostRequest, isLoopbackRequest } from './listener.ts'
import { isOriginAllowed, needsOriginCheck } from './origin.ts'
import { type AgentTools, isAgentPath } from './plugins/agent-tools.ts'
import type { PluginHost } from './plugins/host.ts'
import { type HostApiDeps, handleHostApi, isHostApiPath } from './plugins/host-api.ts'
import { isPluginPath, parsePluginPath, proxyHttp, proxyUpgrade } from './plugins/proxy.ts'
import { isDirectPath } from './remote/assets-relay.ts'
import { handleRemotePeerHttp, isRemotePeerPath, type RemoteService, upgradeRemotePeer } from './remote/service.ts'
import { delegatedProject, delegatedSession } from './remote/task-protocol.ts'
import { SandboxGrants } from './sandbox-grants.ts'

export interface WebHandler {
  handle: (req: IncomingMessage, res: ServerResponse) => void
  upgrade: (req: IncomingMessage, socket: Duplex, head: Buffer) => void
}

export interface ConsoleServerDeps {
  db: Database
  app: Hono<AppEnv>
  host: PluginHost
  connections: Connections
  eventSockets: Pick<EventSockets, 'upgrade'>
  pages: GatePages
  currentAddress?: (host: string | undefined) => ConsoleAddress | null
  pageLanguage?: (acceptLanguage: string | undefined) => Language
  web: WebHandler
  agentTools?: Pick<AgentTools, 'handle'>
  reserveEngineChange?: (projectId: string, commit: boolean) => Promise<(() => void) | null> | null
  hostProjects?: () => { id: string; name: string; title: string | null; dir?: string }[]
  hostCreated?: HostApiDeps['created']
  hostClimbs?: HostApiDeps['climbs']
  hostThreads?: HostApiDeps['threads']
  hostItemsChanged?: HostApiDeps['itemsChanged']
  hostItemUses?: HostApiDeps['itemUses']
  hostRemoteRead?: HostApiDeps['remoteRead']
  hostRemoteRenders?: HostApiDeps['remoteRenders']
  hostTransfers?: HostApiDeps['transfers']
  hostVideoPlatform?: HostApiDeps['videoPlatform']
  hostHandOff?: HostApiDeps['handOff']
  hostGenerate?: HostApiDeps['generate']
  activity?: Pick<IdleCheck, 'beginWrite'> | null
  maintenance?: { readonly locked: boolean; readonly view?: { readonly reason: string } | null } | null
  now?: () => number
  writes?: WriteGuard
  remote?: RemoteService | null
}

function pathnameOf(req: IncomingMessage) {
  try {
    return new URL(req.url ?? '/', 'http://localhost').pathname
  } catch {
    return '/'
  }
}

function pathOf(url: string | undefined) {
  return (url ?? '').split('?', 1)[0]
}

const ACTIVITY_PATH = '/api/activity'

function continuesUpload(method: string | undefined, path: string) {
  if (method === 'PATCH') return /^\/plugins\/assets\/api\/uploads\/[^/]+$/.test(path)
  if (method === 'DELETE') return /^\/plugins\/assets\/api\/upload-batches\/[^/]+\/items\/[^/]+$/.test(path)
  return (
    method === 'POST' &&
    (/^\/plugins\/assets\/api\/uploads\/[^/]+\/(precheck|pause)$/.test(path) ||
      /^\/plugins\/assets\/api\/upload-batches\/[^/]+\/(pause|cancel)$/.test(path))
  )
}

function isLocalServicePath(pathname: string) {
  return pathname === LOCAL_SERVICE_PATH || pathname.startsWith(`${LOCAL_SERVICE_PATH}/`)
}

function isApi(pathname: string) {
  return pathname === '/api' || pathname.startsWith('/api/')
}

function wantsHtml(req: IncomingMessage) {
  const dest = req.headers['sec-fetch-dest']
  if (dest === 'document' || dest === 'iframe') return true
  return (req.headers.accept ?? '').includes('text/html')
}

function opensPage(req: IncomingMessage) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false
  const dest = req.headers['sec-fetch-dest']
  if (dest) return dest === 'document'
  return (req.headers.accept ?? '').includes('text/html')
}

const UPGRADE_STATUS = { 401: 'Unauthorized', 403: 'Forbidden', 503: 'Service Unavailable' } as const

function rejectUpgrade(socket: Duplex, status: keyof typeof UPGRADE_STATUS, reason: string) {
  const body = Buffer.from(reason)
  socket.end(
    `HTTP/1.1 ${status} ${UPGRADE_STATUS[status]}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${body.length}\r\n\r\n${reason}`,
  )
}

const FORBIDDEN_ORIGIN = (): string => copyOf(httpServerCopy).badOrigin
const PAIRING_NEEDED = (): string => copyOf(httpServerCopy).needsPairing
const SANDBOX_GRANT_REJECTED = (): string => copyOf(httpServerCopy).badViewGrant
const SANDBOX_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const PLUGIN_NOT_RUNNING = (): string => copyOf(httpServerCopy).pluginNotRunning
const CLIENT_ONLY = (): string => copyOf(httpServerCopy).clientOnly
const LOCAL_ONLY = (): string => copyOf(httpServerCopy).localOnly

export type DirectAccess = 'local' | 'client' | 'browser'

export function directAccessOf(req: Pick<IncomingMessage, 'socket' | 'headers'>): DirectAccess {
  if (isLoopbackRequest(req.socket)) return 'local'
  return isClientUserAgent(req.headers['user-agent']) ? 'client' : 'browser'
}

export function createConsoleServer({
  db,
  app,
  host,
  connections,
  eventSockets,
  pages,
  currentAddress = () => null,
  pageLanguage = acceptLanguageOf,
  web,
  agentTools,
  hostProjects = () => [],
  reserveEngineChange,
  hostCreated,
  hostClimbs,
  hostThreads,
  hostItemsChanged,
  hostItemUses,
  hostRemoteRead,
  hostRemoteRenders,
  hostTransfers,
  hostVideoPlatform,
  hostHandOff,
  hostGenerate,
  activity = null,
  maintenance = null,
  now = Date.now,
  writes = new WriteGuard({ name: 'console', api: CONSOLE_API_VERSION }),
  remote = null,
}: ConsoleServerDeps) {
  const server = createServer()
  const devices = new WeakMap<object, Device>()
  const grants = new SandboxGrants(db, now)
  const handleApi = getRequestListener((request, env) =>
    app.fetch(request, { device: devices.get(env.incoming) ?? null, onHost: isHostRequest(env.incoming) }),
  )

  const authenticate = (req: IncomingMessage) => {
    for (const name of [SESSION_COOKIE, EMBED_COOKIE]) {
      const token = readCookie(req.headers.cookie, name)
      const device = findDeviceBySession(db, token, now() - SESSION_MAX_AGE_SECONDS * 1000)
      if (device && token) return { device, token, embedded: name === EMBED_COOKIE }
    }
    return undefined
  }

  const refresh = (
    req: IncomingMessage,
    res: ServerResponse,
    { device, token, embedded }: NonNullable<ReturnType<typeof authenticate>>,
  ) => {
    const at = now()
    if (at - device.lastUsedAt < TOUCH_INTERVAL_MS) return
    touchDevice(db, device.id, at)
    res.setHeader(
      'set-cookie',
      embedded ? embedCookie(token) : sessionCookie(token, forwardedProto(req.headers) === 'https'),
    )
  }

  const languageOf = (req: IncomingMessage) =>
    pageLanguage(typeof req.headers['accept-language'] === 'string' ? req.headers['accept-language'] : undefined)
  const pagesFor = (req: IncomingMessage) => pages[languageOf(req)]

  const unauthorized = (req: IncomingMessage, res: ServerResponse, pathname: string) => {
    if (isApi(pathname)) sendJson(res, 401, { error: PAIRING_NEEDED() })
    else if (wantsHtml(req))
      send(res, 401, 'text/html', lockedPage(pages, languageOf(req), currentAddress(req.headers.host)))
    else send(res, 401, 'text/plain', PAIRING_NEEDED())
  }

  const proxyToPlugin = async (req: IncomingMessage, res: ServerResponse, pathname: string, deviceId: string) => {
    const route = parsePluginPath(pathname)
    const remoteProject = route?.projectId?.startsWith(REMOTE_REF_PREFIX)
    const unavailable = () => {
      if (remoteProject) return send(res, 404, 'text/plain', PLUGIN_NOT_RUNNING())
      if (opensPage(req)) return web.handle(req, res)
      send(res, 503, 'text/plain', PLUGIN_NOT_RUNNING())
    }
    if (!route) return unavailable()
    const { projectId, pluginId } = route
    const localPage = projectId !== null && !remoteProject && opensPage(req)
    const routable = () => host.routable(projectId, pluginId) && (!localPage || host.canOpenLocalProject(projectId))
    if (!routable()) return unavailable()
    let target = host.acquire(projectId, pluginId)
    if (!target) {
      if (!remoteProject && !localPage) return unavailable()
      const status = await host.ensureStarted(projectId, pluginId)
      if (res.destroyed) return
      if (authenticate(req)?.device.id !== deviceId) return unauthorized(req, res, pathname)
      if (!routable()) return unavailable()
      target = host.acquire(projectId, pluginId)
      if (!target) return send(res, 503, 'text/plain', status?.reason ?? PLUGIN_NOT_RUNNING())
    }
    const sandboxed = host.sandboxPrefix(projectId, pluginId) !== null
    const setHeaders: Record<string, string> = {
      [PLUGIN_DEVICE_HEADER]: deviceId,
      ...(sandboxed ? { [SANDBOX_GRANT_HEADER]: grants.issue(deviceId, route) } : {}),
    }
    if (
      projectId &&
      pluginId === EDITOR_PLUGIN_ID &&
      pathname === pluginBase(projectId, pluginId) + PROJECT_ENGINE_PATH
    ) {
      if (remoteProject || !host.canOpenLocalProject(projectId)) return unavailable()
      setHeaders[PLUGIN_PROJECT_HEADER] = projectId
      if (req.method === 'POST' || req.method === 'PUT') {
        const commit = req.method === 'PUT'
        const release = await reserveEngineChange?.(projectId, commit)
        if (!release) return sendJson(res, 409, { error: copyOf(httpServerCopy).engineBusy })
        if (
          res.destroyed ||
          authenticate(req)?.device.id !== deviceId ||
          !host.canOpenLocalProject(projectId) ||
          maintenance?.locked
        ) {
          release()
          return unauthorized(req, res, pathname)
        }
        return proxyHttp(req, res, target, { setHeaders, onCommitSettled: commit ? release : undefined })
      }
    }
    return proxyHttp(req, res, target, { setHeaders })
  }

  const sandboxRequest = (req: IncomingMessage, pathname: string) => {
    if (!SANDBOX_METHODS.has(req.method ?? '') || pathOf(req.url) !== pathname) return undefined
    const owner = parsePluginPath(pathname)
    const prefix = owner && host.sandboxPrefix(owner.projectId, owner.pluginId)
    if (!prefix || !pathname.startsWith(prefix)) return undefined
    return { owner, grant: pathname.slice(prefix.length).split('/', 1)[0] ?? '' }
  }

  const serveSandbox = (
    req: IncomingMessage,
    res: ServerResponse,
    { owner, grant }: NonNullable<ReturnType<typeof sandboxRequest>>,
  ) => {
    const deviceId = grants.deviceOf(grant, owner)
    if (!deviceId) return send(res, 401, 'text/plain', SANDBOX_GRANT_REJECTED())
    const target = host.sandboxTarget(owner.projectId, owner.pluginId)
    if (!target) return send(res, 503, 'text/plain', PLUGIN_NOT_RUNNING())
    connections.track(deviceId, res)
    proxyHttp(req, res, target, { dropHeaders: ['cookie', 'authorization'] })
  }

  server.on('request', (req: IncomingMessage, res: ServerResponse) => {
    const pathname = pathnameOf(req)
    if (remote && isRemotePeerPath(pathname)) return handleRemotePeerHttp(remote, req, res)
    if (remote && isDirectPath(pathname)) {
      const url = req.url ?? ''
      void remote.grantor.direct(req, res, pathname, url.includes('?') ? url.slice(url.indexOf('?') + 1) : '')
      return
    }
    const access = directAccessOf(req)
    if (access !== 'local' && (isAgentPath(pathname) || isHostApiPath(pathname))) {
      return send(res, 403, 'text/plain', LOCAL_ONLY())
    }
    if (access === 'browser') {
      if (isApi(pathname)) return sendJson(res, 403, { error: CLIENT_ONLY() })
      if (wantsHtml(req)) return send(res, 403, 'text/html', pagesFor(req).clientOnly)
      return send(res, 403, 'text/plain', CLIENT_ONLY())
    }
    if (!isAgentPath(pathname) && !isHostApiPath(pathname)) compressResponses(req, res)
    const sandbox = sandboxRequest(req, pathname)
    if (sandbox) return serveSandbox(req, res, sandbox)
    if (needsOriginCheck(req.method, false) && !isOriginAllowed(req.headers)) {
      return send(res, 403, 'text/plain', FORBIDDEN_ORIGIN())
    }
    if (pathname === '/pair' && (req.method === 'GET' || req.method === 'HEAD')) {
      return send(res, 200, 'text/html', authenticate(req) ? pagesFor(req).paired : pagesFor(req).pair)
    }
    if (pathname === EMBED_PATH && (req.method === 'GET' || req.method === 'HEAD')) {
      res.setHeader('content-security-policy', EMBED_ANCESTORS)
      return send(res, 200, 'text/html', pagesFor(req).embed)
    }
    if (pathname === '/api/pair') return handleApi(req, res)
    if (isAgentPath(pathname)) {
      if (!agentTools) return sendJson(res, 404, { error: copyOf(httpServerCopy).noAgentTools })
      agentTools.handle(req, res, pathname).catch((error: Error) => {
        if (!res.headersSent) sendJson(res, 502, { error: error.message })
        else res.destroy()
      })
      return
    }
    if (isHostApiPath(pathname)) {
      return handleHostApi(
        {
          callerOf: (token) => host.callerOf(token),
          projects: hostProjects,
          host,
          created: hostCreated,
          climbs: hostClimbs,
          threads: hostThreads,
          itemsChanged: hostItemsChanged,
          itemUses: hostItemUses,
          handOff: hostHandOff,
          generate: hostGenerate,
          remoteAdoption: remote?.grantor.remoteAdoption,
          remoteRead: hostRemoteRead,
          remoteRenders: hostRemoteRenders,
          transfers: hostTransfers,
          videoPlatform: hostVideoPlatform,
        },
        req,
        res,
        pathname,
      )
    }
    const session = authenticate(req)
    if (!session) return unauthorized(req, res, pathname)
    refresh(req, res, session)
    devices.set(req, session.device)
    if (
      maintenance?.locked &&
      isWriteMethod(req.method) &&
      pathname !== ACTIVITY_PATH &&
      !isLocalServicePath(pathname) &&
      !(maintenance.view?.reason === 'stop' && continuesUpload(req.method, pathname))
    ) {
      req.resume()
      return sendMaintenance(res, maintenance.view?.reason === 'stop')
    }
    if (
      activity &&
      isWriteMethod(req.method) &&
      pathname !== `${LOCAL_SERVICE_PATH}/stop` &&
      pathname !== `${LOCAL_SERVICE_PATH}/cancel`
    )
      res.once('close', activity.beginWrite())
    if (pathname === ACTIVITY_PATH) return handleApi(req, res)
    if (isApi(pathname)) return writes.handle(req, res, () => handleApi(req, res))
    if (isPluginPath(pathname)) return proxyToPlugin(req, res, pathname, session.device.id)
    if (session.embedded) res.setHeader('content-security-policy', EMBED_ANCESTORS)
    web.handle(req, res)
  })

  server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on('error', () => socket.destroy())
    if (remote && isRemotePeerPath(pathnameOf(req))) return upgradeRemotePeer(remote, req, socket, head)
    if (directAccessOf(req) === 'browser') return rejectUpgrade(socket, 403, CLIENT_ONLY())
    if (needsOriginCheck(req.method, true) && !isOriginAllowed(req.headers)) {
      return rejectUpgrade(socket, 403, FORBIDDEN_ORIGIN())
    }
    const session = authenticate(req)
    if (!session) return rejectUpgrade(socket, 401, PAIRING_NEEDED())
    connections.track(session.device.id, socket)
    const eventRoute = eventRouteOf(req.url)
    if (
      (eventRoute?.kind === 'thread' && delegatedSession(eventRoute.threadId)) ||
      (eventRoute?.kind === 'files' && delegatedProject(eventRoute.projectId))
    )
      return rejectUpgrade(socket, 403, threadGoneMessage())
    if (eventRoute) return eventSockets.upgrade(req, socket, head, eventRoute)
    const pathname = pathnameOf(req)
    if (isPluginPath(pathname)) {
      if (maintenance?.locked) return rejectUpgrade(socket, 503, maintenanceText(maintenance.view?.reason === 'stop'))
      const route = parsePluginPath(pathname)
      const target =
        route && host.routable(route.projectId, route.pluginId) && host.acquire(route.projectId, route.pluginId)
      if (!route || !target) return socket.destroy()
      host.trackSocket(route.projectId, route.pluginId, socket)
      return proxyUpgrade(req, socket, head, target, { [PLUGIN_DEVICE_HEADER]: session.device.id })
    }
    web.upgrade(req, socket, head)
  })

  return server
}
