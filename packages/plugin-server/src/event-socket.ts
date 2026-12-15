import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { SOCKET_MESSAGE_MAX_BYTES, SocketRequests } from '@dfs/contracts/socket-requests'
import { WebSocket, WebSocketServer } from 'ws'
import { type AuthConfig, checkUpgrade, gateRequestOf } from './auth.ts'
import type { EventHub } from './events.ts'
import { splitUrl, stripBase } from './routing.ts'

export const HEARTBEAT_MS = 25_000
export const BEAT_MS = 10_000
const BEAT = Buffer.alloc(0)
const COMPRESS_FROM_BYTES = 8192
export const EVENTS_PATH = '/api/events'

const GOING_AWAY = 1001
export const UNAUTHORIZED = 'HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'

export interface EventSocketsOptions<E> {
  events: EventHub<E>
  snapshot: () => E[]
  heartbeatMs?: number
  beatMs?: number
}

export class EventSockets<E> {
  readonly #server = new WebSocketServer({
    noServer: true,
    maxPayload: SOCKET_MESSAGE_MAX_BYTES,
    perMessageDeflate: { threshold: COMPRESS_FROM_BYTES, serverNoContextTakeover: true, clientNoContextTakeover: true },
  })
  readonly #answered = new WeakSet<WebSocket>()
  readonly #options: EventSocketsOptions<E>
  readonly #heartbeat: ReturnType<typeof setInterval>
  readonly #beat: ReturnType<typeof setInterval>

  constructor(options: EventSocketsOptions<E>) {
    this.#options = options
    this.#heartbeat = setInterval(() => this.#ping(), options.heartbeatMs ?? HEARTBEAT_MS)
    this.#heartbeat.unref()
    this.#beat = setInterval(() => this.#sendBeat(), options.beatMs ?? BEAT_MS)
    this.#beat.unref()
  }

  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    this.#server.handleUpgrade(req, socket, head, (ws) => this.#serve(ws, req))
  }

  get size() {
    return this.#server.clients.size
  }

  close() {
    clearInterval(this.#heartbeat)
    clearInterval(this.#beat)
    for (const ws of this.#server.clients) ws.close(GOING_AWAY)
    this.#server.close()
  }

  #serve(ws: WebSocket, req: IncomingMessage) {
    this.#answered.add(ws)
    const requests = new SocketRequests(req, (reply) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(reply))
    })
    ws.on('message', (data, isBinary) => {
      if (!isBinary) requests.handle(String(data))
    })
    ws.once('close', () => requests.close())
    ws.on('pong', () => this.#answered.add(ws))
    ws.on('error', () => ws.terminate())
    const send = (event: E) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event))
    }
    for (const event of this.#options.snapshot()) send(event)
    ws.once('close', this.#options.events.subscribe(send))
  }

  #sendBeat() {
    for (const ws of this.#server.clients) if (ws.readyState === WebSocket.OPEN) ws.send(BEAT)
  }

  #ping() {
    for (const ws of this.#server.clients) {
      if (!this.#answered.has(ws)) {
        ws.terminate()
        continue
      }
      this.#answered.delete(ws)
      ws.ping()
    }
  }
}

export interface UpgradeRoutes {
  auth: AuthConfig
  base: string
  events: Pick<EventSockets<unknown>, 'upgrade'>
  hmr: (req: IncomingMessage, socket: Duplex, head: Buffer) => void
}

export function routeUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, routes: UpgradeRoutes) {
  socket.on('error', () => socket.destroy())
  if (!checkUpgrade(gateRequestOf(req), routes.auth)) {
    socket.end(UNAUTHORIZED)
    return
  }
  const inner = stripBase(req.url ?? '/', routes.base)
  if (inner !== null && splitUrl(inner).pathname === EVENTS_PATH) {
    routes.events.upgrade(req, socket, head)
    return
  }
  routes.hmr(req, socket, head)
}
