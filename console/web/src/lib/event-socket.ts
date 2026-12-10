import { THREAD_GONE_CLOSE_CODE } from '../../../shared/event-stream'
import type { Closable } from './while-shown'

export const RETRY_FIRST_MS = 500
export const RETRY_MAX_MS = 10_000

const NORMAL_CLOSURE = 1000
const CONNECTING = 0

export interface SocketLike {
  readonly readyState: number
  onopen: (() => void) | null
  onmessage: ((message: { data: unknown }) => void) | null
  onclose: ((event: { code: number }) => void) | null
  close: (code?: number) => void
}

export interface EventSocketEnv {
  connect: (path: string) => SocketLike
  sessionExpired: () => Promise<boolean>
  reload: () => void
  schedule: (run: () => void, ms: number) => () => void
}

export interface EventSocketOptions<T> {
  path: () => string
  onMessage: (message: T) => void
  onOpen?: (reconnected: boolean) => void
  onDrop?: () => void
  onGone?: () => void
  reopened?: boolean
}

export function socketUrl(path: string, base: string) {
  const url = new URL(path, base)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.href
}

const browserEnv: EventSocketEnv = {
  connect: (path) => new WebSocket(socketUrl(path, location.href)) as unknown as SocketLike,
  sessionExpired: () =>
    fetch('/api/session', { credentials: 'same-origin' }).then(
      (res) => res.status === 401,
      () => false,
    ),
  reload: () => location.reload(),
  schedule: (run, ms) => {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
}

export function openEventSocket<T>(options: EventSocketOptions<T>, env: EventSocketEnv = browserEnv): Closable {
  let socket: SocketLike | null = null
  let cancelRetry: (() => void) | null = null
  let stopped = false
  let wasOpen = options.reopened ?? false
  let delay = RETRY_FIRST_MS

  const retry = () => {
    cancelRetry = env.schedule(() => {
      cancelRetry = null
      connect()
    }, delay)
    delay = Math.min(delay * 2, RETRY_MAX_MS)
  }

  const connect = () => {
    if (stopped) return
    const current = env.connect(options.path())
    socket = current
    current.onopen = () => {
      if (socket !== current) return
      delay = RETRY_FIRST_MS
      options.onOpen?.(wasOpen)
      wasOpen = true
    }
    current.onmessage = (message) => {
      if (socket !== current || typeof message.data !== 'string') return
      options.onMessage(JSON.parse(message.data) as T)
    }
    current.onclose = (event) => {
      if (socket !== current) return
      socket = null
      if (event.code === THREAD_GONE_CLOSE_CODE) {
        options.onGone?.()
        return
      }
      options.onDrop?.()
      void env.sessionExpired().then((expired) => {
        if (stopped) return
        if (expired) env.reload()
        else retry()
      })
    }
  }

  connect()
  return {
    close: () => {
      stopped = true
      cancelRetry?.()
      cancelRetry = null
      const current = socket
      socket = null
      if (current?.readyState === CONNECTING) current.onopen = () => current.close(NORMAL_CLOSURE)
      else current?.close(NORMAL_CLOSURE)
    },
  }
}
