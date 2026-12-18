import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ThreadEvent, ThreadStreamMessage, ThreadSummary } from '../../shared/api.ts'
import { CONSOLE_EVENTS_PATH, THREAD_GONE_CLOSE_CODE, threadEventsPath } from '../../shared/event-stream.ts'
import { issuePairingCode } from '../pairing-codes.ts'
import { FakeProvider, makeVideoRepo, openEventClient, startTestConsole, type TestConsole, until } from '../testing.ts'
import { parseSeq, ThreadEventBus } from './stream.ts'

let c: TestConsole
let provider: FakeProvider
let cookie: string

beforeEach(async () => {
  provider = new FakeProvider()
  c = await startTestConsole({ providers: [provider] })
  const { code } = issuePairingCode(c.db)
  const res = await fetch(`${c.origin}/api/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: code }),
  })
  cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]
})

afterEach(async () => {
  await c.close()
})

function post(path: string, body?: unknown) {
  return fetch(`${c.origin}${path}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

async function createThread() {
  const id = c.projects.add(makeVideoRepo(c.root, '005_test')).id
  const res = await post(`/api/projects/${id}/threads`, {
    provider: 'claude',
    model: 'haiku',
    permissionMode: 'supervised',
    text: '把标注改小',
  })
  expect(res.status).toBe(200)
  return { projectId: id, thread: (await res.json()) as ThreadSummary }
}

function events(threadId: string, afterSeq = 0, headers: Record<string, string> = {}) {
  return openEventClient<ThreadStreamMessage>(`${c.origin}${threadEventsPath(threadId, afterSeq)}`, {
    cookie,
    ...headers,
  })
}

function received(messages: ThreadStreamMessage[]) {
  return messages.flatMap((message) => (message.kind === 'backlog' ? message.events : [message]))
}

async function pairAnother() {
  const { code } = issuePairingCode(c.db)
  const res = await fetch(`${c.origin}/api/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: code }),
  })
  const body = (await res.json()) as { device: { id: string } }
  return { cookie: (res.headers.get('set-cookie') ?? '').split(';')[0], id: body.device.id }
}

describe('会话的事件流', () => {
  it('连上先发一条补发，带着已有的事件和到哪个 seq 为止；再一条条接实时事件，按 seq 递增', async () => {
    const { thread } = await createThread()
    const stream = await events(thread.id)
    expect(stream.status).toBe(101)
    await until(() => stream.messages.length === 1)
    const [backlog] = stream.messages
    expect(backlog.kind).toBe('backlog')
    if (backlog.kind !== 'backlog') return
    expect(backlog.events.map((event) => event.kind)).toEqual(['item', 'turn'])
    expect(backlog.seq).toBe(backlog.events[1].seq)
    provider.sessions[0].ctx.sink.item('cmd', {
      type: 'command',
      command: 'ls',
      output: '',
      exitCode: null,
      status: 'running',
    })
    await until(() => stream.messages.length === 2)
    expect(stream.messages[1]).toMatchObject({ kind: 'item', itemId: 'cmd' })
    const seqs = received(stream.messages).map((event) => event.seq)
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b))
    stream.close()
  })

  it('流式写了几次的记录，补发里只有最新的一次，在它第一次出现的位置', async () => {
    const { thread } = await createThread()
    const sink = provider.sessions[0].ctx.sink
    sink.item('msg:text:0', { type: 'assistant', text: '改', streaming: true })
    await until(() => c.conversations.store.eventsAfter(thread.id, 0).length === 3)
    sink.item('cmd', { type: 'command', command: 'ls', output: '', exitCode: null, status: 'running' })
    sink.item('msg:text:0', { type: 'assistant', text: '改好了', streaming: false })
    sink.turnEnded({ status: 'completed' })
    await until(() =>
      c.conversations.store
        .eventsAfter(thread.id, 0)
        .some((event) => event.kind === 'turn' && event.data.type === 'completed'),
    )
    const stream = await events(thread.id)
    await until(() => stream.messages.length === 1)
    const [backlog] = stream.messages
    if (backlog.kind !== 'backlog') throw new Error('第一条不是补发')
    const items = backlog.events.filter((event) => event.kind === 'item')
    expect(items.map((event) => event.itemId)).toEqual([items[0].itemId, 'msg:text:0', 'cmd'])
    expect(items[1].data).toMatchObject({ type: 'assistant', text: '改好了', streaming: false })
    expect(backlog.seq).toBe(Math.max(...c.conversations.store.eventsAfter(thread.id, 0).map((event) => event.seq)))
    stream.close()
  })

  it('断线后带最后收到的 seq 重连：断开期间写的事件补上，不丢不重', async () => {
    const { thread } = await createThread()
    const first = await events(thread.id)
    await until(() => first.messages.length === 1)
    first.close()
    await first.closed
    const sink = provider.sessions[0].ctx.sink
    sink.item('msg:text:0', { type: 'assistant', text: '改好了', streaming: false })
    sink.turnEnded({ status: 'completed' })
    const lastSeen = first.messages[0].seq
    const again = await events(thread.id, lastSeen)
    await until(() => received(again.messages).length === 2)
    expect(again.messages).toHaveLength(1)
    expect(received(again.messages).map((event) => event.kind)).toEqual(['item', 'turn'])
    const all = [...received(first.messages), ...received(again.messages)].map((event) => event.seq)
    expect(new Set(all).size).toBe(all.length)
    const fresh = await events(thread.id)
    await until(() => received(fresh.messages).length === all.length)
    expect(received(fresh.messages).map((event) => event.seq)).toEqual(all)
    const caughtUp = await events(thread.id, all[all.length - 1])
    await until(() => caughtUp.messages.length === 1)
    expect(caughtUp.messages[0]).toEqual({ kind: 'backlog', seq: all[all.length - 1], events: [] })
    again.close()
    fresh.close()
    caughtUp.close()
  })

  it('等批准的请求在重新打开（换一台设备）时还在，可以在那边批准', async () => {
    const { thread } = await createThread()
    const answer = provider.sessions[0].ctx.sink.approval('toolu_1', {
      kind: 'command',
      command: 'rm -rf out',
      cwd: null,
      reason: null,
    })
    const stream = await events(thread.id)
    await until(() => received(stream.messages).some((event) => event.kind === 'approval'))
    const pending = received(stream.messages).find((event) => event.kind === 'approval') as ThreadEvent
    const res = await post(`/api/approvals/${pending.itemId}`, { decision: 'accept' })
    expect(res.status).toBe(200)
    await expect(answer).resolves.toEqual({ decision: 'accept', feedback: null })
    await until(() => received(stream.messages).filter((event) => event.kind === 'approval').length === 2)
    expect((await post(`/api/approvals/${pending.itemId}`, { decision: 'accept' })).status).toBe(404)
    stream.close()
  })

  it('撤销设备时当场断开它的事件流，再连回 401', async () => {
    const { thread } = await createThread()
    const phone = await pairAnother()
    const stream = await events(thread.id, 0, { cookie: phone.cookie })
    await until(() => stream.messages.length === 1)
    expect(c.connections.count(phone.id)).toBeGreaterThan(0)
    expect((await post(`/api/devices/${phone.id}/revoke`)).status).toBe(200)
    expect((await stream.closed).code).toBe(1006)
    expect((await events(thread.id, 0, { cookie: phone.cookie })).status).toBe(401)
  })

  it('升级的校验：没会话 401，来源不对 403，不存在的会话用 4404 关掉；普通 GET 不再有事件流', async () => {
    expect((await openEventClient(`${c.origin}${threadEventsPath('thr_x')}`)).status).toBe(401)
    expect((await openEventClient(`${c.origin}${CONSOLE_EVENTS_PATH}`)).status).toBe(401)
    expect((await events('thr_x', 0, { origin: 'http://evil.example' })).status).toBe(403)
    const missing = await events('thr_x')
    expect(missing.status).toBe(101)
    expect(await missing.closed).toEqual({ code: THREAD_GONE_CLOSE_CODE, reason: '会话不存在' })
    const { thread } = await createThread()
    expect((await fetch(`${c.origin}${threadEventsPath(thread.id)}`, { headers: { cookie } })).status).toBe(404)
    expect((await fetch(`${c.origin}${CONSOLE_EVENTS_PATH}`, { headers: { cookie } })).status).toBe(404)
  })

  it('接口校验：参数不对 400', async () => {
    const { projectId } = await createThread()
    expect(
      (
        await post(`/api/projects/${projectId}/threads`, {
          provider: 'gemini',
          model: 'x',
          permissionMode: 'supervised',
          text: 'hi',
        })
      ).status,
    ).toBe(400)
    expect((await post('/api/approvals/apr_x', { decision: 'maybe' })).status).toBe(400)
  })

  it('输入框里一选就记成新会话的默认选择；没选模型时留着上次的模型', async () => {
    const saved = await post('/api/providers/defaults', {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'full-access',
    })
    expect(await saved.json()).toEqual({
      provider: 'claude',
      permissionMode: 'full-access',
      models: { claude: 'haiku' },
      efforts: {},
    })
    await post('/api/providers/defaults', {
      provider: 'claude',
      model: '',
      permissionMode: 'supervised',
      effort: 'low',
    })
    const res = await fetch(`${c.origin}/api/providers`, { headers: { cookie } })
    expect(((await res.json()) as { defaults: unknown }).defaults).toEqual({
      provider: 'claude',
      permissionMode: 'supervised',
      models: { claude: 'haiku' },
      efforts: { claude: 'low' },
    })
    expect(
      (await post('/api/providers/defaults', { provider: 'gemini', model: 'x', permissionMode: 'supervised' })).status,
    ).toBe(400)
  })

  it('接口、脚本建会话、改设置不带 remember 时不改新会话的默认；输入框带 remember 才记', async () => {
    const defaults = async () =>
      ((await (await fetch(`${c.origin}/api/providers`, { headers: { cookie } })).json()) as { defaults: unknown })
        .defaults
    await post('/api/providers/defaults', {
      provider: 'claude',
      model: 'opus',
      permissionMode: 'auto',
      effort: 'xhigh',
    })
    const chosen = await defaults()
    const projectId = c.projects.add(makeVideoRepo(c.root, '006_test')).id
    const created = await post(`/api/projects/${projectId}/threads`, {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'supervised',
      effort: 'low',
      text: '迁移用',
    })
    expect(created.status).toBe(200)
    const thread = (await created.json()) as ThreadSummary
    expect(thread).toMatchObject({ model: 'haiku', permissionMode: 'supervised', effort: 'low' })
    const notRemembered = await post(`/api/projects/${projectId}/threads`, {
      provider: 'claude',
      model: 'sonnet',
      permissionMode: 'full-access',
      effort: null,
      remember: false,
      text: '另一个',
    })
    expect(notRemembered.status).toBe(200)
    expect(await defaults()).toEqual(chosen)

    const changed = await post(`/api/threads/${thread.id}/settings`, {
      model: 'sonnet',
      permissionMode: 'full-access',
      effort: 'high',
    })
    expect(await changed.json()).toMatchObject({ model: 'sonnet', permissionMode: 'full-access', effort: 'high' })
    expect(await defaults()).toEqual(chosen)
    expect((await post(`/api/threads/${thread.id}/settings`, { remember: true })).status).toBe(400)
    expect(await defaults()).toEqual(chosen)

    await post(`/api/threads/${thread.id}/settings`, { permissionMode: 'supervised', effort: 'medium', remember: true })
    expect(await defaults()).toEqual({
      provider: 'claude',
      permissionMode: 'supervised',
      models: { claude: 'sonnet' },
      efforts: { claude: 'medium' },
    })
    await post(`/api/projects/${projectId}/threads`, {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'auto',
      effort: 'low',
      remember: true,
      text: '输入框建的',
    })
    expect(await defaults()).toEqual({
      provider: 'claude',
      permissionMode: 'auto',
      models: { claude: 'haiku' },
      efforts: { claude: 'low' },
    })
  })

  it('列出 provider 的状态和新会话的默认选择', async () => {
    const res = await fetch(`${c.origin}/api/providers`, { headers: { cookie } })
    expect(await res.json()).toMatchObject({
      providers: [{ id: 'claude', installed: true, loggedIn: true }],
      defaults: { provider: 'claude', permissionMode: 'supervised' },
    })
  })
})

describe('心跳', () => {
  it('定时 ping：回 pong 的连接留着，不回的断开', async () => {
    const quick = await startTestConsole({ heartbeatMs: 40 })
    try {
      const { code } = issuePairingCode(quick.db)
      const paired = await fetch(`${quick.origin}/api/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: code }),
      })
      const session = (paired.headers.get('set-cookie') ?? '').split(';')[0]
      const url = `${quick.origin}${CONSOLE_EVENTS_PATH}`
      const alive = await openEventClient(url, { cookie: session })
      const silent = await openEventClient(url, { cookie: session }, { autoPong: false })
      expect((await silent.closed).code).toBe(1006)
      await new Promise((resolve) => setTimeout(resolve, 200))
      expect(quick.eventSockets.size).toBe(1)
      quick.hub.publish({ type: 'thread', thread: { id: 'thr_x' } as ThreadSummary })
      await until(() => alive.messages.length === 1)
      alive.close()
    } finally {
      await quick.close()
    }
  })
})

describe('页面能看到的心跳', () => {
  it('定时给每条事件流发一条空的二进制消息，不混进事件', async () => {
    const quick = await startTestConsole({ beatMs: 30 })
    try {
      const { code } = issuePairingCode(quick.db)
      const paired = await fetch(`${quick.origin}/api/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: code }),
      })
      const session = (paired.headers.get('set-cookie') ?? '').split(';')[0]
      const client = await openEventClient(`${quick.origin}${CONSOLE_EVENTS_PATH}`, { cookie: session })
      await until(() => client.beats.length >= 2)
      quick.hub.publish({ type: 'thread', thread: { id: 'thr_x' } as ThreadSummary })
      await until(() => client.messages.length === 1)
      client.close()
    } finally {
      await quick.close()
    }
  })
})

describe('经事件连接读数', () => {
  it('和走 HTTP 一样要登录：会话有效时读得到、写得进，过期或被撤销后回 401；只读 /api/ 下的', async () => {
    const quick = await startTestConsole()
    try {
      const { code } = issuePairingCode(quick.db)
      const paired = await fetch(`${quick.origin}/api/pair`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: code }),
      })
      const session = (paired.headers.get('set-cookie') ?? '').split(';')[0]
      const client = await openEventClient<{ $reply?: number; status?: number; body?: string }>(
        `${quick.origin}${CONSOLE_EVENTS_PATH}`,
        { cookie: session },
      )
      const replyTo = (id: number) => until(() => client.messages.find((message) => message.$reply === id))
      client.send({ $request: 1, path: '/api/projects' })
      const ok = await replyTo(1)
      expect(ok.status).toBe(200)
      expect(JSON.parse(ok.body ?? '')).toMatchObject({ projects: [] })
      client.send({ $request: 2, path: '/projects/p/plugins/x/api/state' })
      expect((await replyTo(2)).status).toBe(400)
      client.send({ $request: 5, method: 'POST', path: '/api/projects', body: '{}' })
      const wrote = await replyTo(5)
      expect([wrote.status, JSON.parse(wrote.body ?? '{}').error]).toMatchObject([400, expect.any(String)])
      quick.db.prepare('UPDATE devices SET last_used_at = 0').run()
      client.send({ $request: 3, path: '/api/projects' })
      expect((await replyTo(3)).status).toBe(401)
      quick.db.prepare('UPDATE devices SET last_used_at = ?, revoked_at = ?').run(Date.now(), Date.now())
      client.send({ $request: 4, path: '/api/projects' })
      expect((await replyTo(4)).status).toBe(401)
      client.close()
    } finally {
      await quick.close()
    }
  })
})

describe('事件总线', () => {
  const event = (seq: number): ThreadEvent => ({
    seq,
    threadId: 't',
    kind: 'turn',
    itemId: 'turn_1',
    turnId: 'turn_1',
    at: 0,
    data: { type: 'started' },
  })

  it('先挂监听再补发：补发是一条消息，期间到的事件排在后面，跳过补发过的 seq', () => {
    const bus = new ThreadEventBus()
    const sent: ThreadStreamMessage[] = []
    const stop = bus.follow({
      threadId: 't',
      afterSeq: 1,
      backlog: (after) => {
        bus.publish(event(3))
        bus.publish(event(4))
        return [event(1), event(2), event(3)].filter((e) => e.seq > after)
      },
      send: (message) => sent.push(message),
    })
    bus.publish(event(4))
    bus.publish(event(5))
    expect(sent).toEqual([{ kind: 'backlog', seq: 3, events: [event(2), event(3)] }, event(4), event(5)])
    stop()
    bus.publish(event(6))
    expect(sent).toHaveLength(3)
  })

  it('补发里的事件不按 seq 排时，到哪为止取其中最大的 seq；没有新事件时是 after', () => {
    const bus = new ThreadEventBus()
    const sent: ThreadStreamMessage[] = []
    bus.follow({ threadId: 't', afterSeq: 2, backlog: () => [event(5), event(3)], send: (m) => sent.push(m) })
    bus.follow({ threadId: 'u', afterSeq: 7, backlog: () => [], send: (m) => sent.push(m) })
    expect(sent).toEqual([
      { kind: 'backlog', seq: 5, events: [event(5), event(3)] },
      { kind: 'backlog', seq: 7, events: [] },
    ])
  })

  it('补发出错时不留下监听', () => {
    const bus = new ThreadEventBus()
    const sent: number[] = []
    expect(() =>
      bus.follow({
        threadId: 't',
        afterSeq: 0,
        backlog: () => {
          throw new Error('库读不出来')
        },
        send: (message) => sent.push(message.seq),
      }),
    ).toThrow('库读不出来')
    bus.publish(event(1))
    expect(sent).toEqual([])
  })

  it('会话删掉时告诉这个会话的每个跟随者，之后不再给它们发事件；别的会话不受影响', () => {
    const bus = new ThreadEventBus()
    const gone: string[] = []
    const got: number[] = []
    bus.follow({
      threadId: 'thr_a',
      afterSeq: 0,
      backlog: () => [],
      send: (message) => {
        if (message.kind !== 'backlog') got.push(message.seq)
      },
      gone: () => gone.push('a1'),
    })
    bus.follow({
      threadId: 'thr_a',
      afterSeq: 0,
      backlog: () => [],
      send: (message) => {
        if (message.kind !== 'backlog') got.push(message.seq)
      },
      gone: () => gone.push('a2'),
    })
    bus.follow({
      threadId: 'thr_b',
      afterSeq: 0,
      backlog: () => [],
      send: (message) => {
        if (message.kind !== 'backlog') got.push(message.seq)
      },
      gone: () => gone.push('b'),
    })
    bus.end('thr_a')
    expect(gone).toEqual(['a1', 'a2'])
    bus.publish({ seq: 1, threadId: 'thr_a' } as ThreadEvent)
    bus.publish({ seq: 2, threadId: 'thr_b' } as ThreadEvent)
    expect(got).toEqual([2])
  })

  it('seq 参数解析', () => {
    expect(parseSeq('42')).toBe(42)
    expect(parseSeq(undefined)).toBe(0)
    expect(parseSeq(null)).toBe(0)
    expect(parseSeq('abc')).toBe(0)
    expect(parseSeq('-3')).toBe(0)
    expect(parseSeq('1.5')).toBe(0)
  })

  it('会话事件流的地址：有 seq 时带 after', () => {
    expect(threadEventsPath('thr_1')).toBe('/api/threads/thr_1/events')
    expect(threadEventsPath('thr_1', 0)).toBe('/api/threads/thr_1/events')
    expect(threadEventsPath('thr 1', 7)).toBe('/api/threads/thr%201/events?after=7')
  })
})
