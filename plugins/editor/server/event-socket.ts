import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocket, WebSocketServer } from 'ws'
import type { ServerEvent } from '../shared/api.ts'
import { type AuthConfig, checkUpgrade, gateRequestOf } from './auth.ts'
import type { EventHub } from './events.ts'
import { splitUrl, stripBase } from './routing.ts'

export const HEARTBEAT_MS = 25_000
export const EVENTS_PATH = '/api/events'

const GOING_AWAY = 1001
export const UNAUTHORIZED = 'HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'

export interface EventSocketsOptions {
  events: EventHub
  snapshot: () => ServerEvent[]
  heartbeatMs?: number
}

export class EventSockets {
  readonly #server = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false })
  readonly #answered = new WeakSet<WebSocket>()
  readonly #options: EventSocketsOptions
  readonly #heartbeat: ReturnType<typeof setInterval>

  constructor(options: EventSocketsOptions) {
    this.#options = options
    this.#heartbeat = setInterval(() => this.#beat(), options.heartbeatMs ?? HEARTBEAT_MS)
    this.#heartbeat.unref()
  }

  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    this.#server.handleUpgrade(req, socket, head, (ws) => this.#serve(ws))
  }

  get size() {
    return this.#server.clients.size
  }

  close() {
    clearInterval(this.#heartbeat)
    for (const ws of this.#server.clients) ws.close(GOING_AWAY)
    this.#server.close()
  }

  #serve(ws: WebSocket) {
    this.#answered.add(ws)
    ws.on('pong', () => this.#answered.add(ws))
    ws.on('error', () => ws.terminate())
    const send = (event: ServerEvent) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event))
    }
    for (const event of this.#options.snapshot()) send(event)
    ws.once('close', this.#options.events.subscribe(send))
  }

  #beat() {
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
  events: Pick<EventSockets, 'upgrade'>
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
