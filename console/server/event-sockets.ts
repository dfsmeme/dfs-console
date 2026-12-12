import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocket, WebSocketServer } from 'ws'
import type { ConsoleEvent, ThreadStreamMessage } from '../shared/api.ts'
import { CONSOLE_EVENTS_PATH, THREAD_GONE_CLOSE_CODE } from '../shared/event-stream.ts'
import { FILES_EVENTS_PATH, type FilesEvent } from '../shared/project-files.ts'
import type { EventHub } from './events.ts'
import { ProjectError } from './projects.ts'
import { ThreadError } from './threads/conversations.ts'
import { parseSeq } from './threads/stream.ts'

export const HEARTBEAT_MS = 15_000
const COMPRESS_FROM_BYTES = 8192

const THREAD_EVENTS_PATH = /^\/api\/threads\/([^/]+)\/events$/
const GOING_AWAY = 1001
const SERVER_ERROR = 1011

export type EventRoute =
  | { kind: 'console' }
  | { kind: 'thread'; threadId: string; afterSeq: number }
  | { kind: 'files'; projectId: string }

export function eventRouteOf(url: string | undefined): EventRoute | undefined {
  let parsed: URL
  try {
    parsed = new URL(url ?? '/', 'http://localhost')
  } catch {
    return undefined
  }
  if (parsed.pathname === CONSOLE_EVENTS_PATH) return { kind: 'console' }
  const files = FILES_EVENTS_PATH.exec(parsed.pathname)
  if (files) {
    try {
      return { kind: 'files', projectId: decodeURIComponent(files[1] as string) }
    } catch {
      return undefined
    }
  }
  const match = THREAD_EVENTS_PATH.exec(parsed.pathname)
  if (!match) return undefined
  let threadId: string
  try {
    threadId = decodeURIComponent(match[1])
  } catch {
    return undefined
  }
  return { kind: 'thread', threadId, afterSeq: parseSeq(parsed.searchParams.get('after')) }
}

export interface ThreadFollower {
  follow: (
    threadId: string,
    afterSeq: number,
    send: (message: ThreadStreamMessage) => void,
    gone?: (reason: string) => void,
  ) => () => void
}

export interface FilesFollower {
  follow: (projectId: string, send: (event: FilesEvent) => void) => () => void
}

export interface EventSocketsOptions {
  hub: EventHub
  threads: ThreadFollower
  files?: FilesFollower
  greeting?: () => ConsoleEvent
  heartbeatMs?: number
}

export class EventSockets {
  readonly #server = new WebSocketServer({
    noServer: true,
    maxPayload: 4096,
    perMessageDeflate: { threshold: COMPRESS_FROM_BYTES, serverNoContextTakeover: true, clientNoContextTakeover: true },
  })
  readonly #answered = new WeakSet<WebSocket>()
  readonly #options: EventSocketsOptions
  readonly #heartbeat: ReturnType<typeof setInterval>

  constructor(options: EventSocketsOptions) {
    this.#options = options
    this.#heartbeat = setInterval(() => this.#beat(), options.heartbeatMs ?? HEARTBEAT_MS)
    this.#heartbeat.unref()
  }

  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer, route: EventRoute) {
    this.#server.handleUpgrade(req, socket, head, (ws) => this.#serve(ws, route))
  }

  get size() {
    return this.#server.clients.size
  }

  close() {
    clearInterval(this.#heartbeat)
    for (const ws of this.#server.clients) ws.close(GOING_AWAY)
    this.#server.close()
  }

  #serve(ws: WebSocket, route: EventRoute) {
    this.#answered.add(ws)
    ws.on('pong', () => this.#answered.add(ws))
    ws.on('error', () => ws.terminate())
    const send = (message: ConsoleEvent | ThreadStreamMessage | FilesEvent) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message))
    }
    let stop: () => void
    try {
      if (route.kind === 'console') stop = this.#greet(send)
      else if (route.kind === 'files') {
        const files = this.#options.files
        if (!files) {
          ws.close(THREAD_GONE_CLOSE_CODE)
          return
        }
        stop = files.follow(route.projectId, send)
      } else
        stop = this.#options.threads.follow(route.threadId, route.afterSeq, send, (reason) =>
          ws.close(THREAD_GONE_CLOSE_CODE, reason),
        )
    } catch (error) {
      if ((error instanceof ThreadError || error instanceof ProjectError) && error.status === 404)
        ws.close(THREAD_GONE_CLOSE_CODE, error.message)
      else {
        console.error(error)
        ws.close(SERVER_ERROR)
      }
      return
    }
    ws.once('close', stop)
  }

  #greet(send: (message: ConsoleEvent) => void) {
    const stop = this.#options.hub.subscribe(send)
    const greeting = this.#options.greeting?.()
    if (greeting) send(greeting)
    return stop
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
