export const RETRY_FIRST_MS = 500
export const RETRY_MAX_MS = 10_000

const NORMAL_CLOSURE = 1000
const CONNECTING = 0

export interface Closable {
  close: () => void
}

export interface SocketLike {
  readonly readyState: number
  onmessage: ((message: { data: unknown }) => void) | null
  onopen: (() => void) | null
  onclose: (() => void) | null
  close: (code?: number) => void
}

export interface EventSocketEnv {
  connect: (path: string) => SocketLike
  unauthorized: (healthPath: string) => Promise<boolean>
  reload: () => void
  schedule: (run: () => void, ms: number) => () => void
}

export interface EventSocketOptions<T> {
  path: string
  healthPath: string
  onMessage: (message: T) => void
}

export function socketUrl(path: string, base: string) {
  const url = new URL(path, base)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.href
}

const browserEnv: EventSocketEnv = {
  connect: (path) => new WebSocket(socketUrl(path, location.href)) as unknown as SocketLike,
  unauthorized: (healthPath) =>
    fetch(healthPath, { credentials: 'same-origin' }).then(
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
    const current = env.connect(options.path)
    socket = current
    current.onopen = () => {
      if (socket === current) delay = RETRY_FIRST_MS
    }
    current.onmessage = (message) => {
      if (socket !== current || typeof message.data !== 'string') return
      options.onMessage(JSON.parse(message.data) as T)
    }
    current.onclose = () => {
      if (socket !== current) return
      socket = null
      void env.unauthorized(options.healthPath).then((unauthorized) => {
        if (stopped) return
        if (unauthorized) env.reload()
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

export function shareWhileShown(open: () => Closable, page: EventTarget = window) {
  let users = 0
  let shown = true
  let current: Closable | null = null
  const sync = () => {
    const wanted = users > 0 && shown
    if (wanted && !current) current = open()
    else if (!wanted && current) {
      current.close()
      current = null
    }
  }
  page.addEventListener('pagehide', () => {
    shown = false
    sync()
  })
  page.addEventListener('pageshow', (event) => {
    if (!(event as PageTransitionEvent).persisted) return
    shown = true
    sync()
  })
  return {
    acquire: () => {
      users += 1
      sync()
      let released = false
      return () => {
        if (released) return
        released = true
        users -= 1
        sync()
      }
    },
  }
}
