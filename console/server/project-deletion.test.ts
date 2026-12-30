import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PROJECT_DELETE_HEADER, PROJECT_REMOVED_EVENT } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ConsoleEvent, DeleteProjectResponse, ProjectDeletePreviewResponse, ThreadSummary } from '../shared/api.ts'
import { CONSOLE_EVENTS_PATH } from '../shared/event-stream.ts'
import { busyReason, projectGoneMessage } from '../shared/thread-actions.ts'
import {
  CONFIRM_MISMATCH,
  DIR_GONE,
  dirDeleteProblem,
  measureDir,
  NOTHING_TO_RETRY,
  ProjectDeletion,
} from './project-deletion.ts'
import { PROJECT_FILE } from './projects.ts'
import { startTestConsole, type TestConsole } from './test-console.ts'
import {
  echoGlobalPlugin,
  echoPlugin,
  FakeProvider,
  type FakeSession,
  makeVideoRepo,
  openEventClient,
  pairCookie,
  tempDir,
  until,
  writeJson,
  writeText,
} from './testing.ts'
import { PROJECT_CLOSING_MESSAGE } from './threads/conversations.ts'

let c: TestConsole
let provider: FakeProvider
let cookie: string
let repo: string
let projectId: string
let pluginData: ReturnType<typeof tempDir>
const ECHO_ENV = ['ECHO_DELETE_FAIL', 'ECHO_DELETE_BLOCKED', 'ECHO_APPLY_BLOCKED', 'ECHO_DELETE_KEEP']

beforeEach(async () => {
  provider = new FakeProvider()
  pluginData = tempDir('dfs-delete-plugin-data-')
  c = await startTestConsole({
    providers: [provider],
    checkpoints: true,
    plugins: [echoPlugin(), echoGlobalPlugin()],
    host: { dataDir: pluginData.dir },
  })
  cookie = await pairCookie(c)
  repo = makeVideoRepo(c.root, '009_doomed')
  writeText(join(repo, 'remotion/src/C1.tsx'), 'export const size = 1\n')
  projectId = c.projects.add(repo).id
})

afterEach(async () => {
  for (const name of ECHO_ENV) delete process.env[name]
  await c.close()
  pluginData.remove()
})

async function request<T>(method: string, path: string, body?: unknown) {
  const res = await fetch(`${c.origin}${path}`, {
    method,
    headers: { cookie, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, body: (await res.json()) as T }
}

function preview() {
  return request<ProjectDeletePreviewResponse>('GET', `/api/projects/${projectId}/delete`)
}

function remove(confirm = '009_doomed') {
  return request<DeleteProjectResponse>('POST', `/api/projects/${projectId}/delete`, { confirm })
}

function retry() {
  return request<DeleteProjectResponse>('POST', `/api/projects/${projectId}/delete/retry`)
}

function sessionOf(threadId: string) {
  return provider.sessions.find((session) => session.ctx.threadId === threadId) as FakeSession
}

async function thread(text: string) {
  const created = await request<ThreadSummary>('POST', `/api/projects/${projectId}/threads`, {
    provider: 'claude',
    model: 'haiku',
    permissionMode: 'supervised',
    text,
  })
  expect(created.status).toBe(200)
  return created.body
}

async function idleThread(text: string) {
  const created = await thread(text)
  const session = sessionOf(created.id)
  writeText(join(repo, 'remotion/src/C1.tsx'), `export const size = ${text.length}\n`)
  session.ctx.sink.turnEnded({ status: 'completed' })
  await until(() =>
    c.conversations.store
      .eventsAfter(created.id, 0)
      .some((event) => event.kind === 'turn' && event.data.type === 'changes'),
  )
  return created
}

async function echoGlobalLog(path: string) {
  const target = c.host.acquire(null, 'echo-global')
  const res = await fetch(`http://127.0.0.1:${target?.port}/plugins/echo-global/${path}`, {
    headers: { 'x-dfs-plugin-token': target?.token ?? '' },
  })
  return (await res.json()) as unknown[]
}

describe('删除前列出会删掉什么', () => {
  it('会话数、项目目录的大小、各插件会删的和留着的', async () => {
    process.env.ECHO_DELETE_KEEP = '回声留着 1 条'
    await idleThread('第一个')
    await idleThread('第二个')
    const { body } = await preview()
    if (!body.ok) throw new Error(body.error)
    const { preview: shown } = body
    expect(shown.project).toEqual({ id: projectId, name: '009_doomed', title: null, dir: repo })
    expect(shown.threads).toBe(2)
    expect(shown.busy).toEqual([])
    expect(shown.blocked).toBeNull()
    expect(shown.dir).toEqual({ state: 'delete', size: expect.any(Number) })
    expect(shown.plugins.map((part) => part.plugin).sort()).toEqual(['echo', 'echo-global'])
    expect(shown.plugins.find((part) => part.plugin === 'echo')).toEqual({
      plugin: 'echo',
      name: '回声',
      global: false,
      deletes: [{ text: '回声的记录 2 条', items: ['第一条', '第二条'] }],
      keeps: [{ text: '回声留着 1 条', items: [] }],
    })
    expect(existsSync(repo)).toBe(true)
    expect(c.projects.list()).toHaveLength(1)
  })

  it('运行中、等批准的会话写明先停下哪几个；插件说不能删时写原因', async () => {
    const busy = await thread('还在跑')
    process.env.ECHO_DELETE_BLOCKED = '正在出片'
    const { body } = await preview()
    if (!body.ok) throw new Error(body.error)
    expect(body.preview.busy).toEqual([{ threadId: busy.id, title: '还在跑', reason: busyReason('running', 'delete') }])
    expect(body.preview.blocked).toBe('正在出片')
  })

  it('项目目录已经不在了：目录不列，跟着项目的插件不打开项目也照样查', async () => {
    await idleThread('第一个')
    rmSync(repo, { recursive: true, force: true })
    const { body } = await preview()
    if (!body.ok) throw new Error(body.error)
    expect(body.preview.dir).toEqual({ state: 'gone' })
    expect(body.preview.threads).toBe(1)
    expect(body.preview.plugins.find((part) => part.plugin === 'echo')?.deletes).toHaveLength(1)
    expect(c.host.status(projectId, 'echo')?.state).not.toBe('running')
  })

  it('不能删的目录写进留着，写明原因', async () => {
    writeJson(join(repo, PROJECT_FILE), { id: 'prj_01J00000000000000000000000' })
    const { body } = await preview()
    if (!body.ok) throw new Error(body.error)
    expect(body.preview.dir).toEqual({ state: 'keep', reason: '目录中的项目 ID 不匹配' })
  })

  it('不在列表里的项目写"这个项目已经删了"', async () => {
    c.projects.remove(projectId)
    expect((await preview()).body).toEqual({ ok: false, error: projectGoneMessage() })
  })
})

describe('delete', () => {
  it('项目名对不上不删', async () => {
    expect((await remove('009')).body).toEqual({ ok: false, error: CONFIRM_MISMATCH(), busy: [] })
    expect(existsSync(repo)).toBe(true)
    expect(c.projects.list()).toHaveLength(1)
  })

  it('有会话在跑时不删，写明是哪几个；停下以后能删', async () => {
    const busy = await thread('还在跑')
    const refused = await remove()
    expect(refused.body).toMatchObject({ ok: false, busy: [{ threadId: busy.id, title: '还在跑' }] })
    expect(existsSync(repo)).toBe(true)
    expect(c.conversations.store.get(busy.id)).toBeDefined()
    await request('POST', `/api/threads/${busy.id}/stop`)
    await until(() => c.conversations.summary(c.conversations.get(busy.id)).state === 'idle')
    expect((await remove()).body).toEqual({ ok: true, failures: [] })
  })

  it('插件说不能删时什么都不删', async () => {
    process.env.ECHO_DELETE_BLOCKED = '正在出片'
    const refused = await remove()
    expect(refused.body).toMatchObject({ ok: false, error: expect.stringContaining('正在出片') })
    expect(existsSync(repo)).toBe(true)
    expect(c.projects.list()).toHaveLength(1)
  })

  it('预检后执行被拒绝时保留项目和文件，解除后可重新删除', async () => {
    process.env.ECHO_APPLY_BLOCKED = '原件已重连'
    expect((await remove()).body).toEqual({ ok: false, error: '原件已重连', busy: [] })
    expect(c.projects.list().map((project) => project.id)).toEqual([projectId])
    expect(readFileSync(join(repo, 'remotion/src/C1.tsx'), 'utf8')).toContain('size = 1')
    expect(await echoGlobalLog('events')).toEqual([])
    delete process.env.ECHO_APPLY_BLOCKED
    await c.host.restart(null, 'echo-global')
    await c.host.restart(projectId, 'echo')
    expect((await remove()).body).toEqual({ ok: true, failures: [] })
    expect(existsSync(repo)).toBe(false)
  })

  it('准备后原件重连，最后核对不通过时保留项目、对话和清单，可重新确认', async () => {
    const thread = await idleThread('保留的会话')
    const manifest = join(repo, '.dfs/assets.json')
    writeText(manifest, '{"assets":[]}')
    let ready = false
    let reconnect = true
    let cleaned = false
    const deletion = new ProjectDeletion({
      projects: c.projects,
      conversations: c.conversations,
      host: c.host,
      home: c.root,
      guarded: () => [],
      roots: () => [],
      publish: () => {},
      plugins: {
        ask: async (target, action) => {
          if (action === 'apply') {
            if (target.prepareOnly) ready = true
            else cleaned = true
          }
          const blocked = action === 'check' && ready && reconnect ? '原件重连' : null
          return [
            {
              plugin: 'assets',
              name: '素材',
              global: true,
              error: null,
              report: { blocked, deletes: [], keeps: [], failures: [] },
            },
          ]
        },
      },
    })
    expect(await deletion.delete(projectId, '009_doomed')).toMatchObject({ ok: false, error: '原件重连' })
    expect(cleaned).toBe(false)
    expect(c.projects.list()[0]?.id).toBe(projectId)
    expect(c.conversations.store.get(thread.id)).toBeDefined()
    expect(readFileSync(manifest, 'utf8')).toBe('{"assets":[]}')
    reconnect = false
    expect(await deletion.delete(projectId, '009_doomed')).toEqual({ ok: true, failures: [] })
    expect(cleaned).toBe(true)
    expect(existsSync(repo)).toBe(false)
  })

  it('删掉会话、检查点、插件的数据和项目目录，拿掉列表里的这一项，推给页面和插件', async () => {
    const outside = tempDir('dfs-delete-outside-')
    writeText(join(outside.dir, 'keep.txt'), '别删我')
    symlinkSync(outside.dir, join(repo, 'linked'))
    const first = await idleThread('第一个')
    const second = await idleThread('第二个')
    await c.host.ensureStarted(projectId, 'echo')
    expect(existsSync(join(c.dataDir, 'checkpoints', `${projectId}.git`))).toBe(true)
    const stream = await openEventClient<ConsoleEvent>(`${c.origin}${CONSOLE_EVENTS_PATH}`, { cookie })

    expect((await remove(' 009_doomed ')).body).toEqual({ ok: true, failures: [] })

    expect(existsSync(repo)).toBe(false)
    expect(existsSync(join(outside.dir, 'keep.txt'))).toBe(true)
    expect(c.projects.list()).toEqual([])
    expect(c.conversations.store.list(projectId)).toEqual([])
    expect(c.conversations.store.eventsAfter(first.id, 0)).toEqual([])
    expect(existsSync(join(c.dataDir, 'checkpoints', `${projectId}.git`))).toBe(false)
    expect(sessionOf(first.id).closed).toBe(true)
    expect(c.host.status(projectId, 'echo')?.state).not.toBe('running')
    expect(readFileSync(join(pluginData.dir, 'echo', `deleted-${projectId}`), 'utf8')).toBe('running')
    const globalLog = await echoGlobalLog('project-deletes')
    expect(globalLog).toContainEqual({ projectId, action: 'apply' })
    expect(await echoGlobalLog('events')).toEqual([{ type: PROJECT_REMOVED_EVENT, projectId }])
    await until(() =>
      [first.id, second.id].every((id) =>
        stream.messages.some((event) => event.type === 'thread-deleted' && event.threadId === id),
      ),
    )
    const order = stream.messages.map((event) => event.type).filter((type) => type.endsWith('deleted'))
    expect(order[0]).toBe('project-deleted')
    expect(stream.messages).toContainEqual({ type: 'project-deleted', projectId })
    stream.close()
    outside.remove()
    expect((await remove()).body).toEqual({ ok: false, error: projectGoneMessage(), busy: [] })
  })

  it('插件没删干净时照样删别的，写明哪些没删掉、在哪；重试时插件不打开项目也能接着删', async () => {
    process.env.ECHO_DELETE_FAIL = '回声的一条记录没删掉'
    const result = await remove()
    if (!result.body.ok) throw new Error(result.body.error)
    expect(result.body.failures).toEqual([
      { text: '回声的一条记录没删掉', path: '/echo/left' },
      { text: '回声的一条记录没删掉', path: '/echo/left' },
    ])
    expect(existsSync(repo)).toBe(false)
    expect(c.projects.list()).toEqual([])
    delete process.env.ECHO_DELETE_FAIL
    process.env.ECHO_APPLY_BLOCKED = '不能清理'
    await c.host.restart(null, 'echo-global')
    expect((await retry()).body).toEqual({ ok: false, error: '不能清理', busy: [] })
    delete process.env.ECHO_APPLY_BLOCKED
    await c.host.restart(null, 'echo-global')
    rmSync(join(pluginData.dir, 'echo'), { recursive: true, force: true })
    expect((await retry()).body).toEqual({ ok: true, failures: [] })
    expect(readFileSync(join(pluginData.dir, 'echo', `deleted-${projectId}`), 'utf8')).toBe('delete-only')
    expect((await retry()).body).toEqual({ ok: false, error: NOTHING_TO_RETRY(), busy: [] })
  })

  it('项目目录已经不在了：插件以只清理的方式起来删掉自己的数据，不算没删掉', async () => {
    await idleThread('第一个')
    rmSync(repo, { recursive: true, force: true })
    expect((await remove()).body).toEqual({ ok: true, failures: [] })
    expect(readFileSync(join(pluginData.dir, 'echo', `deleted-${projectId}`), 'utf8')).toBe('delete-only')
    expect(c.conversations.store.list(projectId)).toEqual([])
    expect(existsSync(join(c.dataDir, 'checkpoints', `${projectId}.git`))).toBe(false)
    expect(c.projects.list()).toEqual([])
  })

  it('目录里的项目 ID 对不上时不删目录，也不算没删掉（确认框里已经写在留着里）', async () => {
    writeJson(join(repo, PROJECT_FILE), { id: 'prj_01J00000000000000000000000' })
    expect((await remove()).body).toEqual({ ok: true, failures: [] })
    expect(existsSync(repo)).toBe(true)
    expect(c.projects.list()).toEqual([])
  })

  it.skipIf(process.getuid?.() === 0)(
    '目录里有没权限删的：删掉能删的、留着项目 ID，写明路径，放开权限后重试删干净',
    async () => {
      const locked = join(repo, 'locked')
      writeText(join(locked, 'inner', 'a.txt'), 'x')
      chmodSync(locked, 0o555)
      try {
        const result = await remove()
        expect(result.body).toEqual({ ok: true, failures: [{ text: '项目目录删除失败（没有权限）', path: repo }] })
        expect(existsSync(join(repo, 'remotion'))).toBe(false)
        expect(existsSync(join(repo, PROJECT_FILE))).toBe(true)
        expect(c.projects.list()).toEqual([])
        expect((await retry()).body).toEqual({
          ok: true,
          failures: [{ text: '项目目录删除失败（没有权限）', path: repo }],
        })
      } finally {
        chmodSync(locked, 0o755)
      }
      expect((await retry()).body).toEqual({ ok: true, failures: [] })
      expect(existsSync(repo)).toBe(false)
    },
  )

  it('删除时这个项目不能开新的一轮', async () => {
    const idle = await idleThread('第一个')
    expect(await c.conversations.closeProject(projectId)).toEqual({ ok: true })
    const sent = await request<{ error: string }>('POST', `/api/threads/${idle.id}/messages`, { text: '再改改' })
    expect(sent).toEqual({ status: 409, body: { error: PROJECT_CLOSING_MESSAGE() } })
    c.conversations.reopenProject(projectId)
  })

  it('浏览器和别的插件调不到插件的删除接口', async () => {
    await c.host.ensureStarted(projectId, 'echo')
    const res = await fetch(`${c.origin}/projects/${projectId}/plugins/echo/project-delete`, {
      method: 'POST',
      headers: { cookie, [PROJECT_DELETE_HEADER]: '1', 'content-type': 'application/json' },
      body: JSON.stringify({ projectId, action: 'apply' }),
    })
    expect(res.status).toBe(403)
  })
})

describe('能不能删项目目录', () => {
  let root: ReturnType<typeof tempDir>
  let dir: string
  const id = 'prj_01J9Z8Y7X6W5V4T3S2R1Q0P9N8'

  beforeEach(() => {
    root = tempDir('dfs-delete-dir-')
    dir = join(root.dir, 'projects', '010_x')
    writeJson(join(dir, PROJECT_FILE), { id })
  })

  afterEach(() => root.remove())

  const check = (overrides: Partial<Parameters<typeof dirDeleteProblem>[0]> = {}) =>
    dirDeleteProblem({
      dir,
      projectId: id,
      home: join(root.dir, 'home'),
      guarded: [join(root.dir, 'console-home')],
      roots: [join(root.dir, 'projects')],
      otherProjects: [],
      ...overrides,
    })

  it('登记的目录、ID 对得上才删', () => {
    expect(check()).toBeNull()
    expect(check({ projectId: 'prj_01J00000000000000000000000' })).toContain('ID 不匹配')
  })

  it('根目录、家目录和它的上级、放项目的目录不删', () => {
    expect(check({ dir: '/' })).toContain('路径无效')
    expect(check({ home: join(dir, 'inner') })).toContain('家目录')
    expect(check({ dir: join(root.dir, 'projects') })).toContain('放项目的目录')
    expect(check({ dir: `${dir}/` })).toContain('路径无效')
  })

  it('链接、经过链接的路径不删', () => {
    const link = join(root.dir, 'link')
    symlinkSync(dir, link)
    expect(check({ dir: link })).toContain('链接')
    const viaLink = join(root.dir, 'via')
    symlinkSync(join(root.dir, 'projects'), viaLink)
    expect(check({ dir: join(viaLink, '010_x') })).toContain('链接')
  })

  it('和工作台的目录重叠、里面还有别的项目时不删', () => {
    expect(check({ guarded: [join(dir, 'data')] })).toContain('工作台自身的目录')
    expect(check({ guarded: [root.dir] })).toContain('工作台自身的目录')
    mkdirSync(join(dir, 'nested'))
    expect(check({ otherProjects: [join(dir, 'nested')] })).toContain('其他项目')
    expect(check({ otherProjects: [join(root.dir, 'projects', '011_y')] })).toBeNull()
  })

  it('目录不在了时照实写', () => {
    expect(check({ dir: join(root.dir, 'missing') })).toBe(DIR_GONE())
  })

  it('量大小不跟着链接走', async () => {
    writeFileSync(join(dir, 'a.bin'), Buffer.alloc(1000))
    const outside = join(root.dir, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, 'big.bin'), Buffer.alloc(100_000))
    symlinkSync(outside, join(dir, 'linked'))
    const measured = await measureDir(dir)
    expect(measured?.size).toBeLessThan(10_000)
    expect(measured?.files).toBe(3)
  })
})
