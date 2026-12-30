import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { HOST_ITEMS_CHANGED_PATH, PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { ConsoleEvent, ThreadSummary } from '../../shared/api.ts'
import type { BookmarksResponse, ProjectItemsResponse } from '../../shared/items.ts'
import { startTestConsole, type TestConsole } from '../test-console.ts'
import { addProject, echoPlugin, FakeProvider, makeVideoRepo, pairCookie, tempDir, writeText } from '../testing.ts'

let c: TestConsole
let scratch: ReturnType<typeof tempDir>
let cookie: string
let id: string
let repo: string
const source = { window: 'console.files', params: { path: 'out/final.mp4' } }

beforeEach(async () => {
  scratch = tempDir()
  c = await startTestConsole({ home: scratch.dir, plugins: [echoPlugin()], providers: [new FakeProvider()] })
  repo = makeVideoRepo(c.root, 'v/003_x')
  writeText(join(repo, 'out/final.mp4'), 'x')
  id = addProject(c, 'v/003_x')
  cookie = await pairCookie(c)
})

afterEach(async () => {
  await c.close()
  scratch.remove()
})

function call(path: string, method = 'GET', body?: unknown, projectId = id) {
  return fetch(`${c.origin}/api/projects/${projectId}/${path}`, {
    method,
    headers: { cookie, 'content-type': 'application/json', origin: c.origin },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

const bookmarks = async () => ((await (await call('bookmarks')).json()) as BookmarksResponse).bookmarks

it('加、读、改名后跟着走、移除；重启服务后还在', async () => {
  expect((await fetch(`${c.origin}/api/projects/${id}/bookmarks`)).status).toBe(401)
  expect((await call('bookmarks', 'PUT', { source: { window: '../x', params: {} }, on: true })).status).toBe(400)
  expect(await (await call('bookmarks', 'PUT', { source, on: true })).json()).toMatchObject({ ok: true })
  expect(await bookmarks()).toMatchObject([{ name: 'final.mp4', state: 'here', kind: 'console.files/file' }])
  const again = await c.restartServer()
  const res = await fetch(`${again.origin}/api/projects/${id}/bookmarks`, { headers: { cookie } })
  expect(((await res.json()) as BookmarksResponse).bookmarks).toHaveLength(1)
  await again.close()
  expect((await call('files/rename', 'POST', { path: 'out', name: '成片' })).status).toBe(200)
  expect(await bookmarks()).toMatchObject([{ source: { params: { path: '成片/final.mp4' } }, state: 'here' }])
  rmSync(join(repo, '成片'), { recursive: true })
  expect(await bookmarks()).toMatchObject([{ name: 'final.mp4', state: 'missing' }])
})

it('查找在接口上按词和数量截断', async () => {
  const found = (await (await call('items?q=final&limit=1')).json()) as ProjectItemsResponse
  expect(found.items.map((item) => item.name)).toEqual(['final.mp4'])
  const counts = (await (await call('items?limit=0')).json()) as ProjectItemsResponse
  expect(counts.items).toEqual([])
  expect(counts.kinds[0]?.total).toBeGreaterThan(0)
})

it('从列表移除再加回来书签还在，删除项目时清掉，别的项目不受影响', async () => {
  const other = { window: 'console.files', params: { path: 'notes.md' } }
  writeText(join(makeVideoRepo(c.root, 'v/004_y'), 'notes.md'), 'x')
  const otherId = addProject(c, 'v/004_y')
  expect(await (await call('bookmarks', 'PUT', { source: other, on: true }, otherId)).json()).toMatchObject({
    ok: true,
  })
  await call('bookmarks', 'PUT', { source, on: true })
  expect((await call('remove', 'POST')).status).toBe(200)
  expect((await call('bookmarks')).status).toBe(404)
  expect(addProject(c, 'v/003_x')).toBe(id)
  expect(await bookmarks()).toMatchObject([{ name: 'final.mp4', state: 'here' }])
  expect(await (await call('delete', 'POST', { confirm: 'wrong' })).json()).toMatchObject({ ok: false })
  expect(await bookmarks()).toHaveLength(1)
  expect(await (await call('delete', 'POST', { confirm: '003_x' })).json()).toMatchObject({ ok: true })
  expect(c.db.prepare('SELECT project_id FROM project_bookmarks').all()).toEqual([{ project_id: otherId }])
})

it('插件说内容变了：只收插件令牌，只能说自己的项目', async () => {
  const events: ConsoleEvent[] = []
  c.hub.subscribe((event) => events.push(event))
  await c.host.ensureStarted(id, 'echo')
  const token = c.host.acquire(id, 'echo')?.token ?? ''
  const notice = (projectId: string, withToken = token) =>
    fetch(`${c.origin}${HOST_ITEMS_CHANGED_PATH}`, {
      method: 'POST',
      headers: { [PLUGIN_TOKEN_HEADER]: withToken },
      body: JSON.stringify({ projectId }),
    })
  expect((await notice(id, 'wrong')).status).toBe(401)
  expect((await notice('prj_other')).status).toBe(403)
  expect((await notice(id)).status).toBe(200)
  expect(events).toContainEqual({ type: 'items', projectId: id })
})

it('卡片的引用来源和书签认同一份登记，认不出的不留', async () => {
  const cards = [source, { window: 'elsewhere', params: { panel: 'p1' } }].map((from) => ({
    title: 'a',
    text: 'b',
    source: from,
  }))
  const body = { provider: 'claude', model: 'haiku', permissionMode: 'supervised', text: '看', cards }
  const thread = (await (await call('threads', 'POST', body)).json()) as ThreadSummary
  const sent = c.conversations.store
    .eventsAfter(thread.id, 0)
    .flatMap((event) => (event.kind === 'item' && event.data.type === 'user' ? (event.data.cards ?? []) : []))
  expect(sent.map((card) => card.source)).toEqual([source, undefined])
})

it('远程项目没有本机的条目和书签', async () => {
  const remote = 'remote~peer_x~prj_y'
  expect(await (await call('items?q=', 'GET', undefined, remote)).json()).toEqual({
    kinds: [],
    items: [],
    starting: [],
    failed: [],
  })
  expect(await (await call('bookmarks', 'GET', undefined, remote)).json()).toEqual({ bookmarks: [] })
  expect((await call('bookmarks', 'PUT', { source, on: true }, remote)).status).toBe(400)
  expect((await call('items/cite', 'POST', { source }, remote)).status).toBe(400)
})
