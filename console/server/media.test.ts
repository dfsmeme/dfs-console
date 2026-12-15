import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ThreadEvent, ToolImage } from '../shared/api.ts'
import { MediaStore } from './media.ts'
import { issuePairingCode } from './pairing-codes.ts'
import {
  addProject,
  echoPlugin,
  FakeProvider,
  type FakeSession,
  makeVideoRepo,
  startTestConsole,
  type TestConsole,
  tempDir,
  until,
} from './testing.ts'

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString('base64')
const UNKNOWN_HASH = 'a'.repeat(64)

describe('图片存到数据目录', () => {
  let dir: ReturnType<typeof tempDir>

  beforeEach(() => {
    dir = tempDir()
  })

  afterEach(() => dir.remove())

  it('按内容哈希命名，同一张图只存一份', () => {
    const store = new MediaStore(join(dir.dir, 'media'))
    const first = store.save({ mimeType: 'image/jpeg', data: JPEG, caption: '帧 0' }) as ToolImage
    expect(first.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(first).toEqual({ hash: first.hash, mimeType: 'image/jpeg', caption: '帧 0' })
    const second = store.save({ mimeType: 'IMAGE/JPEG', data: JPEG, caption: '帧 90' })
    expect(second?.hash).toBe(first.hash)
    expect(readdirSync(join(dir.dir, 'media'))).toEqual([`${first.hash}.jpg`])
    expect(store.read(first.hash)).toEqual({ mimeType: 'image/jpeg', bytes: Buffer.from(JPEG, 'base64') })
  })

  it('只收图片，空的不存', () => {
    const store = new MediaStore(join(dir.dir, 'media'))
    expect(store.save({ mimeType: 'image/svg+xml', data: JPEG, caption: null })).toBeNull()
    expect(store.save({ mimeType: 'text/html', data: JPEG, caption: null })).toBeNull()
    expect(store.save({ mimeType: 'image/png', data: '', caption: null })).toBeNull()
    expect(existsSync(join(dir.dir, 'media'))).toBe(false)
  })

  it('不是哈希的名字一律读不到', () => {
    const store = new MediaStore(join(dir.dir, 'media'))
    expect(store.read('../console.db')).toBeUndefined()
    expect(store.read(UNKNOWN_HASH)).toBeUndefined()
    expect(store.read('A'.repeat(64))).toBeUndefined()
  })
})

describe('会话里的工具图片', () => {
  let c: TestConsole
  let provider: FakeProvider

  beforeEach(async () => {
    provider = new FakeProvider()
    const echo = echoPlugin()
    c = await startTestConsole({
      providers: [provider],
      plugins: [{ ...echo, manifest: { ...echo.manifest, mcp: 'echo' } }],
    })
  })

  afterEach(async () => {
    await c.close()
  })

  async function pair() {
    const { code } = issuePairingCode(c.db)
    const res = await fetch(`${c.origin}/api/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: code }),
    })
    return (res.headers.get('set-cookie') ?? '').split(';')[0]
  }

  it('事件里只记引用，图片经 /api/media 取，要会话', async () => {
    const cookie = await pair()
    makeVideoRepo(c.root, '003_test')
    const projectId = addProject(c, '003_test')
    const thread = await c.conversations.create(projectId, {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'supervised',
      text: '截几帧',
    })
    const session = provider.sessions.at(-1) as FakeSession
    const stored = session.ctx.sink.image({ mimeType: 'image/jpeg', data: JPEG, caption: '帧 0（0 秒）' })
    expect(stored).not.toBeNull()
    session.ctx.sink.item('call-1', {
      type: 'tool',
      name: 'editor/grab_frames',
      input: '{}',
      output: '帧 0（0 秒）',
      status: 'completed',
      images: [stored as ToolImage],
    })
    const events = c.conversations.store.eventsAfter(thread.id, 0) as ThreadEvent[]
    const tool = events.find((event) => event.itemId === 'call-1')
    expect(tool?.data).toMatchObject({ images: [{ hash: stored?.hash, mimeType: 'image/jpeg' }] })
    const row = c.db.prepare("SELECT data FROM events WHERE item_id = 'call-1'").get() as { data: string }
    expect(row.data).not.toContain(JPEG)

    const withoutSession = await fetch(`${c.origin}/api/media/${stored?.hash}`)
    expect(withoutSession.status).toBe(401)
    const res = await fetch(`${c.origin}/api/media/${stored?.hash}`, { headers: { cookie } })
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(Buffer.from(await res.arrayBuffer()).toString('base64')).toBe(JPEG)
    const missing = await fetch(`${c.origin}/api/media/${'0'.repeat(64)}`, { headers: { cookie } })
    expect(missing.status).toBe(404)
  })

  it('开一轮时把项目里有工具的插件配给助手，带这个会话的工具令牌；会话闲置关掉再开还是同一个（Codex 的会话还带着旧配置）', async () => {
    makeVideoRepo(c.root, '003_test')
    const projectId = addProject(c, '003_test')
    await c.conversations.create(projectId, {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'supervised',
      text: '你好',
    })
    await until(() => provider.sessions.length === 1)
    const servers = provider.sessions[0]?.ctx.mcpServers ?? []
    expect(servers.map((server) => [server.name, server.url])).toEqual([['echo', `${c.origin}/agent/mcp/echo`]])
    const token = servers[0]?.headers.Authorization.replace('Bearer ', '')
    expect(c.agentTools.tokens.resolve(token)?.projectId).toBe(projectId)
    provider.sessions[0]?.ctx.sink.turnEnded({ status: 'completed' })
    await c.conversations.closeIdle(0)
    await c.conversations.send(provider.sessions[0]?.ctx.threadId as string, '再来')
    expect(provider.sessions[1]?.ctx.mcpServers[0]?.headers.Authorization).toBe(`Bearer ${token}`)
  })
})
