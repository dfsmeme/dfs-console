import { afterEach, beforeEach, expect, it } from 'vitest'
import { DEFAULT_MODEL_TRAITS, remoteProjectId, type ThreadStreamMessage } from '../../shared/api.ts'
import { THREAD_GONE_CLOSE_CODE, threadEventsPath } from '../../shared/event-stream.ts'
import { issuePairingCode } from '../pairing-codes.ts'
import { wireCards } from '../plugins/cards.ts'
import { startTestConsole, type TestConsole } from '../test-console.ts'
import { openEventClient, pairCookie, until } from '../testing.ts'
import { RemoteStore } from './store.ts'
import { delegatedSession } from './task-protocol.ts'

let app: TestConsole
let cookie: string
let store: RemoteStore
let project: string
let history: string
let hidden: string[]
let privateImage: string
let sharedImage: string
let delegatedImage: string

function preview(id: string, content: string, inCard = false) {
  const image = app.media.save({ mimeType: 'image/png', data: Buffer.from(content).toString('base64'), caption: null })
  if (!image) throw Error('missing image')
  app.conversations.store.append(id, {
    kind: 'item',
    itemId: content,
    turnId: `turn_${id}`,
    data: inCard
      ? { type: 'user', text: '', cards: [{ title: '示例', text: content, images: [image] }] }
      : {
          type: 'tool',
          name: 'mock',
          input: '{}',
          output: id === history ? privateImage : '',
          status: 'completed',
          images: [image],
        },
  })
  return image.hash
}

function saved(projectId: string, text: string, id?: string) {
  const thread = app.conversations.store.create({
    id,
    projectId,
    title: text,
    model: 'mock',
    provider: 'codex',
    providerSessionId: null,
    traits: DEFAULT_MODEL_TRAITS,
    permissionMode: 'supervised',
  })
  app.conversations.store.append(thread.id, {
    kind: 'item',
    itemId: 'reply',
    turnId: `turn_${thread.id}`,
    data: { type: 'assistant', text, streaming: false },
  })
  return thread.id
}

function request(path: string, body?: unknown, auth = cookie) {
  return fetch(`${app.origin}/api/${path}`, {
    headers: { cookie: auth, 'content-type': 'application/json' },
    method: body === undefined ? 'GET' : 'POST',
    body: JSON.stringify(body),
  })
}

beforeEach(async () => {
  app = await startTestConsole()
  cookie = await pairCookie(app)
  store = new RemoteStore(app.db)
  const peer = store.saveRelationship({ publicKey: 'test', name: '剪辑电脑', epoch: 'test', address: null })
  store.confirmRelationship(peer.id)
  const relationship = store.relationship(peer.id)
  if (!relationship) throw Error('missing relationship')
  const { grantorId } = relationship
  const grant = {
    projectId: 'prj_same',
    name: '同名项目',
    title: null,
    engine: null,
    expiresAt: Date.now() + 60000,
    generation: 1,
    firstGeneration: 1,
  }
  store.replaceGrantedProjects(grantorId, [
    { ...grant, scopes: ['read'] },
    { ...grant, projectId: 'prj_write', scopes: ['edit'] },
  ])
  project = remoteProjectId(grantorId, grant.projectId)
  history = saved(project, '仅本机保存的答复')
  const delegated = 'thr_delegated_synthetic'
  hidden = [
    saved(remoteProjectId(grantorId, 'prj_other'), '未获授权'),
    saved(remoteProjectId(grantorId, 'prj_write'), '没获准读'),
    saved(remoteProjectId(delegated, 'prj_same'), '委托助手端记录', delegated),
  ]
  privateImage = preview(hidden[0], '不可见图片', true)
  delegatedImage = preview(delegated, '委托预览')
  sharedImage = preview(history, '同一份本机图片')
  preview(hidden[0], '同一份本机图片')
  store.removeRelationship(relationship, false)
  hidden.push(saved(project, '解除后出现的记录'))
})

afterEach(() => app.close())

it('解除后列表、旧地址、最后回复和事件只读同一份本机历史，不再提供项目或接受操作', async () => {
  const listed = [{ id: history, projectId: project, title: '仅本机保存的答复' }]
  expect(await (await request('threads')).json()).toMatchObject(listed)
  expect(await (await request(`projects/${project}/threads`)).json()).toMatchObject(listed)
  expect(await (await request('projects')).json()).toMatchObject({ projects: [] })
  expect(app.conversations.listAll(new Set())).toEqual([])
  const base = `threads/${history}/`
  expect(await (await request(`${base}last-reply`)).json()).toEqual({ lead: '仅本机保存的答复' })
  const stream = await openEventClient<ThreadStreamMessage>(app.origin + threadEventsPath(history, 0), { cookie })
  try {
    expect(await until(() => stream.messages[0])).toMatchObject({
      kind: 'backlog',
      events: [{ data: { text: '仅本机保存的答复' } }, { data: { images: [{ hash: sharedImage }] } }],
    })
  } finally {
    stream.close()
  }
  const before = app.conversations.store.get(history)
  const events = app.conversations.store.eventsAfter(history, 0)
  for (const [path, body] of Object.entries({
    messages: { text: '继续' },
    seen: {},
    title: { title: '修改' },
    settings: { model: 'changed' },
    retitle: {},
    pin: { pinned: true },
    archive: { archived: true },
    dismiss: {},
    delete: {},
  })) {
    expect((await request(base + path, body)).status, path).toBe(409)
  }
  const stopPath = `${base}stop`
  const legacyStop = await fetch(`${app.origin}/api/${stopPath}`, { method: 'POST', headers: { cookie } })
  expect(legacyStop.status).toBe(409)
  const staleTarget = { turnId: events[0].turnId, seq: events[0].seq, waiting: false }
  expect((await request(stopPath, staleTarget)).status).toBe(409)
  expect((await request(stopPath, {})).status).toBe(400)
  expect((await request(`projects/${project}/open`, {})).status).toBe(404)
  expect(app.conversations.store.get(history)).toEqual(before)
  expect(app.conversations.store.eventsAfter(history, 0)).toEqual(events)
  expect(app.conversations.store.seenAt(history)).toBeNull()
  expect(store.peers('grantor')).toEqual([])
  const plugin = wireCards(app.conversations, { onCard: null })
  expect(plugin.get(history)).toBeNull()
  expect(() => app.conversations.addNotice(history, '新消息')).toThrow()
  expect(() => app.conversations.queue(history, '插入', { threadId: 'x', title: 'x' })).toThrow()
  expect(await app.conversations.settled(history, 1)).toBe('gone')
  expect((await request(`${base}approvals`)).status).toBe(409)
  expect((await request(`${base}transfers`)).status).toBe(409)
  expect((await request(`${base}delete`)).status).toBe(409)
})

it('预览只认原本可见的图片引用，不能凭隐藏会话的哈希读取', async () => {
  expect((await request(`media/${privateImage}`)).status).toBe(404)
  expect((await request(`media/${delegatedImage}`)).status).toBe(404)
  expect((await request(`media/${sharedImage}`)).status).toBe(200)
  expect((await request(`media/${sharedImage}`, undefined, '')).status).toBe(401)
})

it('只有记录而无授权依据、委托会话、解除后新增的会话不能由旧链接读出', async () => {
  for (const id of hidden) {
    expect((await request(`threads/${id}/last-reply`)).status).toBe(404)
    const stream = await openEventClient(app.origin + threadEventsPath(id, 0), { cookie })
    if (delegatedSession(id)) expect(stream.status).toBe(403)
    else expect((await stream.closed).code).toBe(THREAD_GONE_CLOSE_CODE)
    expect(stream.messages).toEqual([])
  }
})

it.each([true, false])('先撤销项目再解除，按当时确认状态和读权限保留已有封存记录，已核对 %s', async (confirmed) => {
  const peer = store.saveRelationship({ publicKey: 'other', name: '第二台', epoch: 'other', address: null })
  if (confirmed) store.confirmRelationship(peer.id)
  const relationship = store.relationship(peer.id)
  if (!relationship) throw Error('missing relationship')
  const { grantorId } = relationship
  const projectId = remoteProjectId(grantorId, 'prj_same')
  const grant = {
    name: '同名项目',
    title: null,
    engine: null,
    expiresAt: Date.now() + 60000,
    generation: 1,
    firstGeneration: 1,
  }
  store.replaceGrantedProjects(grantorId, [
    { ...grant, projectId: 'prj_same', scopes: ['read'] },
    { ...grant, projectId: 'prj_write', scopes: ['edit'] },
  ])
  const allowed = saved(projectId, '曾可读')
  const denied = saved(remoteProjectId(grantorId, 'prj_write'), '从未获准读取')
  store.replaceGrantedProjects(grantorId, [])
  const late = saved(projectId, '撤销后添加')
  store.replaceGrantedProjects(grantorId, [])
  store.removeRelationship(relationship, false)
  expect((await request(`threads/${allowed}/last-reply`)).status).toBe(confirmed ? 200 : 404)
  for (const id of [denied, late]) {
    expect((await request(`threads/${id}/last-reply`)).status).toBe(404)
    expect(store.closedThread(id)).toBe(true)
  }
  expect((await request(`threads/${history}/last-reply`)).status).toBe(200)
})

it('沿用本机设备配对，撤销后不能沿用连接或再读历史', async () => {
  const pair = await request('pair', { token: issuePairingCode(app.db).code }, '')
  const other = (pair.headers.get('set-cookie') ?? '').split(';')[0]
  const { device } = (await pair.json()) as { device: { id: string } }
  const url = app.origin + threadEventsPath(history, 0)
  const stream = await openEventClient(url, { cookie: other })
  await until(() => stream.messages.length)
  expect((await request(`devices/${device.id}/revoke`, {})).ok).toBe(true)
  await stream.closed
  for (const auth of ['', other]) {
    expect((await request('threads', undefined, auth)).status).toBe(401)
    expect((await request(`threads/${history}/last-reply`, undefined, auth)).status).toBe(401)
    expect((await openEventClient(url, { cookie: auth })).status).toBe(401)
  }
})
