import { ProjectId } from '@dfs/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DEFAULT_MODEL_TRAITS } from '../../shared/api.ts'
import { type AppDeps, createApp } from '../app.ts'
import { type Database, openDatabase } from '../db.ts'
import { EventHub } from '../events.ts'
import { RemoteStore } from '../remote/store.ts'
import { delegatedProject, delegatedTurn } from '../remote/task-protocol.ts'
import { grantedTestProject } from '../test-fixtures/remote-project.ts'
import { FakeSession, tempDir } from '../testing.ts'
import { Conversations } from './conversations.ts'

const input = { provider: 'codex', model: 'mock', permissionMode: 'supervised', text: '开始' } as const
const local = ProjectId.parse('prj_01ARYZ6S41TSV4RRFFQ69G5FAV')
const device = { id: 'dev_mock', name: 'mock', userAgent: 'mock', pairedAt: 1, lastUsedAt: 1 }
let data: ReturnType<typeof tempDir>
let db: Database
let remote: string
let chats: Conversations
let app: ReturnType<typeof createApp>
const sessions = new Map<string, FakeSession>()
const stopped = vi.fn()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: 1700000000000 })
  data = tempDir()
  db = openDatabase(':memory:')
  remote = grantedTestProject(db)
  const resolve = <T extends string>(id: T) => ({ id, name: 'mock', dir: data.dir })
  chats = new Conversations({
    db,
    hub: new EventHub(),
    projects: { resolve: () => resolve(local) },
    retryDelays: [100, 100],
    onStop: stopped,
    providers: [
      {
        id: 'codex',
        newSessionId: () => null,
        status: vi.fn(),
        config: vi.fn(),
        invalidate: vi.fn(),
        shutdown: async () => {},
        open(context) {
          const session = new FakeSession(context)
          sessions.set(context.threadId, session)
          return session
        },
      },
    ],
    remote: {
      owns: (id) => id === remote || delegatedProject(id),
      resolve,
      place: (key) => ({ home: data.dir, workDir: data.dir, key }),
      ready: async () => null,
      blocked: () => null,
      servers: () => [],
      instructions: () => '',
      regranted: () => '',
      scopes: () => null,
      forget: vi.fn(),
      turnChanges: async () => ({ files: [], plugins: [], undone: false }),
      turnPatch: vi.fn(),
      undo: vi.fn(),
    },
  })
  app = createApp({ db, conversations: chats } as AppDeps)
})

afterEach(async () => {
  await chats.shutdown()
  db.close()
  data.remove()
  vi.useRealTimers()
  sessions.clear()
  stopped.mockClear()
})

function target(id: string) {
  const value = chats.summary(chats.get(id)).stopTarget
  if (!value) throw Error('missing stop target')
  return value
}

async function post(id: string, body?: string) {
  const response = await app.request(`/api/threads/${id}/stop`, { method: 'POST', body }, { device })
  return response.status
}

it('停止请求到达前同毫秒换轮，保留新轮的批准、插话和待发，明确点新轮才停', async () => {
  const { id } = await chats.create(remote, input)
  const session = sessions.get(id) as FakeSession
  const a = target(id)
  session.ctx.sink.turnEnded({ status: 'completed' })
  await chats.send(id, '第二轮')
  const b = target(id)
  expect(b.turnId).not.toBe(a.turnId)
  expect(b.turnId).toBe(session.turns[1].turnId)
  await chats.send(id, '插话', { steer: true })
  expect(chats.queue(id, '待发', { threadId: 'from', title: 'mock' })).toBe('queued')
  const approval = session.ctx.sink.approval(null, { kind: 'tool', name: 'mock', input: '', reason: null })
  const before = chats.store.eventsAfter(id, 0)
  expect(await post(id, JSON.stringify(a))).toBe(409)
  await expect(chats.stop(id, a)).rejects.toMatchObject({ status: 409 })
  expect(await post(id, JSON.stringify({ ...b, turnId: a.turnId }))).toBe(409)
  expect(stopped).not.toHaveBeenCalled()
  expect(session.stops).toBe(0)
  expect(chats.pendingApprovals(id)).toHaveLength(1)
  expect(chats.queuedCount()).toBe(1)
  expect(chats.store.eventsAfter(id, 0)).toEqual(before)
  expect(target(id)).toEqual(b)
  expect(await post(id, JSON.stringify(b))).toBe(200)
  expect(await approval).toMatchObject({ decision: 'cancel' })
  session.steers[0].settle('missed')
  expect(await post(id, JSON.stringify(b))).toBe(409)
  expect(chats.queuedCount()).toBe(0)
  expect(session.turns).toHaveLength(2)
  expect(stopped).toHaveBeenCalledExactlyOnceWith(id)
  expect(session.stops).toBe(1)
})

it('等待、恢复、再次等待都在同一轮，过时请求不能中断执行或撤销下一次等待', async () => {
  const { id } = await chats.create(local, input)
  const session = sessions.get(id) as FakeSession
  const first = target(id)
  const fail = () =>
    session.ctx.sink.turnEnded({
      status: 'failed',
      error: '{"error":{"message":"Bad Request","type":null,"code":null,"param":null},"status":400}',
    })
  fail()
  const wait = target(id)
  expect(wait).toMatchObject({ turnId: first.turnId, waiting: true })
  expect(await post(id, JSON.stringify(first))).toBe(409)
  await vi.advanceTimersByTimeAsync(100)
  const resumed = target(id)
  expect(resumed).toMatchObject({ turnId: first.turnId, waiting: false })
  expect(await post(id, JSON.stringify(wait))).toBe(409)
  expect(await post(id, JSON.stringify(first))).toBe(409)
  fail()
  const next = target(id)
  expect(next.seq).toBeGreaterThan(resumed.seq)
  expect(await post(id, JSON.stringify(wait))).toBe(409)
  expect(await post(id, JSON.stringify({ ...next, waiting: false }))).toBe(409)
  expect(stopped).not.toHaveBeenCalled()
  expect(target(id)).toEqual(next)
  expect(await post(id, JSON.stringify(next))).toBe(200)
  await vi.advanceTimersByTimeAsync(200)
  expect(chats.currentTurn(id)).toBeNull()
  expect(session.turns).toHaveLength(2)
  expect(session.stops).toBe(0)
  expect(stopped).toHaveBeenCalledExactlyOnceWith(id)
})

it('错误请求体不按旧设备处理，无权和不存在的会话仍隐藏', async () => {
  const { id } = await chats.create(local, input)
  const valid = target(id)
  for (const body of [
    ' ',
    '\uFEFF',
    '{',
    '{}',
    'null',
    '[]',
    JSON.stringify({ turnId: valid.turnId }),
    JSON.stringify({ ...valid, seq: 0 }),
    JSON.stringify({ ...valid, waiting: 1 }),
    JSON.stringify({ ...valid, unknown: true }),
  ]) {
    expect(await post(id, body)).toBe(400)
    expect(await post('missing', body)).toBe(404)
  }
  expect(stopped).not.toHaveBeenCalled()
  expect(await post(id)).toBe(200)
  expect(stopped).toHaveBeenCalledExactlyOnceWith(id)
})

it('失效的父会话请求不传给后代，同项目旁路不受影响，内部仍可经空闲父会话停止后代', async () => {
  const parent = await chats.create(local, input)
  const sibling = await chats.create(local, input)
  const child = async () =>
    (
      await chats.open(
        { ...input, projectId: local, parentId: parent.id, traits: DEFAULT_MODEL_TRAITS, title: null, from: null },
        true,
      )
    ).thread
  const first = await child()
  const a = target(parent.id)
  sessions.get(parent.id)?.ctx.sink.turnEnded({ status: 'completed' })
  expect(await post(parent.id, JSON.stringify(a))).toBe(409)
  await chats.send(parent.id, '第二轮')
  expect(await post(parent.id, JSON.stringify(a))).toBe(409)
  expect(await post(sibling.id, JSON.stringify(target(parent.id)))).toBe(409)
  expect(stopped).not.toHaveBeenCalled()
  expect(await post(parent.id, JSON.stringify(target(parent.id)))).toBe(200)
  expect(sessions.get(first.id)?.stops).toBe(1)
  const second = await child()
  await chats.stop(parent.id)
  expect(sessions.get(second.id)?.stops).toBe(1)
  expect(sessions.get(sibling.id)?.stops).toBe(0)
})

it.each(['带目标', '空体'])('%s停止只允许截止内的活动，回包和历史不带截止后的正文或终态', async (kind) => {
  const { id } = await chats.create(remote, input)
  const visible = target(id)
  const before = chats.store.eventsAfter(id, 0)
  const through = before.at(-1)?.seq
  const session = sessions.get(id) as FakeSession
  vi.setSystemTime(Date.now() + 60000)
  session.ctx.sink.item('late', { type: 'assistant', text: 'invisible', streaming: false })
  const history = chats.summary(chats.get(id))
  expect(history.historyThrough).toBe(through)
  expect(history.stopTarget).toEqual(visible)
  const body = kind === '带目标' ? JSON.stringify(visible) : undefined
  const res = await app.request(`/api/threads/${id}/stop`, { method: 'POST', body }, { device })
  expect(res.status).toBe(200)
  const result = await res.json()
  expect(result).toMatchObject({ state: 'idle', historyThrough: through, lastTurn: null })
  expect(result).not.toHaveProperty('stopTarget')
  expect(JSON.stringify(result)).not.toContain('invisible')
  expect(chats.store.backlog(id, 0)).toEqual(before)
  expect(await post(id, body)).toBe(409)
  expect(session.stops).toBe(1)
})

it('活动的开始记录超出截止，摘要不暴露该轮标识，也不能通过猜测目标停止', async () => {
  const { id } = await chats.create(remote, input)
  const session = sessions.get(id) as FakeSession
  session.ctx.sink.turnEnded({ status: 'completed' })
  const before = chats.store.eventsAfter(id, 0)
  const boundary = Date.now() + 60000
  chats.store.append(
    id,
    {
      kind: 'item',
      turnId: session.turns[0].turnId,
      itemId: 'late',
      data: { type: 'assistant', text: 'invisible', streaming: false },
    },
    boundary,
  )
  await chats.send(id, 'late turn')
  const b = target(id)
  vi.setSystemTime(boundary)
  const history = chats.summary(chats.get(id))
  expect(history.historyThrough).toBe(before.at(-1)?.seq)
  expect(history.stopTarget).toBeUndefined()
  expect(JSON.stringify(history)).not.toContain(b.turnId)
  expect(await post(id, JSON.stringify(b))).toBe(409)
  expect(await post(id)).toBe(409)
  expect(chats.store.backlog(id, 0)).toEqual(before)
  expect(session.stops).toBe(0)
})

it('解除关系后不再提供活动目标，之前可读的活动拒绝停止，没有历史依据的仍回 404', async () => {
  const { id } = await chats.create(remote, input)
  const body = JSON.stringify(target(id))
  const store = new RemoteStore(db)
  const peer = store.relationship(remote.split('~')[1])
  if (!peer) throw Error('missing relationship')
  store.removeRelationship(peer, false)
  expect(chats.summary(chats.get(id)).stopTarget).toBeUndefined()
  expect(await post(id, body)).toBe(409)
  expect(await post(id)).toBe(409)
  const hidden = chats.store.create({
    ...input,
    projectId: remote,
    title: 'hidden',
    traits: DEFAULT_MODEL_TRAITS,
    providerSessionId: null,
  })
  expect(await post(hidden.id, body)).toBe(404)
  expect(await post(hidden.id, '{')).toBe(404)
  expect(stopped).not.toHaveBeenCalled()
})

it('委托会话只经原专路停止', async () => {
  const id = 'thr_delegated_test'
  const delegated = { turn: delegatedTurn('task'), verify: async () => {} }
  const { thread } = await chats.open(
    {
      ...input,
      id,
      projectId: `remote~${id}~project`,
      traits: DEFAULT_MODEL_TRAITS,
      title: null,
      parentId: null,
      from: null,
      delegated,
    },
    false,
  )
  expect(thread.stopTarget).toBeUndefined()
  expect(await post(id)).toBe(404)
  expect(await post(id, JSON.stringify({ turnId: delegated.turn, seq: 2, waiting: false }))).toBe(404)
  expect(stopped).not.toHaveBeenCalled()
  await chats.stopDelegated(id)
  expect(sessions.get(id)?.stops).toBe(1)
})
