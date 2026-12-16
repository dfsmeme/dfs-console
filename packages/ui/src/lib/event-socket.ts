import { RequestChannel, type RequestSocket, requestPrefixOf } from './event-requests'

export const RETRY_FIRST_MS = 500
export const RETRY_MAX_MS = 10_000
export const UNREACHABLE_RETRY_MAX_MS = 2_000
export const LOST_AFTER_MS = 25_000
export const QUIET_AFTER_MS = 15_000
export const OPEN_TIMEOUT_MS = 6_000
export const HEALTH_TIMEOUT_MS = 3_000
export const QUIET_RECONNECT_MS = 3_000
export const CHECK_MS = 1_000
export const ASLEEP_AFTER_MS = 5_000

const NORMAL_CLOSURE = 1000
const CONNECTING = 0

export interface Closable {
  close: () => void
}

export interface SocketLike extends RequestSocket {
  readonly readyState: number
  onmessage: ((message: { data: unknown }) => void) | null
  onopen: (() => void) | null
  onclose: ((event: { code: number }) => void) | null
  close: (code?: number) => void
}

export interface EventSocketClock {
  now: () => number
  repeat: (run: () => void, ms: number) => () => void
  onWake: (run: () => void) => () => void
}

export interface EventSocketEnv {
  connect: (path: string) => SocketLike
  unauthorized: (healthPath: string) => Promise<boolean | null>
  reload: () => void
  schedule: (run: () => void, ms: number) => () => void
  clock?: EventSocketClock
}

export interface EventSocketOptions<T> {
  path: string | (() => string)
  healthPath: string
  onMessage: (message: T, reply: (answer: unknown) => void) => void
  onOpen?: (reconnected: boolean) => void
  onDrop?: () => void
  goneCode?: number
  onGone?: () => void
  reopened?: boolean
  requests?: boolean
}

export function socketUrl(path: string, base: string) {
  const url = new URL(path, base)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.href
}

const lost = new Set<object>()
let waiting: (() => void)[] = []

function markLost(key: object, isLost: boolean) {
  if (isLost) {
    lost.add(key)
    return
  }
  if (!lost.delete(key) || lost.size) return
  const ready = waiting
  waiting = []
  for (const resolve of ready) resolve()
}

export function eventsLost() {
  return lost.size > 0
}

export function whenEventsBack(): Promise<void> {
  if (!lost.size) return Promise.resolve()
  return new Promise((resolve) => waiting.push(resolve))
}

const browserClock: EventSocketClock = {
  now: () => Date.now(),
  repeat: (run, ms) => {
    const timer = setInterval(run, ms)
    return () => clearInterval(timer)
  },
  onWake: (run) => {
    const shown = () => {
      if (document.visibilityState === 'visible') run()
    }
    window.addEventListener('online', run)
    window.addEventListener('focus', shown)
    document.addEventListener('visibilitychange', shown)
    return () => {
      window.removeEventListener('online', run)
      window.removeEventListener('focus', shown)
      document.removeEventListener('visibilitychange', shown)
    }
  },
}

const browserEnv: EventSocketEnv = {
  connect: (path) => {
    return new WebSocket(socketUrl(path, location.href)) as unknown as SocketLike
  },
  unauthorized: (healthPath) =>
    fetch(healthPath, { credentials: 'same-origin', signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) }).then(
      (res) => res.status === 401,
      () => null,
    ),
  reload: () => location.reload(),
  schedule: (run, ms) => {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
  clock: browserClock,
}

export function openEventSocket<T>(options: EventSocketOptions<T>, env: EventSocketEnv = browserEnv): Closable {
  const clock = env.clock
  const now = () => clock?.now() ?? 0
  let socket: SocketLike | null = null
  let opened = false
  let heard = now()
  let cancelRetry: (() => void) | null = null
  let cancelQuietDrop: (() => void) | null = null
  let stopped = false
  let dropped = false
  let wasOpen = options.reopened ?? false
  let delay = RETRY_FIRST_MS
  let disrupted = false
  const key = {}
  const firstPath = typeof options.path === 'string' ? options.path : options.path()
  const prefix =
    options.requests === false
      ? null
      : requestPrefixOf(new URL(firstPath, typeof location === 'undefined' ? 'http://page/' : location.href).pathname)
  const channel = prefix ? new RequestChannel(prefix, env.schedule) : null

  const recover = (current: SocketLike) => {
    void env.unauthorized(options.healthPath).then((unauthorized) => {
      if (stopped || socket !== current || !channel) return
      if (unauthorized) env.reload()
      else if (unauthorized === null) env.schedule(() => recover(current), RETRY_FIRST_MS)
      else channel.recovering = false
    })
  }

  const drop = () => {
    cancelQuietDrop?.()
    cancelQuietDrop = null
    if (dropped) return
    dropped = true
    markLost(key, true)
    options.onDrop?.()
  }

  const retry = () => {
    cancelRetry = env.schedule(() => {
      cancelRetry = null
      connect()
    }, delay)
    delay = Math.min(delay * 2, RETRY_MAX_MS)
  }

  const connectNow = () => {
    cancelRetry?.()
    cancelRetry = null
    delay = RETRY_FIRST_MS
    connect()
  }

  const abandon = (quiet: boolean) => {
    const current = socket
    if (!current) return
    socket = null
    opened = false
    current.onopen = null
    current.onmessage = null
    current.onclose = null
    current.close()
    disrupted = true
    channel?.attach(null)
    if (!quiet) drop()
    else if (!dropped && !cancelQuietDrop) cancelQuietDrop = env.schedule(drop, QUIET_RECONNECT_MS)
  }

  const connect = (path = typeof options.path === 'string' ? options.path : options.path()) => {
    if (stopped) return
    const current = env.connect(path)
    socket = current
    opened = false
    heard = now()
    current.onopen = () => {
      if (socket !== current) return
      opened = true
      heard = now()
      delay = RETRY_FIRST_MS
      cancelQuietDrop?.()
      cancelQuietDrop = null
      dropped = false
      markLost(key, false)
      if (channel) {
        channel.attach(current)
        if (disrupted) {
          channel.recovering = true
          recover(current)
        }
      }
      disrupted = false
      options.onOpen?.(wasOpen)
      wasOpen = true
    }
    current.onmessage = (message) => {
      if (socket !== current) return
      heard = now()
      if (typeof message.data !== 'string') return
      const value = JSON.parse(message.data) as unknown
      if (channel?.receive(value)) return
      options.onMessage(value as T, (answer) => {
        if (socket === current && opened) current.send?.(JSON.stringify(answer))
      })
    }
    current.onclose = (event) => {
      if (socket !== current) return
      socket = null
      opened = false
      disrupted = true
      channel?.attach(null)
      if (options.goneCode !== undefined && event.code === options.goneCode) {
        cancelQuietDrop?.()
        cancelQuietDrop = null
        markLost(key, false)
        options.onGone?.()
        return
      }
      if (!cancelQuietDrop) drop()
      const waited = delay
      retry()
      void env.unauthorized(options.healthPath).then((unauthorized) => {
        if (stopped) return
        if (unauthorized) {
          cancelRetry?.()
          cancelRetry = null
          env.reload()
        } else if (unauthorized === null) delay = Math.min(waited * 2, UNREACHABLE_RETRY_MAX_MS)
      })
    }
  }

  const stale = (quietAfter: number) => {
    if (!socket) return false
    const silent = now() - heard
    return opened ? silent > quietAfter : silent > OPEN_TIMEOUT_MS
  }

  const check = () => {
    if (stopped || !stale(LOST_AFTER_MS)) return
    abandon(!opened && !dropped && cancelQuietDrop !== null)
    delay = RETRY_FIRST_MS
    retry()
  }

  const wake = () => {
    if (stopped) return
    if (stale(QUIET_AFTER_MS)) {
      abandon(true)
      connectNow()
    } else if (cancelRetry) connectNow()
  }

  let lastTick = now()
  const stopTicks = clock?.repeat(() => {
    const at = now()
    const asleep = at - lastTick > ASLEEP_AFTER_MS
    lastTick = at
    if (asleep) wake()
    else check()
  }, CHECK_MS)
  const stopWake = clock?.onWake(wake)

  connect(firstPath)
  return {
    close: () => {
      stopped = true
      markLost(key, false)
      channel?.close()
      stopTicks?.()
      stopWake?.()
      cancelRetry?.()
      cancelRetry = null
      cancelQuietDrop?.()
      cancelQuietDrop = null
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
