import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CodexProvider } from '../agents/codex.ts'
import { type Database, openDataDir } from '../db.ts'
import { EventHub } from '../events.ts'
import { grantedTestProject } from '../test-fixtures/remote-project.ts'
import { FakeSession, tempDir, until } from '../testing.ts'
import { Conversations, TEXT_FLUSH_MS } from './conversations.ts'

let project: string
const first = 'ast_01ARZ3NDEKTSV4RRFFQ69G5FAV'
const second = 'ast_01DX5ZZKBKACTAV9WEVGEMMVRZ'
const message = (asset: string) => ({
  text: '看素材',
  cards: [{ title: '素材', text: asset, source: { window: 'assets', params: { asset } } }],
})
const input = { provider: 'codex', model: 'mock', permissionMode: 'supervised', text: '开始' } as const

let data: ReturnType<typeof tempDir>
let db: Database
let conversations: Conversations
let session: FakeSession
let blocked: string | null

function start() {
  db = openDataDir(data.dir)
  project = grantedTestProject(db)
  const provider = new CodexProvider({ env: {} })
  vi.spyOn(provider, 'open').mockImplementation((context) => {
    session = new FakeSession(context)
    return session
  })
  conversations = new Conversations({
    db,
    hub: new EventHub(),
    providers: [provider],
    projects: { resolve: vi.fn() },
    retryDelays: [],
    remote: {
      owns: (id) => id === project,
      resolve: (id) => ({ id, name: '项目', dir: data.dir }),
      place: (key) => ({ key, workDir: data.dir, home: data.dir }),
      ready: async () => blocked,
      blocked: () => blocked,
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
}

async function close() {
  await conversations.shutdown()
  db.close()
}

beforeEach(() => {
  data = tempDir()
  blocked = null
  start()
})

afterEach(async () => {
  await close()
  data.remove()
})

it('确认只属于交出的卡片和会话，重开库后可以续聊，旧消息和来信不授予权限', async () => {
  const { id } = await conversations.create(project, { ...input, ...message(first) })
  expect(conversations.hasDeliveredAsset(id, first)).toBe(false)
  const accepted = session.turns[0].onAccepted
  accepted?.()
  accepted?.()
  expect(conversations.store.threadItems(id).filter(({ item }) => item.type === 'user')).toHaveLength(1)
  expect(conversations.hasDeliveredAsset(id, first)).toBe(true)
  expect(conversations.hasDeliveredAsset(id, second)).toBe(false)
  session.ctx.sink.turnEnded({ status: 'completed' })
  const forged = { ...message(second), cardsDelivered: true }
  await conversations.send(id, forged)
  session.ctx.sink.turnEnded({ status: 'completed' })
  await conversations.send(id, message(second), { from: { threadId: 'other', title: '来信' } })
  expect(session.turns.at(-1)?.onAccepted).toBeUndefined()
  session.ctx.sink.turnEnded({ status: 'completed' })
  await close()
  start()
  blocked = '已封存'
  expect(conversations.hasDeliveredAsset(id, first)).toBe(false)
  await expect(conversations.send(id, '再看')).rejects.toThrow('已封存')
  blocked = null
  await conversations.send(id, '再看')
  expect(session.ctx.resume).toBe(true)
  expect(conversations.hasDeliveredAsset(id, first)).toBe(true)
  expect(conversations.hasDeliveredAsset(id, second)).toBe(false)
  const other = await conversations.create(project, input)
  expect(conversations.hasDeliveredAsset(other.id, first)).toBe(false)
})

it.each(['失败', '取消', '封存'])('%s后迟到的确认不能授予卡片权限或确认另一轮', async (reason) => {
  const { id } = await conversations.create(project, { ...input, ...message(first) })
  const accepted = session.turns[0].onAccepted
  expect(accepted).toBeDefined()
  if (reason === '封存') {
    blocked = '已封存'
    accepted?.()
    blocked = null
    session.ctx.sink.turnEnded({ status: 'completed' })
  } else if (reason === '取消') {
    const stop = vi.spyOn(session, 'stop').mockResolvedValueOnce()
    await conversations.stop(id)
    expect(stop).toHaveBeenCalledOnce()
    accepted?.()
    session.ctx.sink.turnEnded({ status: 'interrupted', reason: null })
  } else session.ctx.sink.turnEnded({ status: 'failed', error: '读取环境失败' })
  await conversations.send(id, message(second))
  accepted?.()
  expect(conversations.hasDeliveredAsset(id, first)).toBe(false)
  expect(conversations.hasDeliveredAsset(id, second)).toBe(false)
  session.turns.at(-1)?.onAccepted?.()
  expect(conversations.hasDeliveredAsset(id, second)).toBe(true)
  expect(conversations.hasDeliveredAsset(id, first)).toBe(false)
})

it('插话单独确认，迟到的插话确认不能挪给补发或下一条消息', async () => {
  const { id } = await conversations.create(project, input)
  await conversations.send(id, message(first), { steer: true })
  const firstSteer = session.steers[0]
  expect(conversations.hasDeliveredAsset(id, first)).toBe(false)
  firstSteer.request.onAccepted?.()
  firstSteer.settle('delivered')
  await until(() => conversations.hasDeliveredAsset(id, first))
  await conversations.send(id, message(second), { steer: true })
  const next = session.steers[1]
  await conversations.stop(id)
  next.request.onAccepted?.()
  next.settle('delivered')
  await until(() =>
    conversations.store.threadItems(id).every(({ item }) => item.type !== 'user' || item.steer !== 'pending'),
  )
  expect(conversations.hasDeliveredAsset(id, second)).toBe(false)
  expect(conversations.hasDeliveredAsset(id, first)).toBe(true)
})

it.each(['成功', '失败'])('插话转补发后仅新一轮的确认生效，补发%s', async (result) => {
  const { id } = await conversations.create(project, input)
  await conversations.send(id, message(first), { steer: true })
  const steer = session.steers[0]
  steer.settle('missed')
  await until(() =>
    conversations.store.threadItems(id).some(({ item }) => item.type === 'user' && item.steer === 'resent'),
  )
  steer.request.onAccepted?.()
  expect(conversations.hasDeliveredAsset(id, first)).toBe(false)
  session.ctx.sink.turnEnded({ status: 'completed' })
  await until(() => session.turns.length === 2)
  const resend = session.turns[1]
  expect(resend.steerId).toBe(steer.request.steerId)
  expect(conversations.hasDeliveredAsset(id, first)).toBe(false)
  if (result === '成功') {
    resend.onAccepted?.()
    session.ctx.sink.turnEnded({ status: 'completed' })
  } else {
    session.ctx.sink.turnEnded({ status: 'failed', error: '读取环境失败' })
    resend.onAccepted?.()
  }
  expect(conversations.hasDeliveredAsset(id, first)).toBe(result === '成功')
  const users = conversations.store.threadItems(id).filter(({ item }) => item.type === 'user' && item.cardsDelivered)
  expect(users.map(({ turnId }) => turnId)).toEqual(result === '成功' ? [resend.turnId] : [])
})

it('远程会话的流式中间行都留着，历史截止和确认记录可能指向它们', async () => {
  const { id } = await conversations.create(project, input)
  const rows = () => conversations.store.eventsAfter(id, 0).filter((event) => event.itemId === 'a')
  for (const [index, text] of ['一', '一二', '一二三'].entries()) {
    session.ctx.sink.item('a', { type: 'assistant', text, streaming: true }, true)
    await until(() => rows().length === index + 1, TEXT_FLUSH_MS * 20)
  }
  session.ctx.sink.item('a', { type: 'assistant', text: '一二三四', streaming: false })
  expect(rows()).toHaveLength(4)
})
