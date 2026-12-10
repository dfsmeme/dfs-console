import { describe, expect, it } from 'vitest'
import type { ThreadEvent } from '../../../shared/api'
import { THREAD_GONE_CLOSE_CODE, threadEventsPath } from '../../../shared/event-stream'
import {
  type EventSocketEnv,
  openEventSocket,
  RETRY_FIRST_MS,
  RETRY_MAX_MS,
  type SocketLike,
  socketUrl,
} from './event-socket'
import { applyEvent, EMPTY_THREAD } from './thread-state'
import { openWhileShown } from './while-shown'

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
  const state = { expired: false, reloads: 0, sessionChecks: 0 }
  const env: EventSocketEnv = {
    connect: (path) => {
      const socket = new FakeSocket(path)
      sockets.push(socket)
      return socket
    },
    sessionExpired: async () => {
      state.sessionChecks += 1
      return state.expired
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

function threadEvent(seq: number): ThreadEvent {
  return {
    seq,
    threadId: 'thr_1',
    kind: 'turn',
    itemId: `turn_${seq}`,
    turnId: `turn_${seq}`,
    at: seq,
    data: { type: 'started' },
  }
}

function followThread(env: EventSocketEnv) {
  let lastSeq = 0
  const received: number[] = []
  const socket = openEventSocket<ThreadEvent>(
    {
      path: () => threadEventsPath('thr_1', lastSeq),
      onMessage: (event) => {
        lastSeq = Math.max(lastSeq, event.seq)
        received.push(event.seq)
      },
    },
    env,
  )
  return { socket, received }
}

describe('事件流的 WebSocket', () => {
  it('断线时告诉调用方（界面据此显示"正在重新连接"），自己关的和对话不存在的不算', async () => {
    const { env, sockets, fireTimer } = fakeEnv()
    const drops: number[] = []
    const opens: boolean[] = []
    const socket = openEventSocket<ThreadEvent>(
      {
        path: () => '/api/threads/thr_1/events',
        onMessage: () => {},
        onOpen: (reconnected) => opens.push(reconnected),
        onDrop: () => drops.push(Date.now()),
      },
      env,
    )
    sockets[0]?.open()
    sockets[0]?.drop()
    expect(drops).toHaveLength(1)
    await settle()
    fireTimer()
    sockets[1]?.open()
    expect(opens).toEqual([false, true])
    sockets[1]?.drop(THREAD_GONE_CLOSE_CODE)
    expect(drops).toHaveLength(1)
    socket.close()
    expect(drops).toHaveLength(1)
  })

  it('断线后按最后收到的 seq 续上', async () => {
    const { env, sockets, fireTimer } = fakeEnv()
    const { received } = followThread(env)
    expect(sockets[0]?.path).toBe('/api/threads/thr_1/events')
    sockets[0]?.open()
    sockets[0]?.deliver(threadEvent(1))
    sockets[0]?.deliver(threadEvent(2))
    sockets[0]?.drop()
    await settle()
    fireTimer()
    expect(sockets[1]?.path).toBe('/api/threads/thr_1/events?after=2')
    sockets[1]?.open()
    sockets[1]?.deliver(threadEvent(3))
    expect(received).toEqual([1, 2, 3])
  })

  it('同一个 seq 收到两次，时间线只算一次', () => {
    const once = applyEvent(EMPTY_THREAD, threadEvent(1))
    expect(applyEvent(once, threadEvent(1))).toBe(once)
    expect(once.turns).toEqual(['turn_1'])
  })

  it('会话失效时重载页面去配对，不再重连', async () => {
    const { env, sockets, timers, state } = fakeEnv()
    followThread(env)
    state.expired = true
    sockets[0]?.drop()
    await settle()
    expect(state.reloads).toBe(1)
    expect(timers).toHaveLength(0)
  })

  it('对话不存在（4404，含开着时被删了）时告诉调用方，不查会话也不重连', async () => {
    const { env, sockets, timers, state } = fakeEnv()
    const gone: string[] = []
    openEventSocket<ThreadEvent>(
      { path: () => threadEventsPath('thr_1'), onMessage: () => {}, onGone: () => gone.push('thr_1') },
      env,
    )
    sockets[0]?.open()
    sockets[0]?.drop(THREAD_GONE_CLOSE_CODE)
    await settle()
    expect(gone).toEqual(['thr_1'])
    expect(state.sessionChecks).toBe(0)
    expect(timers).toHaveLength(0)
  })

  it('重连退避：从 0.5 秒起翻倍，最多 10 秒，连上后归零', async () => {
    const { env, sockets, timers, fireTimer } = fakeEnv()
    followThread(env)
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

  it('自己关掉的不重连，排着的重连也取消', async () => {
    const { env, sockets, timers } = fakeEnv()
    const { socket } = followThread(env)
    sockets[0]?.drop()
    await settle()
    expect(timers).toHaveLength(1)
    socket.close()
    expect(timers[0]?.cancelled).toBe(true)
    expect(sockets).toHaveLength(1)

    const second = fakeEnv()
    const other = followThread(second.env)
    second.sockets[0]?.open()
    other.socket.close()
    expect(second.sockets[0]?.closedWith).toBe(1000)
    second.sockets[0]?.drop(1000)
    second.sockets[0]?.deliver(threadEvent(9))
    await settle()
    expect(second.timers).toHaveLength(0)
    expect(other.received).toEqual([])
  })

  it('还在连接时关掉的，等连上再关（浏览器不报"连上前就关了"），连上后的消息不算', async () => {
    const { env, sockets, timers } = fakeEnv()
    const { socket, received } = followThread(env)
    socket.close()
    expect(sockets[0]?.closedWith).toBeNull()
    sockets[0]?.open()
    expect(sockets[0]?.closedWith).toBe(1000)
    sockets[0]?.deliver(threadEvent(1))
    sockets[0]?.drop(1000)
    await settle()
    expect(received).toEqual([])
    expect(timers).toHaveLength(0)
  })

  it('前进后退缓存：离开时关，回来时从最后收到的 seq 重开，并告诉订阅方是重连', async () => {
    const page = new EventTarget()
    const { env, sockets, timers } = fakeEnv()
    let lastSeq = 0
    const opens: boolean[] = []
    openWhileShown(
      (reopened) =>
        openEventSocket<ThreadEvent>(
          {
            path: () => threadEventsPath('thr_1', lastSeq),
            reopened,
            onMessage: (event) => {
              lastSeq = event.seq
            },
            onOpen: (reconnected) => opens.push(reconnected),
          },
          env,
        ),
      page,
    )
    sockets[0]?.open()
    sockets[0]?.deliver(threadEvent(4))
    page.dispatchEvent(new Event('pagehide'))
    expect(sockets[0]?.closedWith).toBe(1000)
    sockets[0]?.drop(1000)
    await settle()
    expect(timers).toHaveLength(0)
    page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    expect(sockets[1]?.path).toBe('/api/threads/thr_1/events?after=4')
    sockets[1]?.open()
    expect(opens).toEqual([false, true])
  })

  it('地址跟着页面的协议换成 ws 或 wss', () => {
    expect(socketUrl('/api/events', 'http://127.0.0.1:9010/p/x')).toBe('ws://127.0.0.1:9010/api/events')
    expect(socketUrl('/api/events', 'https://box.tailnet.ts.net/p/x?t=1')).toBe('wss://box.tailnet.ts.net/api/events')
  })
})
