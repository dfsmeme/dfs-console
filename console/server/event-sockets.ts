import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { SOCKET_MESSAGE_MAX_BYTES, SocketRequests } from '@dfs/contracts/socket-requests'
import { WebSocket, WebSocketServer } from 'ws'
import type { ConsoleEvent, ThreadStreamMessage } from '../shared/api.ts'
import { CONSOLE_EVENTS_PATH, THREAD_GONE_CLOSE_CODE, unsavedAnswerOf } from '../shared/event-stream.ts'
import { FILES_EVENTS_PATH, type FilesEvent } from '../shared/project-files.ts'
import { visibleProviders } from './agents/codex-local.ts'
import type { EventHub } from './events.ts'
import { isHostRequest } from './listener.ts'
import { ProjectError } from './projects.ts'
import { delegatedProject, delegatedSession } from './remote/task-protocol.ts'
import { ThreadError } from './threads/conversations.ts'
import { parseSeq } from './threads/stream.ts'

export const HEARTBEAT_MS = 15_000
export const BEAT_MS = 10_000
export const UNSAVED_WAIT_MS = 5_000
const BEAT = Buffer.alloc(0)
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
  greeting?: () => ConsoleEvent | readonly ConsoleEvent[] | null
  heartbeatMs?: number
  beatMs?: number
}

export class EventSockets {
  readonly #server = new WebSocketServer({
    noServer: true,
    maxPayload: SOCKET_MESSAGE_MAX_BYTES,
    perMessageDeflate: { threshold: COMPRESS_FROM_BYTES, serverNoContextTakeover: true, clientNoContextTakeover: true },
  })
  readonly #answered = new WeakSet<WebSocket>()
  readonly #pages = new Set<WebSocket>()
  readonly #asking = new Map<number, (ws: WebSocket, unsaved: boolean) => void>()
  #nextAsk = 1
  readonly #options: EventSocketsOptions
  readonly #heartbeat: ReturnType<typeof setInterval>
  readonly #beat: ReturnType<typeof setInterval>

  constructor(options: EventSocketsOptions) {
    this.#options = options
    this.#heartbeat = setInterval(() => this.#ping(), options.heartbeatMs ?? HEARTBEAT_MS)
    this.#heartbeat.unref()
    this.#beat = setInterval(() => this.#sendBeat(), options.beatMs ?? BEAT_MS)
    this.#beat.unref()
  }

  upgrade(req: IncomingMessage, socket: Duplex, head: Buffer, route: EventRoute) {
    this.#server.handleUpgrade(req, socket, head, (ws) => this.#serve(ws, route, req))
  }

  get size() {
    return this.#server.clients.size
  }

  askUnsaved(waitMs = UNSAVED_WAIT_MS): Promise<boolean> {
    const asked = new Set([...this.#pages].filter((ws) => ws.readyState === WebSocket.OPEN))
    if (!asked.size) return Promise.resolve(false)
    const id = this.#nextAsk++
    return new Promise((resolve) => {
      let unsaved = false
      const finish = () => {
        clearTimeout(timer)
        this.#asking.delete(id)
        const silent = [...asked].some((ws) => ws.readyState === WebSocket.OPEN)
        resolve(unsaved || silent)
      }
      const timer = setTimeout(finish, waitMs)
      this.#asking.set(id, (ws, answer) => {
        if (!asked.delete(ws)) return
        if (answer) unsaved = true
        if (!asked.size) finish()
      })
      const query = JSON.stringify({ type: 'unsaved-query', id } satisfies ConsoleEvent)
      for (const ws of asked) ws.send(query)
    })
  }

  close() {
    clearInterval(this.#heartbeat)
    clearInterval(this.#beat)
    for (const ws of this.#server.clients) ws.close(GOING_AWAY)
    this.#server.close()
  }

  #serve(ws: WebSocket, route: EventRoute, req: IncomingMessage) {
    this.#answered.add(ws)
    if (route.kind === 'console') {
      const requests = new SocketRequests(req, (reply) => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(reply))
      })
      this.#pages.add(ws)
      ws.on('message', (data, isBinary) => {
        if (isBinary) return
        const text = String(data)
        const answer = unsavedAnswerOf(text)
        if (answer) this.#asking.get(answer.id)?.(ws, answer.unsaved)
        else requests.handle(text)
      })
      ws.once('close', () => {
        this.#pages.delete(ws)
        requests.close()
      })
    }
    ws.on('pong', () => this.#answered.add(ws))
    ws.on('error', () => ws.terminate())
    const send = (message: ConsoleEvent | ThreadStreamMessage | FilesEvent) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message))
    }
    let stop: () => void
    try {
      if (route.kind === 'console') stop = this.#greet(send, isHostRequest(req))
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

  #greet(deliver: (message: ConsoleEvent) => void, onHost: boolean) {
    const send = (message: ConsoleEvent) => {
      if (
        message.type === 'thread' &&
        (delegatedSession(message.thread.id) || delegatedProject(message.thread.projectId))
      )
        return
      if ('threadId' in message && delegatedSession(message.threadId)) return
      if ('projectId' in message && delegatedProject(message.projectId)) return
      deliver(
        message.type === 'providers' ? { ...message, providers: visibleProviders(message.providers, onHost) } : message,
      )
    }
    const stop = this.#options.hub.subscribe(send)
    const greeting = this.#options.greeting?.() ?? []
    for (const event of Array.isArray(greeting) ? greeting : [greeting]) send(event)
    return stop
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
