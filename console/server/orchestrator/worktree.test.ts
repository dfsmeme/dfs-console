import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { DeleteThreadResponse, ThreadDeletePreview, UndoResponse } from '../../shared/api.ts'
import { EventHub } from '../events.ts'
import { issuePairingCode } from '../pairing-codes.ts'
import {
  commitAll,
  FakeProvider,
  type FakeSession,
  git,
  makeVideoRepo,
  startTestConsole,
  type TestConsole,
  until,
  writeText,
} from '../testing.ts'
import { Conversations } from '../threads/conversations.ts'
import { NOT_GIT_MESSAGE } from '../worktrees.ts'
import { Orchestrator } from './orchestrator.ts'

const FILE = 'remotion/src/index.html'
const ORIGINAL = '<h1>片头</h1>\n<p>1</p>\n<p>2</p>\n<p>3</p>\n<p>4</p>\n<p>5</p>\n<p>6</p>\n<p>9</p>\n'

let c: TestConsole
let provider: FakeProvider
let orchestrator: Orchestrator
let cookie: string
let repo: string
let projectId: string

beforeEach(async () => {
  provider = new FakeProvider()
  c = await startTestConsole({ providers: [provider], checkpoints: true })
  orchestrator = new Orchestrator({
    conversations: c.conversations,
    projects: c.projects,
    providers: async () => [await provider.status()],
    worktrees: c.worktrees,
  })
  c.conversations.orchestration = orchestrator
  const { code } = issuePairingCode(c.db)
  const res = await fetch(`${c.origin}/api/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: code }),
  })
  cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]
  repo = makeVideoRepo(c.root, '004_wt')
  writeText(join(repo, FILE), ORIGINAL)
  projectId = c.projects.add(repo).id
  git(repo, 'init', '-q', '-b', 'main')
  commitAll(repo, '初始')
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

async function get<T>(path: string) {
  const res = await fetch(`${c.origin}${path}`, { headers: { cookie } })
  return (await res.json()) as T
}

function sessionOf(threadId: string) {
  const session = provider.sessions.filter((each) => each.ctx.threadId === threadId).at(-1)
  if (!session) throw new Error(`没有 ${threadId} 的会话`)
  return session as FakeSession
}

async function owner(permissionMode: 'supervised' | 'full-access' = 'full-access') {
  const thread = await c.conversations.create(projectId, {
    provider: 'claude',
    model: 'haiku',
    permissionMode,
    text: '改片头和第 9 条',
  })
  return { thread, session: sessionOf(thread.id) }
}

function changesOf(threadId: string, turnId: string) {
  return c.conversations.store
    .eventsAfter(threadId, 0)
    .find((event) => event.kind === 'turn' && event.turnId === turnId && event.data.type === 'changes')
}

async function edit(session: FakeSession, dir: string, text: string, reply: string, end = true) {
  const turnId = session.turns.at(-1)?.turnId as string
  const path = join(dir, FILE)
  session.ctx.sink.item(`edit:${turnId}`, {
    type: 'file_change',
    changes: [{ path, kind: 'update', diff: null }],
    status: 'running',
  })
  writeText(path, text)
  session.ctx.sink.item(`edit:${turnId}`, {
    type: 'file_change',
    changes: [{ path, kind: 'update', diff: null }],
    status: 'completed',
  })
  if (!end) return turnId
  session.ctx.sink.item(`reply:${turnId}`, { type: 'assistant', text: reply, streaming: false })
  session.ctx.sink.turnEnded({ status: 'completed' })
  await until(() => changesOf(session.ctx.threadId, turnId))
  return turnId
}

async function finishWake(session: FakeSession, turns: number) {
  await until(() => session.turns.length === turns && c.conversations.state(session.ctx.threadId) === 'running')
  const turnId = session.turns.at(-1)?.turnId as string
  session.ctx.sink.turnEnded({ status: 'completed' })
  await until(() => changesOf(session.ctx.threadId, turnId))
}

function read(dir: string) {
  return readFileSync(join(dir, FILE), 'utf8')
}

describe('子对话在单独的工作树里', () => {
  it('从主目录当前的提交开分支 dfs/<对话>，工作目录是工作树，说明里写明', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '改片头', isolation: 'worktree' })
    const child = c.conversations.get(task.threadId)
    expect(child.worktree).toMatchObject({
      branch: `dfs/${task.threadId}`,
      root: join(c.dataDir, 'worktrees', projectId, task.threadId),
      dir: join(c.dataDir, 'worktrees', projectId, task.threadId),
      base: git(repo, 'rev-parse', 'HEAD').trim(),
    })
    expect(task).toMatchObject({ isolation: 'worktree', worktree: { branch: `dfs/${task.threadId}` } })
    expect(task.next).toContain(`git 合并 dfs/${task.threadId}`)
    const session = sessionOf(task.threadId)
    expect(session.ctx.cwd).toBe(child.worktree?.dir)
    expect(session.ctx.instructions).toContain(`分支 \`dfs/${task.threadId}\``)
    expect(session.ctx.instructions).toContain('剪辑的截帧（grab_frames）截的是这个工作树里的那一份')
    expect(c.conversations.summary(child).worktree).toEqual({
      branch: `dfs/${task.threadId}`,
      dir: child.worktree?.dir,
    })
    expect(c.conversations.store.subtaskOf(task.threadId)?.isolation).toBe('worktree')
    expect(git(repo, 'branch', '--show-current').trim()).toBe('main')
  })

  it('工程不是 git 仓库时回原因、不派；共用目录的子对话的子对话跟着父对话的工作树', async () => {
    const plain = makeVideoRepo(c.root, '005_plain')
    const plainId = c.projects.add(plain).id
    const other = await c.conversations.create(plainId, {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'full-access',
      text: '试',
    })
    await expect(orchestrator.delegate(other.id, { task: '改', isolation: 'worktree' })).rejects.toThrow(
      NOT_GIT_MESSAGE(),
    )
    expect(c.conversations.store.children(other.id)).toHaveLength(0)
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '改片头', isolation: 'worktree' })
    const grand = await orchestrator.delegate(task.threadId, { task: '查一下' })
    expect(sessionOf(grand.threadId).ctx.cwd).toBe(c.conversations.get(task.threadId).worktree?.dir)
    expect(c.conversations.get(grand.threadId).worktree?.owner).toBe(task.threadId)
  })

  it('做完时父对话收到分支和改了的文件；编排者用 git 合回主目录', async () => {
    const parent = await owner()
    const head = await orchestrator.delegate(parent.thread.id, { task: '改片头', isolation: 'worktree' })
    const tail = await orchestrator.delegate(parent.thread.id, { task: '改第 9 条', isolation: 'worktree' })
    parent.session.ctx.sink.turnEnded({ status: 'completed' })
    const headDir = c.conversations.get(head.threadId).worktree?.dir as string
    const tailDir = c.conversations.get(tail.threadId).worktree?.dir as string
    await edit(sessionOf(head.threadId), headDir, ORIGINAL.replace('片头', '新片头'), '片头改好了', false)
    commitAll(headDir, '改片头')
    sessionOf(head.threadId).ctx.sink.item('reply', { type: 'assistant', text: '片头改好了', streaming: false })
    sessionOf(head.threadId).ctx.sink.turnEnded({ status: 'completed' })
    await edit(sessionOf(tail.threadId), tailDir, ORIGINAL.replace('<p>9</p>', '<p>第 9 条</p>'), '第 9 条好了', false)
    commitAll(tailDir, '改第 9 条')
    sessionOf(tail.threadId).ctx.sink.item('reply', { type: 'assistant', text: '第 9 条好了', streaming: false })
    sessionOf(tail.threadId).ctx.sink.turnEnded({ status: 'completed' })
    await until(() => parent.session.turns.length >= 2 && parent.session.turns.at(-1)?.text.includes('第 9 条好了'))
    const mail = parent.session.turns.map((turn) => turn.text).join('\n')
    expect(mail).toContain(`分支 dfs/${head.threadId}`)
    expect(mail).toContain(`分支上改了的文件（1）：M ${FILE}`)
    expect(mail).toMatch(/分支上新的提交（1）：[0-9a-f]+ 改片头/)
    const status = await orchestrator.status(parent.thread.id, tail.taskId)
    expect(status.worktree).toMatchObject({ branch: `dfs/${tail.threadId}`, commitCount: 1, fileCount: 1 })
    git(repo, 'merge', '-q', '--no-edit', `dfs/${head.threadId}`)
    git(repo, 'merge', '-q', '--no-edit', `dfs/${tail.threadId}`)
    expect(read(repo)).toBe(ORIGINAL.replace('片头', '新片头').replace('<p>9</p>', '<p>第 9 条</p>'))
  })

  it('子对话的撤销只管它的工作树，主目录里在跑的一轮不挡它', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '改片头', isolation: 'worktree' })
    const dir = c.conversations.get(task.threadId).worktree?.dir as string
    const childTurn = await edit(sessionOf(task.threadId), dir, ORIGINAL.replace('片头', '新片头'), '好了')
    await edit(parent.session, repo, ORIGINAL.replace('<p>1</p>', '<p>一</p>'), '主目录改了', false)
    expect(changesOf(task.threadId, childTurn)?.data).toMatchObject({ files: [{ path: FILE }] })
    const undone = (await (await post(`/api/turns/${childTurn}/undo`)).json()) as UndoResponse
    expect(undone).toMatchObject({ ok: true, paths: [FILE] })
    expect(read(dir)).toBe(ORIGINAL)
    expect(read(repo)).toBe(ORIGINAL.replace('<p>1</p>', '<p>一</p>'))
  })

  it('删子对话：有没合并的提交或没提交的改动时先写明、要确认，确认后删掉工作树和分支', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '改片头', isolation: 'worktree' })
    const worktree = c.conversations.get(task.threadId).worktree
    const dir = worktree?.dir as string
    await edit(sessionOf(task.threadId), dir, ORIGINAL.replace('片头', '新片头'), '好了')
    commitAll(dir, '改片头')
    writeText(join(dir, 'draft.txt'), '草稿')
    const preview = await get<ThreadDeletePreview>(`/api/threads/${task.threadId}/delete`)
    expect(preview.worktree).toMatchObject({
      branch: `dfs/${task.threadId}`,
      removed: true,
      leftover: { commitCount: 1, uncommittedCount: 1, uncommitted: ['?? draft.txt'] },
    })
    const refused = (await (await post(`/api/threads/${task.threadId}/delete`)).json()) as DeleteThreadResponse
    expect(refused).toMatchObject({ ok: false, leftover: { commitCount: 1 } })
    expect(existsSync(dir)).toBe(true)
    const deleted = (await (
      await post(`/api/threads/${task.threadId}/delete`, { confirmed: true })
    ).json()) as DeleteThreadResponse
    expect(deleted).toEqual({ ok: true })
    expect(existsSync(worktree?.root as string)).toBe(false)
    expect(git(repo, 'branch', '--list', 'dfs/*').trim()).toBe('')
  })

  it('合回主目录后删除不用再确认；工作树还有别的对话在用时只删对话', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '改片头', isolation: 'worktree' })
    const worktree = c.conversations.get(task.threadId).worktree
    await edit(sessionOf(task.threadId), worktree?.dir as string, ORIGINAL.replace('片头', '新片头'), '好了')
    commitAll(worktree?.dir as string, '改片头')
    git(repo, 'merge', '-q', '--no-edit', `dfs/${task.threadId}`)
    const grand = await orchestrator.delegate(task.threadId, { task: '查一下' })
    const grandTurn = sessionOf(grand.threadId).turns[0]?.turnId as string
    sessionOf(grand.threadId).ctx.sink.turnEnded({ status: 'completed' })
    await until(() => changesOf(grand.threadId, grandTurn))
    await finishWake(sessionOf(task.threadId), 2)
    expect((await c.conversations.deletePreview(task.threadId)).worktree).toMatchObject({ removed: false })
    expect(await c.conversations.delete(task.threadId)).toEqual({ ok: true })
    expect(existsSync(worktree?.root as string)).toBe(true)
    expect((await c.conversations.deletePreview(grand.threadId)).worktree).toMatchObject({
      removed: true,
      leftover: null,
    })
    expect(await c.conversations.delete(grand.threadId)).toEqual({ ok: true })
    expect(existsSync(worktree?.root as string)).toBe(false)
  })

  it('工作台重启后对话接着在工作树里干活；删除工程时一起删掉它的工作树', async () => {
    const parent = await owner()
    const task = await orchestrator.delegate(parent.thread.id, { task: '改片头', isolation: 'worktree' })
    const worktree = c.conversations.get(task.threadId).worktree
    parent.session.ctx.sink.turnEnded({ status: 'completed' })
    sessionOf(task.threadId).ctx.sink.turnEnded({ status: 'completed' })
    await finishWake(parent.session, 2)
    const restarted = new Conversations({
      db: c.db,
      projects: c.projects,
      hub: new EventHub(),
      providers: [provider],
      worktrees: c.worktrees,
    })
    await restarted.send(task.threadId, '接着改')
    expect(sessionOf(task.threadId).ctx.cwd).toBe(worktree?.dir)
    sessionOf(task.threadId).ctx.sink.turnEnded({ status: 'completed' })
    await restarted.shutdown()
    const preview = await get<{ ok: true; preview: { worktrees: string[] } }>(`/api/projects/${projectId}/delete`)
    expect(preview.preview.worktrees).toEqual([`dfs/${task.threadId}`])
    const deleted = await (await post(`/api/projects/${projectId}/delete`, { confirm: '004_wt' })).json()
    expect(deleted).toEqual({ ok: true, failures: [] })
    expect(existsSync(worktree?.root as string)).toBe(false)
    expect(existsSync(join(c.dataDir, 'worktrees', projectId))).toBe(false)
  })
})
