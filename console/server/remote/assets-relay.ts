import { randomBytes } from 'node:crypto'
import { type IncomingMessage, request, type ServerResponse } from 'node:http'
import {
  ASSETS_PLUGIN_ID,
  copyOf,
  PEER_PROJECT_MARK,
  PLUGIN_DEVICE_HEADER,
  PLUGIN_TOKEN_HEADER,
  peerDevice,
  pluginBase,
  UPLOAD_GRANT_HEADER,
  UPLOAD_OFFSET_HEADER,
  UPLOAD_SELECTION_COPY,
  UPLOAD_SENDER_HEADER,
} from '@dfs/contracts'
import { parseUploadBatchTarget } from '@dfs/contracts/uploads'
import type { ConsoleAddress } from '../../shared/api.ts'
import { remoteCopy } from '../copy/remote.ts'
import type { PluginHost } from '../plugins/host.ts'
import { RemoteError } from './files.ts'

const say = () => copyOf(remoteCopy)

export type RelayRoute =
  | 'health'
  | 'batches'
  | 'create'
  | 'batch-items'
  | 'batch-add'
  | 'batch-claim'
  | 'batch-action'
  | 'item'
  | 'item-delete'
  | 'patch'
  | 'item-action'
  | 'precheck'
  | 'card'

const ID = '[A-Za-z0-9_-]{1,80}'
const ROUTES: [string, RegExp, RelayRoute][] = [
  ['GET', /^api\/health$/, 'health'],
  ['GET', /^api\/upload-batches$/, 'batches'],
  ['POST', /^api\/upload-batches$/, 'create'],
  ['GET', new RegExp(`^api/upload-batches/${ID}/items$`), 'batch-items'],
  ['POST', new RegExp(`^api/upload-batches/${ID}/items$`), 'batch-add'],
  ['POST', new RegExp(`^api/upload-batches/${ID}/claim$`), 'batch-claim'],
  ['POST', new RegExp(`^api/upload-batches/${ID}/(pause|resume|cancel|retry)$`), 'batch-action'],
  ['GET', new RegExp(`^api/uploads/${ID}$`), 'item'],
  ['DELETE', new RegExp(`^api/upload-batches/${ID}/items/${ID}$`), 'item-delete'],
  ['PATCH', new RegExp(`^api/uploads/${ID}$`), 'patch'],
  ['POST', new RegExp(`^api/uploads/${ID}/(pause|resume|retry|restart)$`), 'item-action'],
  ['POST', new RegExp(`^api/uploads/${ID}/precheck$`), 'precheck'],
  ['GET', new RegExp(`^api/assets/${ID}/card$`), 'card'],
]

export const RELAY_PIECE_BYTES = 4 * 1024 * 1024
export const RELAY_JSON_LIMIT = 2 * 1024 * 1024
export const RELAY_PIECE_TIMEOUT_MS = 120_000
export const DIRECT_TICKET_MS = 12 * 60 * 60 * 1000
export const DIRECT_PREFIX = '/api/remote/direct/'
const QUERY_LIMIT = 500

export function relayRoute(method: unknown, path: unknown): RelayRoute | null {
  if (typeof method !== 'string' || typeof path !== 'string') return null
  return ROUTES.find(([want, pattern]) => want === method && pattern.test(path))?.[2] ?? null
}

export function auditedRoute(route: RelayRoute | null) {
  return route === 'create' || route === 'batch-add' || route === 'item-delete' || route === 'batch-action'
}

export interface RelayContext {
  projectId: string
  peerId: string
  peerName: string
  device: string
}

export interface RelayRequest {
  method: string
  path: string
  query?: string | null
  json?: unknown
  data?: string | null
  offset?: number | null
  sender?: string | null
}

export interface RelayReply {
  status: number
  body: unknown
}

function cleanDevice(value: unknown) {
  return typeof value === 'string' && /^[A-Za-z0-9_.#-]{1,120}$/.test(value) ? value : 'link'
}

export function relayDevice(peerId: string, projectId: string, generation: number, device: unknown) {
  return peerDevice([peerId, projectId, generation].join(PEER_PROJECT_MARK), cleanDevice(device))
}

export function checkBrowserUploadGrant(route: RelayRoute, header: unknown, generation: number) {
  if (
    (header !== undefined ||
      ['patch', 'batch-add', 'batch-claim', 'precheck', 'item-action', 'batch-action', 'item-delete'].includes(
        route,
      )) &&
    header !== String(generation)
  )
    throw new RemoteError('stale-generation', say().staleGeneration)
}

export function checkUploadGrant(route: RelayRoute | null, json: unknown, generation: number) {
  if (route !== 'create') return
  const target = (json as { target?: { kind?: unknown; grantGeneration?: unknown } } | null)?.target
  if ((target?.kind === 'thread' || target?.kind === 'thread-selection') && target.grantGeneration !== generation)
    throw new RemoteError('stale-generation', say().staleGeneration)
}

function fencedItems(items: unknown, context: RelayContext) {
  if (!Array.isArray(items)) return items
  return items.map((item) => {
    if (!item || typeof item !== 'object') return item
    const { origin, ...rest } = item as Record<string, unknown>
    const assetId = origin && typeof origin === 'object' ? (origin as { assetId?: unknown }).assetId : null
    return typeof assetId === 'string'
      ? { ...rest, origin: { machine: context.peerId, name: context.peerName, assetId } }
      : rest
  })
}

export function fencedJson(route: RelayRoute, json: unknown, context: RelayContext): unknown {
  const body = json && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, unknown>) : null
  if (route === 'create') {
    const target = parseUploadBatchTarget(body?.target, Array.isArray(body?.items) ? body.items.length : 0)
    if (target === 'old-page') throw new RemoteError('version', copyOf(UPLOAD_SELECTION_COPY).oldPage)
    if (!body || !target) throw new RemoteError('bad-args', say().badArgs)
    return {
      ...body,
      backend: 'browser',
      projectId: context.projectId,
      target: { ...target, projectId: context.projectId },
      items: fencedItems(body.items, context),
    }
  }
  if (route === 'batch-add') return { ...(body ?? {}), items: fencedItems(body?.items, context) }
  return body ?? undefined
}

function fencedQuery(route: RelayRoute, query: string | null | undefined, context: RelayContext) {
  const params = new URLSearchParams(typeof query === 'string' ? query.slice(0, QUERY_LIMIT) : '')
  if (route === 'card') params.set('project', context.projectId)
  const text = params.toString()
  return text ? `?${text}` : ''
}

type AssetsHost = Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire'>

async function assetsTarget(host: AssetsHost) {
  if (!host.plugins.some((plugin) => plugin.manifest.id === ASSETS_PLUGIN_ID))
    throw new RemoteError('plugin-not-running', say().pluginNotRunning(ASSETS_PLUGIN_ID))
  const status = await host.ensureStarted(null, ASSETS_PLUGIN_ID).catch(() => undefined)
  const target = status?.state === 'running' ? host.acquire(null, ASSETS_PLUGIN_ID) : undefined
  if (!target) throw new RemoteError('plugin-not-running', say().pluginNotRunning(ASSETS_PLUGIN_ID))
  return target
}

export interface AssetsRelay {
  call(context: RelayContext, input: RelayRequest, recheck?: () => void): Promise<RelayReply>
  stream(
    context: RelayContext,
    req: IncomingMessage,
    res: ServerResponse,
    path: string,
    headers: Record<string, string>,
    recheck?: () => void,
  ): Promise<void>
}

export function hostAssetsRelay(host: AssetsHost): AssetsRelay {
  return {
    async call(context, input, recheck) {
      const route = relayRoute(input.method, input.path)
      if (!route || route === 'health') {
        if (route === 'health') return { status: 200, body: { ok: true } }
        throw new RemoteError('bad-args', say().badArgs)
      }
      const target = await assetsTarget(host)
      recheck?.()
      const headers: Record<string, string> = {
        [PLUGIN_TOKEN_HEADER]: target.token,
        [PLUGIN_DEVICE_HEADER]: context.device,
      }
      let body: string | Buffer | undefined
      if (route === 'patch') {
        const offset = Number(input.offset)
        if (!Number.isInteger(offset) || offset < 0 || typeof input.data !== 'string')
          throw new RemoteError('bad-args', say().badArgs)
        body = Buffer.from(input.data, 'base64')
        headers[UPLOAD_OFFSET_HEADER] = String(offset)
        if (typeof input.sender === 'string') headers[UPLOAD_SENDER_HEADER] = input.sender.slice(0, 100)
        headers['content-type'] = 'application/octet-stream'
      } else if (input.method !== 'GET' && input.method !== 'DELETE') {
        const json = fencedJson(route, input.json, context)
        body = json === undefined ? undefined : JSON.stringify(json)
        if (body !== undefined && body.length > RELAY_JSON_LIMIT) throw new RemoteError('bad-args', say().badArgs)
        if (body !== undefined) headers['content-type'] = 'application/json'
      }
      const url = `http://127.0.0.1:${target.port}${pluginBase(null, ASSETS_PLUGIN_ID)}${input.path}${fencedQuery(route, input.query, context)}`
      const response = await fetch(url, {
        method: input.method,
        headers,
        ...(body !== undefined ? { body } : {}),
        signal: AbortSignal.timeout(RELAY_PIECE_TIMEOUT_MS - 5000),
      })
      const text = await response.text()
      let parsed: unknown = null
      try {
        parsed = JSON.parse(text)
      } catch {
        parsed = { error: text.slice(0, 300) }
      }
      return { status: response.status, body: parsed }
    },

    async stream(context, req, res, path, extra, recheck) {
      const target = await assetsTarget(host)
      recheck?.()
      await new Promise<void>((resolve) => {
        const upstream = request({
          host: '127.0.0.1',
          port: target.port,
          method: 'PATCH',
          path: `${pluginBase(null, ASSETS_PLUGIN_ID)}${path}`,
          headers: {
            ...extra,
            'content-type': 'application/octet-stream',
            ...(req.headers['content-length'] ? { 'content-length': req.headers['content-length'] } : {}),
            [UPLOAD_OFFSET_HEADER]: String(req.headers[UPLOAD_OFFSET_HEADER] ?? ''),
            [UPLOAD_SENDER_HEADER]: String(req.headers[UPLOAD_SENDER_HEADER] ?? '').slice(0, 100),
            [PLUGIN_TOKEN_HEADER]: target.token,
            [PLUGIN_DEVICE_HEADER]: context.device,
          },
        })
        upstream.on('response', (answer) => {
          res.writeHead(answer.statusCode ?? 502, { ...extra, 'content-type': 'application/json; charset=utf-8' })
          answer.pipe(res)
          answer.on('end', resolve)
          answer.on('error', resolve)
        })
        upstream.on('error', () => {
          if (!res.headersSent) res.writeHead(502, extra)
          res.end()
          resolve()
        })
        res.on('close', () => {
          if (!res.writableFinished) upstream.destroy()
          resolve()
        })
        req.pipe(upstream)
      })
    },
  }
}

export interface DirectTicket {
  peerId: string
  projectId: string
  device: string
  generation: number
  expiresAt: number
}

export class DirectTickets {
  readonly #tickets = new Map<string, DirectTicket>()
  readonly #now: () => number

  constructor(now: () => number = Date.now) {
    this.#now = now
  }

  issue(ticket: Omit<DirectTicket, 'expiresAt'>) {
    this.#sweep()
    const token = randomBytes(24).toString('base64url')
    this.#tickets.set(token, { ...ticket, expiresAt: this.#now() + DIRECT_TICKET_MS })
    return { token, expiresAt: this.#now() + DIRECT_TICKET_MS }
  }

  resolve(token: string) {
    const ticket = this.#tickets.get(token)
    if (!ticket) return null
    if (ticket.expiresAt <= this.#now()) {
      this.#tickets.delete(token)
      return null
    }
    return ticket
  }

  forgetPeer(peerId: string, projectId?: string) {
    for (const [token, ticket] of this.#tickets)
      if (ticket.peerId === peerId && (!projectId || ticket.projectId === projectId)) this.#tickets.delete(token)
  }

  #sweep() {
    const now = this.#now()
    for (const [token, ticket] of this.#tickets) if (ticket.expiresAt <= now) this.#tickets.delete(token)
  }
}

export function isDirectPath(pathname: string) {
  return pathname.startsWith(DIRECT_PREFIX)
}

export function parseDirectPath(pathname: string) {
  const rest = pathname.slice(DIRECT_PREFIX.length)
  const split = rest.indexOf('/')
  if (split <= 0) return null
  return { token: rest.slice(0, split), path: rest.slice(split + 1) }
}

export function corsHeaders(origin: string | undefined): Record<string, string> {
  return {
    'access-control-allow-origin': origin && origin !== 'null' ? origin : '*',
    'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': `content-type, ${UPLOAD_OFFSET_HEADER}, ${UPLOAD_SENDER_HEADER}, ${UPLOAD_GRANT_HEADER}`,
    'access-control-allow-private-network': 'true',
    'access-control-max-age': '600',
    'cache-control': 'no-store',
    vary: 'origin',
  }
}

const DIRECT_KINDS: ConsoleAddress['kind'][] = ['tailnet', 'tailnet-direct', 'local']

export function directUploadOrigins(addresses: readonly ConsoleAddress[]) {
  return addresses
    .filter((entry): entry is ConsoleAddress & { url: string } => entry.state === 'ok' && entry.url !== null)
    .filter((entry) => DIRECT_KINDS.includes(entry.kind))
    .sort((a, b) => DIRECT_KINDS.indexOf(a.kind) - DIRECT_KINDS.indexOf(b.kind))
    .map((entry) => new URL(entry.url).origin)
}
