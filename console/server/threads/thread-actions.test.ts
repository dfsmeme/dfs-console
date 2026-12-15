import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type {
  ConsoleEvent,
  DeleteThreadResponse,
  ThreadChangeResponse,
  ThreadStreamMessage,
  ThreadSummary,
} from '../../shared/api.ts'
import { CONSOLE_EVENTS_PATH, THREAD_GONE_CLOSE_CODE, threadEventsPath } from '../../shared/event-stream.ts'
import { busyReason, threadGoneMessage } from '../../shared/thread-actions.ts'
import { issuePairingCode } from '../pairing-codes.ts'
import {
  FakeProvider,
  type FakeSession,
  makeVideoRepo,
  openEventClient,
  startTestConsole,
  type TestConsole,
  until,
  writeText,
} from '../testing.ts'

let c: TestConsole
let provider: FakeProvider
let cookie: string
let repo: string
let projectId: string

beforeEach(async () => {
  provider = new FakeProvider()
  c = await startTestConsole({ providers: [provider], checkpoints: true })
  const { code } = issuePairingCode(c.db)
  const res = await fetch(`${c.origin}/api/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: code }),
  })
  cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]
  repo = makeVideoRepo(c.root, '007_menu')
  writeText(join(repo, 'remotion/src/C6.tsx'), 'const size = 12\n')
  projectId = c.projects.add(repo).id
})

afterEach(async () => {
  await c.close()
})

async function post<T>(path: string, body?: unknown) {
  const res = await fetch(`${c.origin}${path}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, body: (await res.json()) as T }
}

async function listed() {
  const res = await fetch(`${c.origin}/api/threads`, { headers: { cookie } })
  return (await res.json()) as ThreadSummary[]
}

function consoleEvents() {
  return openEventClient<ConsoleEvent>(`${c.origin}${CONSOLE_EVENTS_PATH}`, { cookie })
}

function sessionOf(threadId: string) {
  return provider.sessions.find((session) => session.ctx.threadId === threadId) as FakeSession
}

async function idleThread(text = '把标注改小') {
  const created = await post<ThreadSummary>(`/api/projects/${projectId}/threads`, {
    provider: 'claude',
    model: 'haiku',
    permissionMode: 'supervised',
    text,
  })
  expect(created.status).toBe(200)
  const session = sessionOf(created.body.id)
  session.ctx.sink.item('tool', { type: 'file_change', changes: [], status: 'running' })
  writeText(join(repo, 'remotion/src/C6.tsx'), `const size = ${text.length}\n`)
  session.ctx.sink.item('tool', { type: 'file_change', changes: [], status: 'completed' })
  session.ctx.sink.turnEnded({ status: 'completed' })
  await until(() =>
    c.conversations.store
      .eventsAfter(created.body.id, 0)
      .some((event) => event.kind === 'turn' && event.data.type === 'changes'),
  )
  return created.body
}

function shadowRefs() {
  return execFileSync(
    'git',
    ['--git-dir', join(c.dataDir, 'checkpoints', `${projectId}.git`), 'for-each-ref', '--format=%(refname)'],
    { encoding: 'utf8' },
  )
    .split('\n')
    .filter(Boolean)
}

describe('置顶', () => {
  it('置顶、取消置顶记在服务端，列表里带着，推给所有页面；不动最近的动静', async () => {
    const thread = await idleThread()
    const [{ updatedAt }] = await listed()
    const stream = await consoleEvents()
    const pinned = await post<ThreadChangeResponse>(`/api/threads/${thread.id}/pin`, { pinned: true })
    expect(pinned).toMatchObject({ status: 200, body: { ok: true, thread: { id: thread.id, pinned: true } } })
    await until(() => stream.messages.some((event) => event.type === 'thread' && event.thread.pinned))
    const [row] = await listed()
    expect(row).toMatchObject({ id: thread.id, pinned: true, archived: false, updatedAt })
    const unpinned = await post<ThreadChangeResponse>(`/api/threads/${thread.id}/pin`, { pinned: false })
    expect(unpinned.body).toMatchObject({ ok: true, thread: { pinned: false } })
    expect((await listed())[0].pinned).toBe(false)
    stream.close()
  })

  it('运行中的会话也能置顶；请求体不对 400', async () => {
    const created = await post<ThreadSummary>(`/api/projects/${projectId}/threads`, {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'supervised',
      text: '还在跑',
    })
    expect(created.body.state).toBe('running')
    expect(
      (await post<ThreadChangeResponse>(`/api/threads/${created.body.id}/pin`, { pinned: true })).body,
    ).toMatchObject({ ok: true, thread: { pinned: true, state: 'running' } })
    expect((await post(`/api/threads/${created.body.id}/pin`, { pinned: 'yes' })).status).toBe(400)
    expect((await post(`/api/threads/${created.body.id}/archive`, {})).status).toBe(400)
  })
})

describe('archive', () => {
  it('归档、取消归档；发消息自动取消归档', async () => {
    const thread = await idleThread()
    const archived = await post<ThreadChangeResponse>(`/api/threads/${thread.id}/archive`, { archived: true })
    expect(archived.body).toMatchObject({ ok: true, thread: { archived: true } })
    expect((await listed())[0].archived).toBe(true)
    const restored = await post<ThreadChangeResponse>(`/api/threads/${thread.id}/archive`, { archived: false })
    expect(restored.body).toMatchObject({ ok: true, thread: { archived: false } })

    await post(`/api/threads/${thread.id}/archive`, { archived: true })
    const stream = await consoleEvents()
    const sent = await post<{ thread: ThreadSummary }>(`/api/threads/${thread.id}/messages`, { text: '接着改' })
    expect(sent.status).toBe(200)
    expect(sent.body.thread).toMatchObject({ archived: false, state: 'running' })
    expect((await listed())[0].archived).toBe(false)
    await until(() =>
      stream.messages.some(
        (event) => event.type === 'thread' && event.thread.id === thread.id && !event.thread.archived,
      ),
    )
    stream.close()
  })

  it('运行中、等批准的不能归档：回 200 和 ok: false 写原因；取消归档不拦', async () => {
    const created = await post<ThreadSummary>(`/api/projects/${projectId}/threads`, {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'supervised',
      text: '还在跑',
    })
    const id = created.body.id
    const running = await post<ThreadChangeResponse>(`/api/threads/${id}/archive`, { archived: true })
    expect(running).toEqual({ status: 200, body: { ok: false, error: busyReason('running', 'archive') } })

    void sessionOf(id).ctx.sink.approval('toolu_1', { kind: 'command', command: 'rm -rf out', cwd: null, reason: null })
    await until(() => c.conversations.summary(c.conversations.get(id)).state === 'waiting')
    const waiting = await post<ThreadChangeResponse>(`/api/threads/${id}/archive`, { archived: true })
    expect(waiting.body).toEqual({ ok: false, error: busyReason('waiting', 'archive') })
    expect((await post<ThreadChangeResponse>(`/api/threads/${id}/archive`, { archived: false })).body.ok).toBe(true)
    expect((await listed())[0].archived).toBe(false)
  })
})

describe('delete', () => {
  it('删掉会话、消息、检查点和影子仓库里它的引用；别的会话和项目的文件不动；推给所有页面', async () => {
    const kept = await idleThread('留着的')
    const doomed = await idleThread('要删的')
    const before = readFileSync(join(repo, 'remotion/src/C6.tsx'), 'utf8')
    expect(shadowRefs().some((ref) => ref.startsWith(`refs/dfs/${doomed.id}/`))).toBe(true)
    const stream = await consoleEvents()

    const deleted = await post<DeleteThreadResponse>(`/api/threads/${doomed.id}/delete`)
    expect(deleted).toEqual({ status: 200, body: { ok: true } })

    expect((await listed()).map((thread) => thread.id)).toEqual([kept.id])
    expect(c.conversations.store.get(doomed.id)).toBeUndefined()
    expect(c.conversations.store.eventsAfter(doomed.id, 0)).toEqual([])
    expect(c.db.prepare('SELECT COUNT(*) AS n FROM checkpoints WHERE thread_id = ?').get(doomed.id)).toEqual({ n: 0 })
    const refs = shadowRefs()
    expect(refs.some((ref) => ref.startsWith(`refs/dfs/${doomed.id}/`))).toBe(false)
    expect(refs.some((ref) => ref.startsWith(`refs/dfs/${kept.id}/`))).toBe(true)
    expect(c.conversations.store.eventsAfter(kept.id, 0).length).toBeGreaterThan(0)
    expect(readFileSync(join(repo, 'remotion/src/C6.tsx'), 'utf8')).toBe(before)
    await until(() =>
      stream.messages.some(
        (event) => event.type === 'thread-deleted' && event.threadId === doomed.id && event.projectId === projectId,
      ),
    )
    stream.close()
  })

  it('开着这个会话的事件流当场用 4404 关掉，写明已经删了；再连也是 4404', async () => {
    const thread = await idleThread()
    const follower = await openEventClient<ThreadStreamMessage>(`${c.origin}${threadEventsPath(thread.id)}`, { cookie })
    await until(() => follower.messages.length > 0)
    await post(`/api/threads/${thread.id}/delete`)
    expect(await follower.closed).toEqual({ code: THREAD_GONE_CLOSE_CODE, reason: threadGoneMessage() })
    const again = await openEventClient<ThreadStreamMessage>(`${c.origin}${threadEventsPath(thread.id)}`, { cookie })
    expect((await again.closed).code).toBe(THREAD_GONE_CLOSE_CODE)
  })

  it('删过的再删、置顶、归档：回 200 和 ok: false，写已经删了', async () => {
    const thread = await idleThread()
    await post(`/api/threads/${thread.id}/delete`)
    for (const [path, body] of [
      ['delete', undefined],
      ['pin', { pinned: true }],
      ['archive', { archived: true }],
    ] as const) {
      expect(await post(`/api/threads/${thread.id}/${path}`, body)).toEqual({
        status: 200,
        body: { ok: false, error: threadGoneMessage() },
      })
    }
  })

  it('运行中、等批准的不能删，要先停下；停下以后能删', async () => {
    const created = await post<ThreadSummary>(`/api/projects/${projectId}/threads`, {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'supervised',
      text: '还在跑',
    })
    const id = created.body.id
    expect((await post(`/api/threads/${id}/delete`)).body).toEqual({
      ok: false,
      error: busyReason('running', 'delete'),
    })
    void sessionOf(id).ctx.sink.approval('toolu_1', { kind: 'command', command: 'rm -rf out', cwd: null, reason: null })
    await until(() => c.conversations.summary(c.conversations.get(id)).state === 'waiting')
    expect((await post(`/api/threads/${id}/delete`)).body).toEqual({
      ok: false,
      error: busyReason('waiting', 'delete'),
    })
    expect(c.conversations.store.get(id)).toBeDefined()

    await post(`/api/threads/${id}/stop`)
    await until(() => c.conversations.summary(c.conversations.get(id)).state === 'idle')
    expect((await post(`/api/threads/${id}/delete`)).body).toEqual({ ok: true })
    expect(sessionOf(id).closed).toBe(true)
    expect(await listed()).toEqual([])
  })
})
