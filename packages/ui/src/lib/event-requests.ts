import { carriedHeaders, isGuardedWrite, stampHeaders, watchStale } from './page-version'

export const SOCKET_REQUEST_WAIT_MS = 10_000
export const SOCKET_MESSAGE_MAX_BYTES = 1024 * 1024 - 1024

export interface RequestSocket {
  send?: (data: string) => void
}

interface Pending {
  resolve: (response: Response) => void
  reject: (error: Error) => void
  cancel: () => void
}

interface Reply {
  $reply: number
  status: number
  type: string | null
  body: string
}

export function requestPrefixOf(path: string) {
  const pathname = path.split('?', 1)[0] ?? ''
  const at = pathname.indexOf('/api/')
  return at < 0 ? null : pathname.slice(0, at + '/api/'.length)
}

export function replyOf(value: unknown): Reply | null {
  if (!value || typeof value !== 'object') return null
  const reply = value as Partial<Reply>
  return typeof reply.$reply === 'number' && typeof reply.status === 'number' && typeof reply.body === 'string'
    ? (reply as Reply)
    : null
}

const channels = new Set<RequestChannel>()

export class RequestChannel {
  readonly prefix: string
  recovering = false
  #socket: RequestSocket | null = null
  #next = 1
  readonly #pending = new Map<number, Pending>()
  readonly #schedule: (run: () => void, ms: number) => () => void

  constructor(prefix: string, schedule: (run: () => void, ms: number) => () => void) {
    this.prefix = prefix
    this.#schedule = schedule
    channels.add(this)
  }

  attach(socket: RequestSocket | null) {
    this.#socket = socket
    if (socket) return
    this.recovering = false
    this.#failAll()
  }

  close() {
    channels.delete(this)
    this.attach(null)
  }

  usable(pathname: string) {
    return this.recovering && this.#socket?.send !== undefined && pathname.startsWith(this.prefix)
  }

  tooLarge(path: string, body: string) {
    const message = JSON.stringify({ $request: this.#next, method: 'POST', path, body })
    return new TextEncoder().encode(message).length > SOCKET_MESSAGE_MAX_BYTES
  }

  receive(value: unknown) {
    const reply = replyOf(value)
    if (!reply) return false
    const pending = this.#pending.get(reply.$reply)
    if (!pending) return true
    this.#pending.delete(reply.$reply)
    pending.cancel()
    pending.resolve(
      new Response(reply.body, { status: reply.status, headers: reply.type ? { 'content-type': reply.type } : {} }),
    )
    return true
  }

  request(path: string, body: string | null = null, headers: Record<string, string> = {}): Promise<Response> {
    const socket = this.#socket
    if (!socket?.send) return Promise.reject(new Error('closed'))
    const id = this.#next++
    const carried = Object.keys(headers).length ? { headers } : {}
    const message = JSON.stringify(
      body === null ? { $request: id, path, ...carried } : { $request: id, method: 'POST', path, body, ...carried },
    )
    return new Promise<Response>((resolve, reject) => {
      const cancel = this.#schedule(() => {
        this.#pending.delete(id)
        reject(new Error('timeout'))
      }, SOCKET_REQUEST_WAIT_MS)
      this.#pending.set(id, { resolve, reject, cancel })
      try {
        socket.send?.(message)
      } catch (error) {
        this.#pending.delete(id)
        cancel()
        reject(error as Error)
      }
    })
  }

  #failAll() {
    for (const pending of this.#pending.values()) {
      pending.cancel()
      pending.reject(new Error('closed'))
    }
    this.#pending.clear()
  }
}

export function channelFor(pathname: string) {
  for (const channel of channels) if (channel.usable(pathname)) return channel
  return null
}

export function fetchThroughEvents(input: string, given?: RequestInit): Promise<Response> {
  const method = (given?.method ?? 'GET').toUpperCase()
  if (typeof location === 'undefined') return fetch(input, given)
  const url = new URL(input, location.href)
  const guarded = isGuardedWrite(method, url, location.origin)
  const init = guarded ? { ...given, headers: stampHeaders(given?.headers) } : given
  const direct = () => (guarded ? fetch(input, init).then(watchStale) : fetch(input, init))
  const body = init?.body ?? null
  const writes = method === 'POST' && typeof body === 'string'
  if (!(method === 'GET' && body === null) && !writes) return direct()
  if (url.origin !== location.origin) return direct()
  const channel = channelFor(url.pathname)
  if (!channel || (writes && channel.tooLarge(url.pathname + url.search, body))) return direct()
  const signal = init?.signal
  signal?.throwIfAborted()
  const sent = channel.request(
    url.pathname + url.search,
    writes ? body : null,
    guarded ? carriedHeaders(init?.headers as Headers) : {},
  )
  const viaSocket = writes
    ? sent.then(watchStale, (error: Error) => Promise.reject(new TypeError(`${error.message} (event socket)`)))
    : sent.catch(() => direct())
  if (!signal) return viaSocket
  return new Promise<Response>((resolve, reject) => {
    const aborted = () => reject(signal.reason)
    signal.addEventListener('abort', aborted, { once: true })
    viaSocket.then(resolve, reject).finally(() => signal.removeEventListener('abort', aborted))
  })
}
