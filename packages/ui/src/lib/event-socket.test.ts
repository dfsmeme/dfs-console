import { describe, expect, it } from 'vitest'
import {
  type Closable,
  type EventSocketEnv,
  openEventSocket,
  RETRY_FIRST_MS,
  RETRY_MAX_MS,
  type SocketLike,
  shareWhileShown,
  socketUrl,
} from './event-socket'

class FakeSocket implements SocketLike {
  readyState = 0
  onopen: (() => void) | null = null
  onmessage: ((message: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  closedWith: number | null = null
  readonly path: string

  constructor(path: string) {
    this.path = path
  }

  close(code?: number) {
    this.closedWith = code ?? 1005
  }

  open() {
    this.readyState = 1
    this.onopen?.()
  }

  deliver(value: unknown) {
    this.onmessage?.({ data: JSON.stringify(value) })
  }

  drop(code = 1006) {
    this.onclose?.({ code })
  }
}

function fakeEnv() {
  const sockets: FakeSocket[] = []
  const timers: { run: () => void; ms: number; cancelled: boolean }[] = []
  const state = { unauthorized: false, reloads: 0, probes: [] as string[] }
  const env: EventSocketEnv = {
    connect: (path) => {
      const socket = new FakeSocket(path)
      sockets.push(socket)
      return socket
    },
    unauthorized: async (healthPath) => {
      state.probes.push(healthPath)
      return state.unauthorized
    },
    reload: () => {
      state.reloads += 1
    },
    schedule: (run, ms) => {
      const timer = { run, ms, cancelled: false }
      timers.push(timer)
      return () => {
        timer.cancelled = true
      }
    },
  }
  const fireTimer = () => {
    const timer = timers.find((t) => !t.cancelled)
    if (!timer) throw new Error('没有排着的重连')
    timer.cancelled = true
    timer.run()
  }
  return { env, sockets, timers, state, fireTimer }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const OPTIONS = { path: '/p/plugins/editor/api/events', healthPath: '/p/plugins/editor/api/health' }

describe('事件流的 WebSocket', () => {
  it('断线后重连，收到服务端重发的当前状态', async () => {
    const { env, sockets, fireTimer } = fakeEnv()
    const received: unknown[] = []
    openEventSocket({ ...OPTIONS, onMessage: (message) => received.push(message) }, env)
    sockets[0]?.deliver({ type: 'package', hash: 'a' })
    sockets[0]?.drop()
    await settle()
    fireTimer()
    expect(sockets[1]?.path).toBe(OPTIONS.path)
    sockets[1]?.deliver({ type: 'package', hash: 'b' })
    expect(received).toEqual([
      { type: 'package', hash: 'a' },
      { type: 'package', hash: 'b' },
    ])
  })

  it('断开后先查 api/health：401 就重载页面，不再重连', async () => {
    const { env, sockets, timers, state } = fakeEnv()
    openEventSocket({ ...OPTIONS, onMessage: () => {} }, env)
    state.unauthorized = true
    sockets[0]?.drop()
    await settle()
    expect(state.probes).toEqual([OPTIONS.healthPath])
    expect(state.reloads).toBe(1)
    expect(timers).toHaveLength(0)
  })

  it('重连退避：从 0.5 秒起翻倍，最多 10 秒，连上后归零', async () => {
    const { env, sockets, timers, fireTimer } = fakeEnv()
    openEventSocket({ ...OPTIONS, onMessage: () => {} }, env)
    for (let i = 0; i < 7; i++) {
      sockets[sockets.length - 1]?.drop()
      await settle()
      fireTimer()
    }
    expect(timers.map((t) => t.ms)).toEqual([RETRY_FIRST_MS, 1000, 2000, 4000, 8000, RETRY_MAX_MS, RETRY_MAX_MS])
    sockets[sockets.length - 1]?.open()
    sockets[sockets.length - 1]?.drop()
    await settle()
    expect(timers[timers.length - 1]?.ms).toBe(RETRY_FIRST_MS)
  })

  it('自己关掉的不重连，排着的重连也取消，关后到的消息不算', async () => {
    const { env, sockets, timers } = fakeEnv()
    const received: unknown[] = []
    const socket = openEventSocket({ ...OPTIONS, onMessage: (message) => received.push(message) }, env)
    sockets[0]?.drop()
    await settle()
    socket.close()
    expect(timers[0]?.cancelled).toBe(true)

    const other = fakeEnv()
    const closing = openEventSocket({ ...OPTIONS, onMessage: (message) => received.push(message) }, other.env)
    other.sockets[0]?.open()
    closing.close()
    expect(other.sockets[0]?.closedWith).toBe(1000)
    other.sockets[0]?.deliver({ type: 'source', files: [] })
    other.sockets[0]?.drop()
    await settle()
    expect(other.timers).toHaveLength(0)
    expect(received).toEqual([])
  })

  it('还在连接时关掉的，等连上再关（浏览器不报"连上前就关了"）', () => {
    const { env, sockets } = fakeEnv()
    const received: unknown[] = []
    openEventSocket({ ...OPTIONS, onMessage: (message) => received.push(message) }, env).close()
    expect(sockets[0]?.closedWith).toBeNull()
    sockets[0]?.open()
    expect(sockets[0]?.closedWith).toBe(1000)
    sockets[0]?.deliver({ type: 'source', files: [] })
    expect(received).toEqual([])
  })

  it('连上、断线、对方说不存在时各告诉调用方一声，地址每次连时现取', async () => {
    const { env, sockets, timers, state, fireTimer } = fakeEnv()
    const seen: string[] = []
    let seq = 0
    openEventSocket(
      {
        ...OPTIONS,
        path: () => `${OPTIONS.path}?after=${seq}`,
        goneCode: 4404,
        onMessage: () => {},
        onOpen: (reconnected) => seen.push(reconnected ? 'reopen' : 'open'),
        onDrop: () => seen.push('drop'),
        onGone: () => seen.push('gone'),
      },
      env,
    )
    sockets[0]?.open()
    seq = 7
    sockets[0]?.drop()
    await settle()
    fireTimer()
    expect(sockets[1]?.path).toBe(`${OPTIONS.path}?after=7`)
    sockets[1]?.open()
    sockets[1]?.drop(4404)
    await settle()
    expect(seen).toEqual(['open', 'drop', 'reopen', 'gone'])
    expect(state.probes).toHaveLength(1)
    expect(timers.filter((t) => !t.cancelled)).toHaveLength(0)
  })

  it('地址跟着页面的协议换成 ws 或 wss', () => {
    expect(socketUrl('/projects/p/plugins/editor/api/events', 'http://127.0.0.1:9010/projects/p/plugins/editor/')).toBe(
      'ws://127.0.0.1:9010/projects/p/plugins/editor/api/events',
    )
    expect(socketUrl('/api/events', 'https://box.tailnet.ts.net/')).toBe('wss://box.tailnet.ts.net/api/events')
  })
})

describe('有订阅时才开、前进后退缓存', () => {
  function tracker() {
    const opened: { closed: boolean }[] = []
    const open = (): Closable => {
      const entry = { closed: false }
      opened.push(entry)
      return {
        close: () => {
          entry.closed = true
        },
      }
    }
    return { opened, open }
  }

  it('第一个订阅时开，最后一个退订时关；重复退订不算', () => {
    const page = new EventTarget()
    const { opened, open } = tracker()
    const shared = shareWhileShown(open, page)
    expect(opened).toHaveLength(0)
    const first = shared.acquire()
    const second = shared.acquire()
    expect(opened).toHaveLength(1)
    first()
    first()
    expect(opened[0]?.closed).toBe(false)
    second()
    expect(opened[0]?.closed).toBe(true)
  })

  it('pagehide 时关，从缓存回来时重开；普通的 pageshow 不多开', () => {
    const page = new EventTarget()
    const { opened, open } = tracker()
    const shared = shareWhileShown(open, page)
    shared.acquire()
    page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }))
    expect(opened).toHaveLength(1)
    page.dispatchEvent(new Event('pagehide'))
    expect(opened[0]?.closed).toBe(true)
    page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    expect(opened).toHaveLength(2)
    expect(opened[1]?.closed).toBe(false)
  })

  it('藏在缓存里时订阅不开连接，回来再开；没人订阅时回来也不开', () => {
    const page = new EventTarget()
    const { opened, open } = tracker()
    const shared = shareWhileShown(open, page)
    page.dispatchEvent(new Event('pagehide'))
    const release = shared.acquire()
    expect(opened).toHaveLength(0)
    page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    expect(opened).toHaveLength(1)
    release()
    page.dispatchEvent(new Event('pagehide'))
    page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    expect(opened).toHaveLength(1)
  })
})
