import { type IncomingMessage, request, type Server } from 'node:http'
import type { Socket } from 'node:net'
import { duplexPair } from 'node:stream'
import { PAGE_API_HEADER, WRITE_ID_HEADER } from './page-version.ts'

export const SOCKET_REQUEST_MAX_PENDING = 8
export const SOCKET_MESSAGE_MAX_BYTES = 1024 * 1024
export const SOCKET_REQUEST_MAX_BYTES = 8 * 1024 * 1024
export const SOCKET_REQUEST_TIMEOUT_MS = 30_000
export const SOCKET_REQUEST_TOO_LARGE = 413

const METHODS = new Set(['GET', 'POST'])
const CARRIED_HEADERS = [PAGE_API_HEADER, WRITE_ID_HEADER] as const

const DROPPED_HEADERS = new Set([
  'connection',
  'upgrade',
  'sec-websocket-key',
  'sec-websocket-version',
  'sec-websocket-extensions',
  'sec-websocket-protocol',
  'content-length',
  'content-type',
  'transfer-encoding',
  'accept-encoding',
  'accept',
])

export interface SocketRequest {
  id: number
  method: 'GET' | 'POST'
  path: string
  body: string | null
  headers: Record<string, string>
}

export interface SocketReply {
  $reply: number
  status: number
  type: string | null
  body: string
}

export const SOCKET_REQUEST_BAD = 400
export const SOCKET_REQUEST_METHOD = 405

export function socketRequestOf(data: string): SocketRequest | { id: number; status: number } | null {
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    return null
  }
  if (!value || typeof value !== 'object') return null
  const { $request, method = 'GET', path, body = null, headers } = value as Record<string, unknown>
  if (typeof $request !== 'number' || !Number.isSafeInteger($request)) return null
  if (typeof method !== 'string' || !METHODS.has(method)) return { id: $request, status: SOCKET_REQUEST_METHOD }
  if (typeof path !== 'string') return { id: $request, status: SOCKET_REQUEST_BAD }
  if (method === 'GET' ? body !== null : typeof body !== 'string') return { id: $request, status: SOCKET_REQUEST_BAD }
  return {
    id: $request,
    method: method as SocketRequest['method'],
    path,
    body: body as string | null,
    headers: carriedHeaders(headers),
  }
}

function carriedHeaders(value: unknown) {
  const out: Record<string, string> = {}
  if (!value || typeof value !== 'object') return out
  for (const name of CARRIED_HEADERS) {
    const header = (value as Record<string, unknown>)[name]
    if (typeof header === 'string' && header.length <= 100) out[name] = header
  }
  return out
}

export function requestPrefixOf(upgradePath: string | undefined) {
  const pathname = (upgradePath ?? '').split('?', 1)[0] ?? ''
  const at = pathname.indexOf('/api/')
  return at < 0 ? null : pathname.slice(0, at + '/api/'.length)
}

export function pathAllowed(path: string, prefix: string) {
  if (!path.startsWith('/') || path.startsWith('//')) return false
  if (/[\\\s#]/.test(path) || /%(2e|2f|5c|00)/i.test(path)) return false
  const pathname = path.split('?', 1)[0] ?? ''
  if (pathname.includes('//')) return false
  if (pathname.split('/').some((segment) => segment === '.' || segment === '..')) return false
  return pathname.startsWith(prefix)
}

function headersOf(upgrade: IncomingMessage, body: string | null, carried: Record<string, string> = {}) {
  const headers: Record<string, string | string[]> = {}
  for (const [name, value] of Object.entries(upgrade.headers))
    if (value !== undefined && !DROPPED_HEADERS.has(name) && !CARRIED_HEADERS.includes(name as never))
      headers[name] = value
  Object.assign(headers, carried)
  headers.accept = 'application/json'
  headers['accept-encoding'] = 'identity'
  if (body !== null) {
    headers['content-type'] = 'application/json'
    headers['content-length'] = String(Buffer.byteLength(body))
  }
  return headers
}

function servedSocket(upgrade: IncomingMessage) {
  const [client, served] = duplexPair()
  const from = upgrade.socket as Socket
  Object.defineProperties(served, {
    remoteAddress: { value: from.remoteAddress },
    remotePort: { value: from.remotePort },
    remoteFamily: { value: from.remoteFamily },
    localAddress: { value: from.localAddress },
    localPort: { value: from.localPort },
  })
  return { client, served }
}

export function requestInProcess(server: Server, upgrade: IncomingMessage, req: SocketRequest) {
  return new Promise<Omit<SocketReply, '$reply'>>((resolve) => {
    const { client, served } = servedSocket(upgrade)
    server.emit('connection', served)
    const finish = (reply: Omit<SocketReply, '$reply'>) => {
      clearTimeout(timer)
      client.destroy()
      served.destroy()
      resolve(reply)
    }
    const timer = setTimeout(() => finish({ status: 504, type: null, body: '' }), SOCKET_REQUEST_TIMEOUT_MS)
    const outgoing = request(
      {
        createConnection: () => client,
        method: req.method,
        path: req.path,
        headers: headersOf(upgrade, req.body, req.headers),
      },
      (res) => {
        const chunks: Buffer[] = []
        let size = 0
        res.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > SOCKET_REQUEST_MAX_BYTES) return finish({ status: SOCKET_REQUEST_TOO_LARGE, type: null, body: '' })
          chunks.push(chunk)
        })
        res.on('end', () =>
          finish({
            status: res.statusCode ?? 502,
            type: typeof res.headers['content-type'] === 'string' ? res.headers['content-type'] : null,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        )
        res.on('error', () => finish({ status: 502, type: null, body: '' }))
      },
    )
    outgoing.on('error', () => finish({ status: 502, type: null, body: '' }))
    outgoing.end(req.body ?? undefined)
  })
}

export class SocketRequests {
  readonly #server: Server | undefined
  readonly #upgrade: IncomingMessage
  readonly #prefix: string | null
  readonly #reply: (reply: SocketReply) => void
  readonly #waiting: SocketRequest[] = []
  #running = 0
  #closed = false

  constructor(upgrade: IncomingMessage, reply: (reply: SocketReply) => void) {
    this.#upgrade = upgrade
    this.#server = (upgrade.socket as Socket & { server?: Server }).server
    this.#prefix = requestPrefixOf(upgrade.url)
    this.#reply = reply
  }

  handle(data: string) {
    const req = socketRequestOf(data)
    if (!req || this.#closed) return
    if ('status' in req) {
      this.#reply({ $reply: req.id, status: req.status, type: null, body: '' })
      return
    }
    if (!this.#server || !this.#prefix || !pathAllowed(req.path, this.#prefix)) {
      this.#reply({ $reply: req.id, status: SOCKET_REQUEST_BAD, type: null, body: '' })
      return
    }
    this.#waiting.push(req)
    this.#next()
  }

  close() {
    this.#closed = true
    this.#waiting.length = 0
  }

  #next() {
    while (!this.#closed && this.#running < SOCKET_REQUEST_MAX_PENDING && this.#waiting.length) {
      const req = this.#waiting.shift() as SocketRequest
      this.#running += 1
      void requestInProcess(this.#server as Server, this.#upgrade, req).then((reply) => {
        this.#running -= 1
        if (!this.#closed) this.#reply({ $reply: req.id, ...reply })
        this.#next()
      })
    }
  }
}
