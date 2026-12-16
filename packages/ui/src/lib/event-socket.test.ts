import { describe, expect, it, vi } from 'vitest'
import {
  type Closable,
  type EventSocketEnv,
  LOST_AFTER_MS,
  OPEN_TIMEOUT_MS,
  openEventSocket,
  QUIET_RECONNECT_MS,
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
  readonly sent: string[] = []
  readonly path: string

  send(data: string) {
    this.sent.push(data)
  }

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

  beat() {
    this.onmessage?.({ data: new Blob([]) })
  }

  drop(code = 1006) {
    this.onclose?.({ code })
  }
}

function fakeEnv() {
  const sockets: FakeSocket[] = []
  const timers: { run: () => void; ms: number; cancelled: boolean }[] = []
  const state = { unauthorized: false as boolean | null, reloads: 0, probes: [] as string[] }
  const clock = { at: 0, ticks: [] as (() => void)[], wakes: [] as (() => void)[] }
  const env: EventSocketEnv = {
    clock: {
      now: () => clock.at,
      repeat: (run) => {
        clock.ticks.push(run)
        return () => clock.ticks.splice(clock.ticks.indexOf(run), 1)
      },
      onWake: (run) => {
        clock.wakes.push(run)
        return () => clock.wakes.splice(clock.wakes.indexOf(run), 1)
      },
    },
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
  const pending = () => timers.filter((t) => !t.cancelled)
  const pass = (ms: number) => {
    for (let left = ms; left > 0; left -= 1000) {
      clock.at += Math.min(1000, left)
      for (const tick of [...clock.ticks]) tick()
    }
  }
  const sleep = (ms: number) => {
    clock.at += ms
    for (const tick of [...clock.ticks]) tick()
  }
  const wake = () => {
    for (const run of [...clock.wakes]) run()
  }
  const last = () => sockets[sockets.length - 1] as FakeSocket
  return { env, sockets, timers, state, clock, fireTimer, pending, pass, sleep, wake, last }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const OPTIONS = { path: '/p/plugins/editor/api/events', healthPath: '/p/plugins/editor/api/health' }

describe('事件流的 WebSocket', () => {
  it('收到的消息能经同一条连接回话；连接换了就不再回到旧的上', async () => {
    const { env, sockets, fireTimer } = fakeEnv()
    const replies: ((answer: unknown) => void)[] = []
    openEventSocket({ ...OPTIONS, requests: false, onMessage: (_message, reply) => replies.push(reply) }, env)
    sockets[0]?.open()
    sockets[0]?.deliver({ type: 'unsaved-query', id: 1 })
    replies[0]?.({ type: 'unsaved', id: 1, unsaved: false })
    expect(sockets[0]?.sent).toEqual(['{"type":"unsaved","id":1,"unsaved":false}'])
    sockets[0]?.drop()
    await settle()
    fireTimer()
    sockets[1]?.open()
    replies[0]?.({ type: 'unsaved', id: 1, unsaved: true })
    expect(sockets[0]?.sent).toHaveLength(1)
    expect(sockets[1]?.sent).toEqual([])
  })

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
    expect(timers.filter((t) => !t.cancelled)).toHaveLength(0)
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

  it('断开后马上排重连，不等查登录状态；查不到（连不上工作台）时最多隔 2 秒再连', async () => {
    const { env, sockets, timers, state, fireTimer } = fakeEnv()
    openEventSocket({ ...OPTIONS, onMessage: () => {} }, env)
    state.unauthorized = null
    for (let i = 0; i < 6; i++) {
      sockets[sockets.length - 1]?.drop()
      expect(timers.filter((t) => !t.cancelled)).toHaveLength(1)
      await settle()
      fireTimer()
    }
    expect(timers.map((t) => t.ms)).toEqual([RETRY_FIRST_MS, 1000, 2000, 2000, 2000, 2000])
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
    expect(state.probes).toHaveLength(2)
    expect(timers.filter((t) => !t.cancelled)).toHaveLength(0)
  })

  it('地址跟着页面的协议换成 ws 或 wss', () => {
    expect(socketUrl('/projects/p/plugins/editor/api/events', 'http://127.0.0.1:9010/projects/p/plugins/editor/')).toBe(
      'ws://127.0.0.1:9010/projects/p/plugins/editor/api/events',
    )
    expect(socketUrl('/api/events', 'https://box.tailnet.ts.net/')).toBe('wss://box.tailnet.ts.net/api/events')
  })
})

describe('页面自己判断连接死了没有', () => {
  function watch() {
    const fake = fakeEnv()
    const seen: string[] = []
    const received: unknown[] = []
    const socket = openEventSocket(
      {
        ...OPTIONS,
        onMessage: (message) => received.push(message),
        onOpen: (reconnected) => seen.push(reconnected ? 'reopen' : 'open'),
        onDrop: () => seen.push('drop'),
      },
      fake.env,
    )
    fake.sockets[0]?.open()
    return { ...fake, seen, received, socket }
  }

  it('收到心跳（二进制消息）就算活着，心跳不交给调用方', () => {
    const { sockets, seen, received, pass } = watch()
    for (let i = 0; i < 6; i++) {
      pass(10_000)
      sockets[0]?.beat()
    }
    expect(sockets).toHaveLength(1)
    expect(seen).toEqual(['open'])
    expect(received).toEqual([])
  })

  it('醒着时 25 秒什么都没收到：告诉调用方断了，不查登录状态，马上换一条新连接', () => {
    const { sockets, seen, state, pass, fireTimer, timers } = watch()
    pass(LOST_AFTER_MS)
    expect(sockets).toHaveLength(1)
    pass(1000)
    expect(seen).toEqual(['open', 'drop'])
    expect(sockets[0]?.closedWith).not.toBeNull()
    expect(state.probes).toEqual([])
    expect(timers[timers.length - 1]?.ms).toBe(RETRY_FIRST_MS)
    fireTimer()
    sockets[1]?.open()
    expect(seen).toEqual(['open', 'drop', 'reopen'])
  })

  it('睡醒时悄悄重连：3 秒内连上就不告诉调用方断过，只说一声重新连上了', () => {
    const { sockets, seen, sleep, pass } = watch()
    sleep(120_000)
    expect(sockets).toHaveLength(2)
    expect(sockets[0]?.closedWith).not.toBeNull()
    pass(1000)
    sockets[1]?.open()
    pass(QUIET_RECONNECT_MS)
    expect(seen).toEqual(['open', 'reopen'])
  })

  it('睡醒后 3 秒还没连上才告诉调用方断了', () => {
    const { sockets, seen, sleep, fireTimer, pending } = watch()
    sleep(120_000)
    expect(seen).toEqual(['open'])
    expect(pending().map((t) => t.ms)).toEqual([QUIET_RECONNECT_MS])
    fireTimer()
    expect(seen).toEqual(['open', 'drop'])
    sockets[1]?.open()
    expect(seen).toEqual(['open', 'drop', 'reopen'])
  })

  it('睡醒后重连被立刻拒绝（网卡还没起来）也不闪"断了"，照旧等满 3 秒', async () => {
    const { sockets, seen, sleep, pending } = watch()
    sleep(120_000)
    sockets[1]?.drop()
    await settle()
    expect(seen).toEqual(['open'])
    expect(pending().map((t) => t.ms)).toEqual([QUIET_RECONNECT_MS, RETRY_FIRST_MS])
  })

  it('只睡了一会儿、最近还收到过消息的连接不动', () => {
    const { sockets, seen, sleep, wake } = watch()
    sleep(8000)
    wake()
    expect(sockets).toHaveLength(1)
    expect(seen).toEqual(['open'])
  })

  it('网络恢复、回到前台时马上查：安静超过 15 秒的换新连接，等着重连的不再等', async () => {
    const { sockets, seen, pass, wake, pending, state } = watch()
    pass(16_000)
    wake()
    expect(sockets).toHaveLength(2)
    sockets[1]?.drop()
    await settle()
    expect(state.probes).toEqual([OPTIONS.healthPath])
    expect(pending().some((t) => t.ms === RETRY_FIRST_MS)).toBe(true)
    wake()
    expect(sockets).toHaveLength(3)
    expect(pending().filter((t) => t.ms === RETRY_FIRST_MS)).toHaveLength(0)
    sockets[2]?.open()
    expect(seen).toEqual(['open', 'reopen'])
  })

  it('6 秒没连上就换一条，连不上时不越等越久', () => {
    const { sockets, pass, fireTimer, pending } = watch()
    pass(LOST_AFTER_MS + 1000)
    for (let i = 0; i < 5; i++) {
      fireTimer()
      pass(OPEN_TIMEOUT_MS + 1000)
      expect(pending().map((t) => t.ms)).toEqual([RETRY_FIRST_MS])
    }
    expect(sockets).toHaveLength(6)
    expect(sockets.slice(0, 5).every((socket) => socket.closedWith !== null)).toBe(true)
  })

  it('误判（连接其实还活着，只是一时没消息）：只多重连一次，旧连接后来到的消息不算，不出错', () => {
    const { sockets, seen, received, pass, fireTimer } = watch()
    pass(LOST_AFTER_MS + 1000)
    sockets[0]?.deliver({ type: 'late' })
    sockets[0]?.drop()
    fireTimer()
    sockets[1]?.open()
    sockets[1]?.deliver({ type: 'snapshot' })
    for (let i = 0; i < 6; i++) {
      pass(10_000)
      sockets[1]?.beat()
    }
    expect(sockets).toHaveLength(2)
    expect(seen).toEqual(['open', 'drop', 'reopen'])
    expect(received).toEqual([{ type: 'snapshot' }])
  })

  it('告诉调用方断了以后，这个页面的读数据先等着，连上了再发', async () => {
    vi.resetModules()
    const fresh = await import('./event-socket')
    const fake = fakeEnv()
    const socket = fresh.openEventSocket({ ...OPTIONS, onMessage: () => {} }, fake.env)
    fake.sockets[0]?.open()
    expect(fresh.eventsLost()).toBe(false)
    fake.sleep(120_000)
    expect(fresh.eventsLost()).toBe(false)
    fake.fireTimer()
    expect(fresh.eventsLost()).toBe(true)
    let back = false
    void fresh.whenEventsBack().then(() => {
      back = true
    })
    await settle()
    expect(back).toBe(false)
    fake.sockets[1]?.open()
    await settle()
    expect(back).toBe(true)
    expect(fresh.eventsLost()).toBe(false)
    fake.pass(LOST_AFTER_MS + 1000)
    expect(fresh.eventsLost()).toBe(true)
    socket.close()
    expect(fresh.eventsLost()).toBe(false)
  })

  it('断过又连上后，经这条连接读数，直到 HTTP 那边查得通；回复按编号只套用一次，不交给调用方', async () => {
    vi.resetModules()
    const fresh = await import('./event-socket')
    const requests = await import('./event-requests')
    const fake = fakeEnv()
    const received: unknown[] = []
    const path = '/projects/p/plugins/storyboard/api/events'
    fresh.openEventSocket({ path, healthPath: OPTIONS.healthPath, onMessage: (m) => received.push(m) }, fake.env)
    fake.sockets[0]?.open()
    expect(requests.channelFor('/projects/p/plugins/storyboard/api/storyboard')).toBeNull()
    fake.state.unauthorized = null
    fake.sleep(120_000)
    fake.sockets[1]?.open()
    const channel = requests.channelFor('/projects/p/plugins/storyboard/api/storyboard')
    expect(channel).not.toBeNull()
    expect(requests.channelFor('/api/projects')).toBeNull()
    const reading = channel?.request('/projects/p/plugins/storyboard/api/storyboard?owner=o') as Promise<Response>
    expect(JSON.parse(fake.sockets[1]?.sent[0] ?? '')).toEqual({
      $request: 1,
      path: '/projects/p/plugins/storyboard/api/storyboard?owner=o',
    })
    const reply = { $reply: 1, status: 200, type: 'application/json', body: '{"revision":3}' }
    fake.sockets[1]?.deliver(reply)
    fake.sockets[1]?.deliver(reply)
    expect(await (await reading).json()).toEqual({ revision: 3 })
    expect(received).toEqual([])
    await settle()
    expect(requests.channelFor('/projects/p/plugins/storyboard/api/x')).not.toBeNull()
    fake.state.unauthorized = false
    fake.fireTimer()
    await settle()
    expect(requests.channelFor('/projects/p/plugins/storyboard/api/x')).toBeNull()
  })

  it('经连接读数时连接断了或超时，调用方拿到失败（再走 HTTP）', async () => {
    vi.resetModules()
    const fresh = await import('./event-socket')
    const requests = await import('./event-requests')
    const fake = fakeEnv()
    fresh.openEventSocket({ ...OPTIONS, onMessage: () => {} }, fake.env)
    fake.sockets[0]?.open()
    fake.state.unauthorized = null
    fake.sleep(120_000)
    fake.sockets[1]?.open()
    const channel = requests.channelFor('/p/plugins/editor/api/state') as NonNullable<
      ReturnType<typeof requests.channelFor>
    >
    const dropped = channel.request('/p/plugins/editor/api/state')
    fake.sockets[1]?.drop()
    await expect(dropped).rejects.toThrow('closed')
    expect(requests.channelFor('/p/plugins/editor/api/state')).toBeNull()
  })

  it('恢复期里的写也经连接发；连接断了就报错，不再走 HTTP 重发', async () => {
    vi.resetModules()
    const fresh = await import('./event-socket')
    const requests = await import('./event-requests')
    const fake = fakeEnv()
    const fetched: string[] = []
    vi.stubGlobal('location', new URL('https://console.test/p/plugins/editor/'))
    vi.stubGlobal('fetch', (input: string) => {
      fetched.push(input)
      return Promise.resolve(new Response('{}'))
    })
    try {
      fresh.openEventSocket({ ...OPTIONS, onMessage: () => {} }, fake.env)
      fake.sockets[0]?.open()
      fake.state.unauthorized = null
      fake.sleep(120_000)
      fake.sockets[1]?.open()
      const init = { method: 'POST', body: '{"text":"你好"}' }
      const sent = requests.fetchThroughEvents('/p/plugins/editor/api/send', init)
      const message = JSON.parse(fake.sockets[1]?.sent[0] ?? '')
      expect(message).toMatchObject({
        $request: 1,
        method: 'POST',
        path: '/p/plugins/editor/api/send',
        body: '{"text":"你好"}',
      })
      expect(Object.keys(message.headers)).toEqual(['x-dfs-write-id'])
      fake.sockets[1]?.deliver({ $reply: 1, status: 200, type: 'application/json', body: '{"ok":true}' })
      expect(await (await sent).json()).toEqual({ ok: true })
      await requests.fetchThroughEvents('/p/plugins/editor/api/send', { method: 'POST', body: 'x'.repeat(2 << 20) })
      expect(fake.sockets[1]?.sent).toHaveLength(1)
      const lost = requests.fetchThroughEvents('/p/plugins/editor/api/send', init)
      fake.sockets[1]?.drop()
      await expect(lost).rejects.toThrow(TypeError)
      expect(fetched).toEqual(['/p/plugins/editor/api/send'])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('关掉以后不再查，也不再响应唤醒', () => {
    const { sockets, socket, clock, sleep, wake } = watch()
    socket.close()
    expect(clock.ticks).toHaveLength(0)
    expect(clock.wakes).toHaveLength(0)
    sleep(120_000)
    wake()
    expect(sockets).toHaveLength(1)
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
